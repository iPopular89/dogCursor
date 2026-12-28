"use strict";

// 犬种顺序与 Swift 菜单、毛绒图集一致。独立选择三维模型，共用犬类动作和指针交互。
const breedIdsForMenu = ["corgi", "husky", "collie", "golden"];
const dogScaleFactor = 0.93;
function selectDog(breedIndex) {
  const breedId = breedIdsForMenu[breedIndex];
  if (CatRig.coat === breedId && CatClips.animal === "dog") return;
  CatRig.coat = breedId;
  CatClips.animal = "dog";
}

const attentiveActions = new Set(["idle", "walk", "run", "sit", "stretch"]);

// deltaSeconds 用秒，时间戳用毫秒。指数平滑使不同刷新率下的跟随速度接近。
// response 越大，当前值越快接近目标。眼睛应比头部先转向指针。
function approachTarget(current, target, response, deltaSeconds) {
  return current + (target - current) * (1 - Math.exp(-response * deltaSeconds));
}

class DogRig {
  // 与毛绒皮肤共用桌面输入接口，切换犬种时保留控制器和跟随轨迹。
  constructor(x, y, scale, breedIndex, viewportWidth, viewportHeight) {
    selectDog(breedIndex);
    this.controller = CatController.create({ x, y, scale: scale * dogScaleFactor });
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;
    this.controller.setBounds(viewportWidth, viewportHeight);

    this.lastPointer = { x, y };
    this.lastMoveMs = -Infinity;
    this.attention = 0;
    this.eyeTurn = 0;
    this.headTurn = 0;
    this.headTilt = 0;
    this.tiltDirection = 1;
    this.nextBlinkMs = 0;
    this.blinkStartMs = -Infinity;
    this.wagPhase = 0;

    this.clearanceOffsetX = 0;
    this.clearanceOffsetY = 0;
    this.held = false;
    this.releasedAtMs = -Infinity;
    this.lastCircleMs = 0;
    this.gestureTrail = new Trail();
  }

  input(x, y, breedIndex, scale, action, scrollX, scrollY, nowMs) {
    selectDog(breedIndex);
    const controller = this.controller;
    const modelScale = scale * dogScaleFactor;
    controller.setScale(modelScale);

    // 微小抖动仍传给基础控制器，但不重置好奇表情。停顿后首次移动决定歪头方向。
    const travel = Math.hypot(x - this.lastPointer.x, y - this.lastPointer.y);
    if (travel >= 2 || action) {
      if (nowMs - this.lastMoveMs > 550) this.tiltDirection = x < this.lastPointer.x ? -1 : 1;
      this.lastMoveMs = nowMs;
      this.lastPointer = { x, y };
    }
    controller.pointerMove(x, y, nowMs);

    // 手势只识别无按键的连续轨迹，避免把拖动窗口误判为画圈。
    if (action) this.gestureTrail.points.length = 0;
    if (action === "drag") {
      if (!this.held) {
        this.releasedAtMs = -Infinity;
        if (controller.state === "spinFall") controller.trigger("idle");
        // 抓取高度按缩放反算，保证三档尺寸下爪子都能贴近食盆。
        this.held = controller.grab({ height: 14 / modelScale, dy: 10 });
      }
    } else if (action === "drop") {
      controller.drop();
      this.held = false;
      this.releasedAtMs = nowMs;
    } else if (action === "scroll") {
      controller.scroll(scrollX, scrollY, nowMs);
    } else if (action) {
      controller.press(action, x, y, nowMs);
    } else if (nowMs > this.lastCircleMs + 1200) {
      const gesture = this.gestureTrail.add(x, y, nowMs);
      if (gesture?.name === "circle") {
        controller.trigger("spinFall");
        this.lastCircleMs = nowMs;
        this.gestureTrail.points.length = 0;
      }
    }
  }

  // 在基础动作上叠加反应。睡觉和翻滚时继续衰减跟随量，避免恢复待机时头部突然跳转。
  applyPointerExpression(frame, deltaSeconds, nowMs) {
    const { head, eyes, root, tail, mouth, earL, earR } = frame.pose;
    const canTrack = attentiveActions.has(frame.state);
    const idleMs = nowMs - this.lastMoveMs;
    const excited = this.held || idleMs < 240 || nowMs - this.releasedAtMs < 780;
    const targetAttention = canTrack ? (excited ? 1 : 0.4) : 0;
    this.attention = approachTarget(this.attention, targetAttention, 8, deltaSeconds);
    // 摇尾角速度从 7 增至 14 弧度/秒。与 canine.js 的基础摇尾叠加。
    this.wagPhase = (this.wagPhase + deltaSeconds * (7 + 7 * this.attention)) % tau;

    // 首次眨眼等待 1.65 秒，之后间隔 2.4～3.6 秒。乘以原始开合度，避免强行睁开睡眼。
    if (!this.nextBlinkMs) this.nextBlinkMs = nowMs + 1650;
    if (nowMs >= this.nextBlinkMs && canTrack) {
      this.blinkStartMs = nowMs;
      this.nextBlinkMs = nowMs + 2400 + 1200 * Math.random();
    }
    const blinkProgress = clamp((nowMs - this.blinkStartMs) / 145, 0, 1);
    eyes.open *= 1 - Math.sin(Math.PI * blinkProgress) ** 2;

    // 屏幕纵向距离经过俯视投影压缩。先还原地面方向，再扣除身体和头部已有的朝向。
    const pointerDeltaX = frame.hotspot.x - frame.x;
    const pointerDeltaY = frame.hotspot.y - frame.y;
    const pointerYaw = Math.atan2(pointerDeltaX, pointerDeltaY / Math.sin(CatRig.ELEVATION));
    const relativeYaw = pointerYaw - root.yaw - head.yaw;
    const lateralAttention = Math.sin(relativeYaw) * this.attention;
    this.eyeTurn = approachTarget(this.eyeTurn, lateralAttention, 30, deltaSeconds);
    this.headTurn = approachTarget(this.headTurn, lateralAttention, 10, deltaSeconds);

    // 停下 240 毫秒后开始歪头，960 毫秒后逐渐回正。拖动期间保持头部稳定。
    const curiosity = ease((idleMs - 240) / 300) * (1 - ease((idleMs - 960) / 550));
    const targetTilt = canTrack && !this.held ? curiosity * this.tiltDirection : 0;
    this.headTilt = approachTarget(this.headTilt, targetTilt, 9, deltaSeconds);
    if (!canTrack) return;

    // 视线取值为 -1 到 1，头和尾的角度用弧度。两耳反向张开，配合歪头。
    eyes.lookX = clamp(eyes.lookX + 0.85 * this.eyeTurn, -1, 1);
    eyes.lookY = clamp(eyes.lookY + 0.22 * this.attention, -1, 1);
    head.yaw += 0.24 * this.headTurn;
    head.roll += 0.26 * this.headTilt;
    head.pitch -= 0.12 * this.attention + 0.09 * Math.abs(this.headTilt);
    earL.splay += 0.22 * this.headTilt;
    earR.splay -= 0.22 * this.headTilt;
    tail.side += 0.27 * this.attention * Math.sin(this.wagPhase);
    // 静止时收起舌头。持续奔跑或拖动时轻喘，短距离移动不会突然张嘴。
    const pantWeight = ease((this.attention - 0.65) / 0.35);
    const pantOpenness = 0.37 + 0.035 * Math.sin((nowMs / 1000) * 10);
    mouth.open = pantWeight * Math.min(0.42, Math.max(mouth.open, pantOpenness));
  }

  step(deltaSeconds, nowMs) {
    const frame = this.controller.update(deltaSeconds, nowMs);
    this.applyPointerExpression(frame, deltaSeconds, nowMs);
    // 松开后爱心在 850 毫秒内淡入再淡出。再次拖动会取消这段效果。
    const sinceReleaseMs = nowMs - this.releasedAtMs;
    if (sinceReleaseMs < 850) frame.pose.fx.hearts = Math.sin((Math.PI * sinceReleaseMs) / 850);
    return this.applyPointerClearance(frame, deltaSeconds);
  }

  applyPointerClearance(frame, deltaSeconds) {
    // 控制器的坐标落在脚下，间距按身体中心计算。仅移动绘制位置，不改系统点击热点。
    const { scale, hotspot } = frame;
    const centerHeight = 32 * scale;
    const centerX = frame.x;
    const centerY = frame.y - centerHeight;
    const deltaX = centerX - hotspot.x;
    const deltaY = centerY - hotspot.y;
    const distance = Math.hypot(deltaX, deltaY);
    const clearance = this.held ? 28 + 54 * scale : 34 + 58 * scale;
    const left = 41 * scale,
      right = this.viewportWidth - left;
    const top = 54 * scale,
      bottom = this.viewportHeight - 45 * scale;
    let targetOffsetX = 0,
      targetOffsetY = 0;

    if (distance < clearance) {
      // 脚下位置和热点接近时方向不稳定，改用身体朝向的反方向。拖动时扣除抓取偏移。
      const heading = frame.pose.root.yaw;
      const trailX = frame.x - hotspot.x;
      const trailY = frame.y - hotspot.y - (this.held ? 10 : 0);
      let angle =
        Math.hypot(trailX, trailY) > 9
          ? Math.atan2(trailY, trailX)
          : Math.atan2(-Math.cos(heading), -Math.sin(heading));

      // 靠近屏幕边缘时，沿间距圆向两侧每次搜索 7.5 度，优先选最接近原方向的位置。
      function fitsViewport(candidateAngle) {
        const x = hotspot.x + clearance * Math.cos(candidateAngle);
        const y = hotspot.y + clearance * Math.sin(candidateAngle);
        return x >= left && x <= right && y >= top && y <= bottom;
      }
      if (!fitsViewport(angle)) {
        for (let stepIndex = 1; stepIndex <= 24; stepIndex++) {
          const angleOffset = (stepIndex * Math.PI) / 24;
          if (fitsViewport(angle + angleOffset)) {
            angle += angleOffset;
            break;
          }
          if (fitsViewport(angle - angleOffset)) {
            angle -= angleOffset;
            break;
          }
        }
      }
      // 进入间距圈的前 18 点逐渐加大避让，消除跨越边界时的抖动。
      const weight = ease((clearance - distance) / 18);
      targetOffsetX = (clearance * Math.cos(angle) - deltaX) * weight;
      targetOffsetY = (clearance * Math.sin(angle) - deltaY) * weight;
    }
    // 离开间距圈后目标偏移归零。最后限制身体中心，再还原为绘制时的脚下坐标。
    const blend = 1 - Math.exp(-deltaSeconds * (this.held ? 21 : 16));
    this.clearanceOffsetX += (targetOffsetX - this.clearanceOffsetX) * blend;
    this.clearanceOffsetY += (targetOffsetY - this.clearanceOffsetY) * blend;
    return {
      ...frame,
      x: clamp(centerX + this.clearanceOffsetX, left, right),
      y: clamp(centerY + this.clearanceOffsetY, top, bottom) + centerHeight,
    };
  }
}
