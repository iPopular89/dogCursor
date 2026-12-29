// CatCursor contributors (MIT) · 详见项目根目录 LICENSE
// 犬类模型与动作。先构建犬种的几何和绘制回调，再注册专属动作。Q 版四个犬种使用相同的三维绘制流程，配置见 registerPuppy。

// 快速定位：搜 createCanine("dog" 改通用造型，搜 Clips.own.dog 改动作，搜 registerMoves 看品种差异。
// 头部局部坐标中，x 向动物左侧，y 向上，z 向鼻尖。长度使用模型单位，最终像素大小还受缩放影响。
// 保留 Rig / Clips 约定的字段和动作名。两个 rig.js 分别是同目录的通用引擎和上级目录的指针交互。
"use strict";

(function (host) {
  const commonJS = typeof require !== "undefined" && typeof module !== "undefined";
  const Rig = host.CatRig || (commonJS ? require("./rig.js") : null);
  const Clips = host.CatClips || (commonJS ? require("./clips.js") : null);
  const { sin, cos, sqrt, abs, min, max, atan2, asin, hypot, PI } = Math;
  const gravityDown = [0, -1, 0];
  const legNames = ["legFL", "legFR", "legBL", "legBR"];

  // 叫声气泡的补充字形。每项先给字宽，再列出组成该字母的折线。
  const barkGlyphs = {
    F: [
      6.4,
      [
        [6.4, 0],
        [0.4, 0.2],
        [0.1, 10.3],
      ],
      [
        [-0.2, 5.2],
        [5, 4.7],
      ],
    ],
    A: [
      8.6,
      [
        [-0.2, 10.2],
        [4.4, -0.3],
        [8.7, 9.9],
      ],
      [
        [1.9, 6.7],
        [6.9, 6.3],
      ],
    ],
    R: [
      7,
      [
        [0.3, 10.3],
        [0.2, 0.1],
      ],
      [
        [-0.3, 0.3],
        [4.4, -0.2],
        [6.4, 2.4],
        [4.2, 5.1],
        [0.4, 5.5],
      ],
      [
        [2.9, 5.4],
        [7.1, 10.2],
      ],
    ],
  };

  // 将世界坐标中的向下方向依次转换到躯干、头部的局部坐标。歪头时两耳仍受同一重力影响。
  function gravityInHeadSpace(pose) {
    let gravityX = 0;
    let gravityY = -1;
    let gravityZ = 0;
    let rotated;
    const rotateIntoLocal = (rotation) => {
      let cosine = cos(rotation.yaw);
      let sine = sin(rotation.yaw);
      rotated = gravityX * cosine - gravityZ * sine;
      gravityZ = gravityX * sine + gravityZ * cosine;
      gravityX = rotated;
      cosine = cos(rotation.pitch);
      sine = sin(rotation.pitch);
      rotated = gravityY * cosine + gravityZ * sine;
      gravityZ = -gravityY * sine + gravityZ * cosine;
      gravityY = rotated;
      cosine = cos(rotation.roll);
      sine = sin(rotation.roll);
      rotated = gravityX * cosine + gravityY * sine;
      gravityY = -gravityX * sine + gravityY * cosine;
      gravityX = rotated;
    };
    rotateIntoLocal(pose.root);
    rotateIntoLocal(pose.head);
    return [gravityX, gravityY, gravityZ];
  }

  // 用中心点和三个半轴表示椭球。r 的顺序对应宽、高、前后深度，改半轴不会移动中心。
  const ellipsoid = (x, y, z, radiusX, radiusY, radiusZ) => ({
    x: x,
    y: y,
    z: z,
    r: [radiusX, radiusY, radiusZ],
  });
  const mouthOpen = (pose) => Math.max(0, min(1.1, (pose.mouth && pose.mouth.open) || 0));

  // 嘴张到 0.12 后舌头才开始伸出，达到 0.42 时完全伸出。叫声特效增强时收回舌头。
  const tongueExtension = (pose, openness) => {
    const progress = max(0, min(1, (openness - 0.12) / 0.3));
    const barkSuppression = 1 - max(0, min(1, (pose.fx.meow || 0) * 10));
    return progress * progress * (3 - 2 * progress) * barkSuppression;
  };

  // 统一采样方向，让相邻截面可以逐方向比较轮廓。提高采样数会增加每帧计算量。
  const sampleCount = 24;
  const circleCos = [];
  const circleSin = [];
  for (let index = 0; index < sampleCount; index++) {
    circleCos.push(cos((index / sampleCount) * 2 * PI));
    circleSin.push(sin((index / sampleCount) * 2 * PI));
  }

  // 把头部局部椭球投影成屏幕椭圆。先旋转三个半轴，再累计投影矩阵的三个独立分量。
  // scale 缩放半轴，padding 沿屏幕法线外扩，用于在相邻色块间留边。
  function projectEllipsoid(skeleton, geometry, shape, padding, scale = 1) {
    const axisX = skeleton.headAxes.x;
    const axisY = skeleton.headAxes.y;
    const axisZ = skeleton.headAxes.z;
    const center = geometry.project(geometry.hp(skeleton, shape.x, shape.y, shape.z));
    const radii = shape.r || [shape.hw, shape.hh, shape.th];
    const cosPitch = cos(shape.a || 0);
    const sinPitch = sin(shape.a || 0);
    const cosRoll = cos(shape.b || 0);
    const sinRoll = sin(shape.b || 0);
    let projectionXX = 0;
    let projectionXY = 0;
    let projectionYY = 0;
    for (const [localX, localY, localZ, radius] of [
      [cosRoll, sinRoll, 0, radii[0]],
      [-cosPitch * sinRoll, cosPitch * cosRoll, sinPitch, radii[1]],
      [sinPitch * sinRoll, -sinPitch * cosRoll, cosPitch, radii[2]],
    ]) {
      const worldX = axisX.x * localX + axisY.x * localY + axisZ.x * localZ;
      const worldY = axisX.y * localX + axisY.y * localY + axisZ.y * localZ;
      const worldZ = axisX.z * localX + axisY.z * localY + axisZ.z * localZ;
      const projectedX = worldX * radius * scale;
      const projectedY = (worldZ * geometry.SE - worldY * geometry.CE) * radius * scale;
      projectionXX += projectedX * projectedX;
      projectionXY += projectedX * projectedY;
      projectionYY += projectedY * projectedY;
    }
    const screenX = [];
    const screenY = [];
    const support = [];
    for (let index = 0; index < sampleCount; index++) {
      const normalX = circleCos[index];
      const normalY = circleSin[index];
      const offsetX = projectionXX * normalX + projectionXY * normalY;
      const offsetY = projectionXY * normalX + projectionYY * normalY;
      const length = sqrt(offsetX * normalX + offsetY * normalY) || 1e-6;
      screenX.push(center.x + offsetX / length + padding * normalX);
      screenY.push(center.y + offsetY / length + padding * normalY);
      support.push(screenX[index] * normalX + screenY[index] * normalY);
    }
    return {
      screenX,
      screenY,
      support,
    };
  }

  // 球体投影只需要投影中心和半径。输出与椭球一致，support 记录各方向上的最远距离。
  function projectSphere(center, radius, geometry) {
    const projected = geometry.project(center);
    const screenX = [];
    const screenY = [];
    const support = [];
    for (let index = 0; index < sampleCount; index++) {
      screenX.push(projected.x + radius * circleCos[index]);
      screenY.push(projected.y + radius * circleSin[index]);
      support.push(screenX[index] * circleCos[index] + screenY[index] * circleSin[index]);
    }
    return {
      screenX,
      screenY,
      support,
    };
  }

  // 每次连接两个相邻截面，沿各法线选更靠外的点，用二次曲线平滑连接相邻点的中点。
  function traceContour(ctx, contours) {
    for (let segment = 0; segment < max(1, contours.length - 1); segment++) {
      const current = contours[segment];
      const next = contours[segment + 1] || current;
      let previousContour =
        current.support[sampleCount - 1] >= next.support[sampleCount - 1] ? current : next;
      let previousX = previousContour.screenX[sampleCount - 1];
      let previousY = previousContour.screenY[sampleCount - 1];
      for (let step = 0; step <= sampleCount; step++) {
        const index = step % sampleCount;
        const outerContour = current.support[index] >= next.support[index] ? current : next;
        const x = outerContour.screenX[index];
        const y = outerContour.screenY[index];
        step
          ? ctx.quadraticCurveTo(previousX, previousY, (previousX + x) / 2, (previousY + y) / 2)
          : ctx.moveTo((previousX + x) / 2, (previousY + y) / 2);
        previousX = x;
        previousY = y;
      }
      ctx.closePath();
    }
  }
  const fillContours = (ctx, color, ...chains) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const chain of chains) traceContour(ctx, chain);
    ctx.fill();
  };

  // 在头部椭球表面采样圆形斑纹。背面的采样点收拢到轮廓，完全背向镜头时不绘制。
  function traceMarking(
    ctx,
    geometry,
    center,
    axisX,
    axisY,
    axisZ,
    direction,
    angularRadius,
    heightRatio = 1,
  ) {
    const camera = geometry.V(0, geometry.SE, geometry.CE);
    const localView = [axisX, axisY, axisZ].map(
      (axis) => geometry.dot(axis, camera) / geometry.dot(axis, axis),
    );
    const viewLength = hypot(...localView);
    const unitView = localView.map((component) => component / viewLength);
    const directionLength = hypot(...direction);
    const normal = direction.map((component) => component / directionLength);
    const referenceAxis = abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const cross = (left, right) => [
      left[1] * right[2] - left[2] * right[1],
      left[2] * right[0] - left[0] * right[2],
      left[0] * right[1] - left[1] * right[0],
    ];
    let tangent = cross(normal, referenceAxis);
    {
      const length = hypot(...tangent);
      tangent = tangent.map((component) => component / length);
    }
    const bitangent = cross(normal, tangent);
    const cosRadius = cos(angularRadius);
    const sinRadius = sin(angularRadius);
    const points = [];
    let visible = normal[0] * unitView[0] + normal[1] * unitView[1] + normal[2] * unitView[2] > 0;
    for (let index = 0; index < 28; index++) {
      const offsetY = sin((index / 28) * 2 * PI) * sinRadius * heightRatio;
      const offsetX = cos((index / 28) * 2 * PI) * sinRadius;
      let point = [0, 1, 2].map(
        (axis) => normal[axis] * cosRadius + tangent[axis] * offsetX + bitangent[axis] * offsetY,
      );
      // 椭圆斑纹沿头骨曲面延伸，拉长后重新投到单位球，避免转头时浮在脸外。
      if (heightRatio !== 1) {
        const length = hypot(...point);
        point = point.map((component) => component / length);
      }
      const facing = point[0] * unitView[0] + point[1] * unitView[1] + point[2] * unitView[2];
      if (facing > 0) visible = true;
      else {
        point = point.map((component, axis) => component - facing * unitView[axis]);
        const length = hypot(...point) || 1;
        point = point.map((component) => (component / length) * 1.05);
      }
      points.push(
        geometry.project(
          geometry.V(
            center.x + axisX.x * point[0] + axisY.x * point[1] + axisZ.x * point[2],
            center.y + axisX.y * point[0] + axisY.y * point[1] + axisZ.y * point[2],
            center.z + axisX.z * point[0] + axisY.z * point[1] + axisZ.z * point[2],
          ),
        ),
      );
    }
    if (!visible) return ((points.length = 0), points);
    let lastPoint = points[27];
    ctx.moveTo((lastPoint.x + points[0].x) / 2, (lastPoint.y + points[0].y) / 2);
    points.forEach((point, index) => {
      const next = points[(index + 1) % 28];
      ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
    });
    ctx.closePath();
    return points;
  }

  // 犬类模型工厂。SK 为头部三个半轴，BODY 为躯干截面，EAR 为耳根和耳长。
  function createCanine(modelId, config) {
    const {
      HEAD: headScale,
      SK: skullSize,
      BODY: bodyShape,
      EAR: earShape,
      UPPER: upperMuzzle,
      NOSE: nose,
      CORNER: mouthCorner,
      LIP: upperLip,
      JAW: jaw,
      MARKS: markings,
      SICKLE: tailCurl = 0,
      TIP: hasTailTip = true,
      LOW: lowerBy = 0,
      LONG: lengthen = 0,
      SWIRL: swirlStart,
      SOCKS: sockHeight,
      MASK: hasFaceMask,
    } = config;

    // 着色与骨架共用同一套耳朵截面，避免转头时色块与轮廓分离。
    const earSections = config.earSections || floppyEars;
    const noseSections = config.noseBase ? [nose, config.noseBase] : [nose];
    // 耳朵朝向与视线的点积超过此值时，耳朵改在脸部之后绘制。
    const earFacingThreshold = 0.12;

    // 生成垂耳截面。根据重力、地面高度和耳朵张角修正耳尖。
    function floppyEars(side, ear, highDetail, geometry) {
      const sectionCount = highDetail ? 17 : 8;
      const steps = 20;
      const gravity = ear.g || gravityDown;
      const floorLimit = (ear.floor == null ? 99 : ear.floor) - 2.6;
      const splay = 1.5 * (ear.splay || 0);
      const pitch = 1.1 * (ear.pitch || 0);
      let directionX = gravity[0] + side * (splay + earShape.flare);
      let directionY = gravity[1] - 0.25;
      let directionZ = geometry.clamp(gravity[2], -0.8, 0.4) - pitch;
      {
        const length = hypot(directionX, directionY, directionZ) || 1;
        directionX /= length;
        directionY /= length;
        directionZ /= length;
      }
      const centerline = [[side * earShape.x, earShape.y, earShape.z]];
      let x = centerline[0][0];
      let y = centerline[0][1];
      let z = centerline[0][2];
      for (let step = 1; step <= steps; step++) {
        const bend = geometry.smooth(step / steps, 0, 0.45);
        let tangentX = side * 0.5 * (1 - bend) + directionX * bend;
        let tangentY = -0.8 * (1 - bend) + directionY * bend;
        let tangentZ = directionZ * bend;

        // 接近地面时逐步减小向下分量，并让左右耳分别向外摊开。越过地面后把中心线拉回。
        let floorOverlap = x * gravity[0] + y * gravity[1] + z * gravity[2] - floorLimit;
        if (floorOverlap > -3) {
          const contact = geometry.smooth(floorOverlap, -3, 0);
          const downwardSpeed =
            max(0, tangentX * gravity[0] + tangentY * gravity[1] + tangentZ * gravity[2]) * contact;
          tangentX += side * 0.35 * contact - downwardSpeed * gravity[0];
          tangentY -= downwardSpeed * gravity[1];
          tangentZ -= downwardSpeed * gravity[2];
        }
        const stepScale = earShape.len / steps / (hypot(tangentX, tangentY, tangentZ) || 1);
        x += tangentX * stepScale;
        y += tangentY * stepScale;
        z += tangentZ * stepScale;
        floorOverlap = x * gravity[0] + y * gravity[1] + z * gravity[2] - floorLimit;
        if (floorOverlap > 0) {
          x -= floorOverlap * gravity[0];
          y -= floorOverlap * gravity[1];
          z -= floorOverlap * gravity[2];
        }

        // 以放大后的头骨为边界，避免耳朵穿入脸部。1.6 是耳朵与头骨之间的间隙。
        const skullDistance = hypot(
          x / (skullSize[0] + 1.6),
          y / (skullSize[1] + 1.6),
          z / (skullSize[2] + 1.6),
        );
        if (skullDistance < 1) {
          x /= skullDistance;
          y /= skullDistance;
          z /= skullDistance;
        }
        centerline.push([x, y, z]);
      }

      // 固定耳根和耳尖，只平滑中间节点。随后从耳尖向耳根重新取样，供骨架拼接截面。
      for (let pass = 0; pass < 14; pass++)
        for (let index = 1, previous = centerline[0]; index < steps; index++) {
          const current = centerline[index];
          const next = centerline[index + 1];
          centerline[index] = [
            (previous[0] + 2 * current[0] + next[0]) / 4,
            (previous[1] + 2 * current[1] + next[1]) / 4,
            (previous[2] + 2 * current[2] + next[2]) / 4,
          ];
          previous = current;
        }
      const sections = [];
      for (let index = 0; index < sectionCount; index++) {
        const progress = 1 - index / (sectionCount - 1);
        const segment = min(steps - 1, Math.floor(progress * steps));
        const fraction = progress * steps - segment;
        const start = centerline[segment];
        const end = centerline[segment + 1];
        const before = centerline[max(0, segment - 1)];
        const after = centerline[min(steps, segment + 2)];
        let tangentX = after[0] - before[0];
        let tangentY = after[1] - before[1];
        let tangentZ = after[2] - before[2];
        const length = hypot(tangentX, tangentY, tangentZ) || 1;
        tangentX /= length;
        tangentY /= length;
        tangentZ /= length;

        // thick 与 wide 都按耳根到耳尖排列，五个值形成四段。增删控制点时要同步修改分段数。
        const profilePosition = progress * 4;
        const profileIndex = min(3, Math.floor(profilePosition));
        const sampleProfile = (profile) =>
          geometry.mix(
            profile[profileIndex],
            profile[profileIndex + 1],
            geometry.smooth(profilePosition - profileIndex, 0, 1),
          );
        sections.push({
          x: start[0] + (end[0] - start[0]) * fraction,
          y: start[1] + (end[1] - start[1]) * fraction,
          z: start[2] + (end[2] - start[2]) * fraction,
          hw: sampleProfile(earShape.thick),
          hh: 3.6,
          th: sampleProfile(earShape.wide),
          a: asin(geometry.clamp(-tangentZ, -0.96, 0.96)),
          b: atan2(tangentX, -tangentY),
        });
      }
      return sections;
    }

    // 下颌围绕 (hy, hz) 旋转。0.95 控制最大开合角的比例，y、z 是下颌末端相对转轴的偏移。
    function jawSections(openness) {
      const angle = 0.95 * openness;
      const cosine = cos(angle);
      const sine = sin(angle);
      const { hy: hingeY, hz: hingeZ, y: offsetY, z: offsetZ, r: radius } = jaw;
      return [
        upperMuzzle[1],
        ellipsoid(
          0,
          hingeY + offsetY * cosine - offsetZ * sine,
          hingeZ + offsetY * sine + offsetZ * cosine,
          radius,
          3.5,
          5,
        ),
      ];
    }

    // 三个截面依次是舌根、舌中和舌尖。末端的 5.6 控制下垂距离，1.5 控制向前伸出的距离。
    function tongueSections(openness, extension) {
      const jawTip = jawSections(openness)[1];
      return [
        ellipsoid(0, jawTip.y + 2.2, jawTip.z - 3, 4.4, 2, 4),
        ellipsoid(0, jawTip.y + 1.4 - 0.6 * extension, jawTip.z + 3.4, 4.5, 1.9, 2.6),
        ellipsoid(
          0,
          jawTip.y - 1 - 5.6 * extension,
          jawTip.z + 3.6 + 1.5 * extension,
          4.1,
          2.6,
          1.7,
        ),
      ];
    }

    // 由嘴角、上唇和下颌内侧围成闭合的口腔区域。嘴角重复一次以闭合轮廓。
    function mouthSections(openness) {
      const jawTip = jawSections(openness)[1];
      return [
        mouthCorner,
        upperLip,
        ellipsoid(0, jawTip.y + 2.7, jawTip.z + 0.2, jaw.lip, 1.8, 3.8),
        mouthCorner,
      ];
    }

    // 构造头部几何，口鼻部分随张嘴程度变化。
    function buildSkull(pose) {
      const openness = mouthOpen(pose);
      const chains = [upperMuzzle, [upperMuzzle[2], ...noseSections]];
      if (openness > 0.02) {
        const lowerJaw = jawSections(openness);
        const extension = tongueExtension(pose, openness);
        chains.push(lowerJaw, mouthSections(openness));
        if (extension > 0.02) {
          chains.push(tongueSections(openness, extension).slice(1));
        }
      }
      return chains;
    }

    // MARKS 的每项依次为方位角、仰角和斑纹角半径（弧度），可选第四项为纵向拉伸倍数。方位角非零时左右镜像。
    function paintMarkings(ctx, skeleton, geometry, coat, restoreOccluders, parts) {
      const axisX = skeleton.headAxes.x;
      const axisY = skeleton.headAxes.y;
      const axisZ = skeleton.headAxes.z;
      const scaleVector = (vector, scale) =>
        geometry.V(vector.x * scale, vector.y * scale, vector.z * scale);
      const samples = [];
      ctx.fillStyle = coat.tan;
      ctx.beginPath();
      for (const [azimuth, elevation, angularRadius, heightRatio] of markings)
        for (const side of azimuth ? [1, -1] : [1])
          samples.push(
            ...traceMarking(
              ctx,
              geometry,
              skeleton.head,
              scaleVector(axisX, skullSize[0]),
              scaleVector(axisY, skullSize[1]),
              scaleVector(axisZ, skullSize[2]),
              [side * sin(azimuth) * cos(elevation), sin(elevation), cos(azimuth) * cos(elevation)],
              angularRadius,
              heightRatio,
            ).filter((point, index) => index % 4 === 0),
          );
      ctx.fill();
      samples.forEach((point) => {
        point.depth += 1.5;
      });
      restoreOccluders(samples, parts);
    }

    // 卷尾内侧的装饰线沿尾椎曲率方向偏移。侧视时加粗，正对卷曲平面边缘时淡出。
    function paintTailSwirl(ctx, skeleton, geometry, coat, restoreOccluders, inFront) {
      const tail = skeleton.tail;
      const segmentCount = geometry.DIM.tailN;
      const points = [];
      const planeNormal = geometry.nrm(
        geometry.cross(geometry.sub(tail[1], tail[0]), geometry.sub(tail[4], tail[3])),
      );
      const lineWidth =
        1.5 *
        geometry.smooth(abs(planeNormal.y * geometry.SE + planeNormal.z * geometry.CE), 0.2, 0.5);
      if (!(lineWidth < 0.1)) {
        for (let index = swirlStart; index < segmentCount; index++) {
          const incoming = geometry.sub(tail[index], tail[index - 1]);
          const outgoing = geometry.sub(tail[index + 1], tail[index]);
          const curvature = geometry.sub(outgoing, incoming);
          const length = hypot(curvature.x, curvature.y, curvature.z) || 1;
          const inset =
            geometry.mix(
              geometry.DIM.tailR0,
              geometry.DIM.tailR1,
              Math.pow(index / segmentCount, 0.9),
            ) * geometry.mix(0.4, 0.95, index / segmentCount);
          points.push(
            geometry.project(
              geometry.V(
                tail[index].x + (curvature.x / length) * inset,
                tail[index].y + (curvature.y / length) * inset,
                tail[index].z + (curvature.z / length) * inset,
              ),
            ),
          );
        }
        ctx.strokeStyle = coat.rim;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = ctx.lineJoin = "round";
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        for (let index = 1; index < points.length - 1; index++)
          ctx.quadraticCurveTo(
            points[index].x,
            points[index].y,
            (points[index].x + points[index + 1].x) / 2,
            (points[index].y + points[index + 1].y) / 2,
          );
        ctx.stroke();
        points.forEach((point) => {
          point.depth += 8;
        });
        restoreOccluders(points, [geometry.BODY, 1, 2, 3, 4]);
        if (
          !inFront &&
          points.some(
            (point) => geometry.depthAt(point.x, point.y, 1 << geometry.SKULL) > point.depth,
          )
        ) {
          fillContours(ctx, coat.fur, [
            projectEllipsoid(skeleton, geometry, ellipsoid(0, 0, 0, ...skullSize), 1.2),
          ]);
        }
      }
    }

    // 浅色袜套从爪子向膝盖延伸，sockHeight 是插值比例。按深度从远到近绘制，避免盖住近侧腿。
    function paintSocks(ctx, skeleton, geometry, coat, restoreOccluders) {
      const facing = (end, start) => {
        const delta = geometry.sub(end, start);
        return (
          (delta.y * geometry.SE + delta.z * geometry.CE) / (hypot(delta.x, delta.y, delta.z) || 1)
        );
      };
      const forwardFacing = facing(skeleton.chest, skeleton.pelvis);
      const lateralFacing = facing(skeleton.legFL.hip, skeleton.legFR.hip);
      legNames
        .map((legName, index) => {
          const leg = skeleton[legName];
          const occlusion =
            max(0, index < 2 ? -forwardFacing : forwardFacing) +
            max(0, index % 2 ? lateralFacing : -lateralFacing);
          const visibility = 1 - geometry.smooth(occlusion, 0.68, 0.86);
          const paw = geometry.project(leg.paw);
          paw.depth += 12;
          return {
            index,
            paw,
            visibility,
            foot: (padding) => [
              projectSphere(
                geometry.lerpV(leg.paw, leg.knee, sockHeight),
                6.6 * visibility + padding,
                geometry,
              ),
              projectSphere(leg.paw, 7.2 * visibility + padding, geometry),
              projectSphere(leg.foot, 7 * visibility + padding, geometry),
            ],
          };
        })
        .sort((left, right) => left.paw.depth - right.paw.depth)
        .forEach(({ index, paw, visibility, foot: footContours }) => {
          visibility < 0.05 ||
            (fillContours(ctx, coat.fur, footContours(1.3 * visibility)),
            fillContours(ctx, coat.tan, footContours(0)),
            restoreOccluders(
              [paw],
              [geometry.BODY, 1, 2, 3, 4].filter((part) => part !== index + 1),
            ));
        });
    }

    // 犬类底色和花纹。毛色来自当前模型的 coats 配置。
    function paintCanine(ctx, skeleton, pose, geometry, options) {
      const coat = options.coat;
      const openness = mouthOpen(pose);
      const camera = geometry.V(0, geometry.SE, geometry.CE);
      const upright = geometry.up(skeleton);

      // 九个部位各占一位。depthAt 会跳过置位的部位，清除对应位即可只检测指定候选部位。
      const allParts = 511;
      const excludeParts = (...parts) =>
        parts.reduce((bits, part) => bits & ~(1 << part), allParts);
      const contourFor = (shape, padding = 0.5, scale = 1) =>
        projectEllipsoid(skeleton, geometry, shape, padding, scale);
      const contoursForPart = (part) => {
        if (part === geometry.TAIL)
          return skeleton.tail.map((point, index) =>
            projectSphere(
              point,
              geometry.mix(
                geometry.DIM.tailR0,
                geometry.DIM.tailR1,
                Math.pow(index / geometry.DIM.tailN, 0.9),
              ),
              geometry,
            ),
          );
        if (part === geometry.BODY)
          return [0, 0.25, 0.5, 0.75, 1].map((progress) => {
            const pelvisWeight = (1 - progress) * (1 - progress);
            const midWeight = 2 * progress * (1 - progress);
            const chestWeight = progress * progress;
            const radiusAt = (region) =>
              geometry.mix(bodyShape[region][0], bodyShape[region][1], upright);
            return projectSphere(
              geometry.spine(skeleton, progress),
              (pelvisWeight * radiusAt("pelvis") +
                midWeight * radiusAt("mid") +
                chestWeight * radiusAt("chest")) *
                0.96,
              geometry,
            );
          });
        const leg = skeleton[legNames[part - 1]];
        const anchor = geometry.lerpV(leg.hip, leg._front ? skeleton.chest : skeleton.pelvis, 0.22);
        const controlCoordinate = (axis) =>
          leg.knee[axis] * 1.7 - (leg.hip[axis] + leg.paw[axis]) * 0.35;
        const controlPoint = geometry.V(
          controlCoordinate("x"),
          controlCoordinate("y"),
          controlCoordinate("z"),
        );
        const body = Rig.ANIMALS[modelId].body;
        const upperRadius = leg._front ? body.front[0] : geometry.mix(...body.back[0], upright);
        const middleRadius = leg._front ? body.front[1] : geometry.mix(...body.back[1], upright);
        return [0, 0.25, 0.5, 0.75, 1]
          .map((progress) =>
            projectSphere(
              geometry.bez(anchor, controlPoint, leg.paw, progress),
              (1 - progress) * (1 - progress) * upperRadius +
                2 * progress * (1 - progress) * middleRadius +
                progress * progress * body.paw,
              geometry,
            ),
          )
          .concat([projectSphere(leg.foot, 5, geometry)]);
      };

      // 叠加花纹后，在采样点检查哪些身体部位挡在前方。每个命中的部位只补画一次底色。
      const restoreOccluders = (samples, candidates) => {
        const exclusionMask = excludeParts(...candidates);
        let pending = candidates.slice();
        let occluders = [];
        for (const sample of samples)
          if (
            pending.length &&
            geometry.depthAt(sample.x, sample.y, exclusionMask) > sample.depth + 1
          )
            for (const part of pending.slice())
              if (geometry.depthAt(sample.x, sample.y, excludeParts(part)) > sample.depth + 1) {
                occluders.push(part);
                pending = pending.filter((otherPart) => otherPart !== part);
              }
        if (occluders.length) {
          fillContours(ctx, coat.fur, ...occluders.map(contoursForPart));
        }
      };
      const bodyParts = [geometry.BODY, 1, 2, 3, 4, geometry.TAIL];
      const coverWithSkull = (facing) => {
        const scale = geometry.mix(
          0.74,
          1,
          geometry.smooth(-facing, -earFacingThreshold, 0.38 - earFacingThreshold),
        );
        if (facing < earFacingThreshold) {
          fillContours(ctx, coat.fur, [contourFor(ellipsoid(0, 0, 0, ...skullSize), 0, scale)]);
        }
      };

      // 尾尖浅色从尾长的 72% 处开始。改变起点可调整色块长度，末尾的 1 表示尾尖。
      const paintTailTip = () => {
        if (!hasTailTip) return;
        const tail = skeleton.tail;
        const segmentCount = geometry.DIM.tailN;
        const tip = geometry.project(tail[segmentCount]);
        if (geometry.depthAt(tip.x, tip.y, 1 << geometry.TAIL) > tip.depth + 14) return;
        const samples = [0.72, 0.8, 0.88, 0.94, 1].map((progress) => {
          const index = min(segmentCount - 1, Math.floor(progress * segmentCount));
          return geometry.lerpV(tail[index], tail[index + 1], progress * segmentCount - index);
        });
        fillContours(
          ctx,
          coat.tan,
          samples.map((point, index) =>
            projectSphere(point, 4.6 + (0.4 * (index + 1)) / 5, geometry),
          ),
        );
        restoreOccluders(samples.map(geometry.project), [geometry.BODY, 1, 2, 3, 4]);
        if (
          samples.some((point) => {
            const projected = geometry.project(point);
            return (
              geometry.depthAt(projected.x, projected.y, excludeParts(geometry.SKULL)) >
              projected.depth
            );
          })
        ) {
          fillContours(ctx, coat.fur, [contourFor(ellipsoid(0, 0, 0, ...skullSize), 1.2)]);
        }
      };

      // 比较尾尖和头部沿视线的深度，决定尾尖与卷尾线应在脸部之前还是之后画。
      const tailInFront =
        skeleton.tail[geometry.DIM.tailN].z * geometry.CE +
          skeleton.tail[geometry.DIM.tailN].y * geometry.SE >
        skeleton.head.z * geometry.CE + skeleton.head.y * geometry.SE;
      tailInFront || paintTailTip();
      if (swirlStart && !tailInFront) {
        paintTailSwirl(ctx, skeleton, geometry, coat, restoreOccluders, false);
      }

      // 两耳由远到近排序。用靠近耳尖的一半截面估计朝向，避免只看耳根导致侧脸时排序错误。
      const ears = [1, -1]
        .map((side) => {
          const sections = earSections(
            side,
            side > 0 ? pose.earL : pose.earR,
            options.hi,
            geometry,
          );
          const axes = skeleton.headAxes;
          const sampleSize = (sections.length >> 1) + 1;
          let sumX = 0;
          let sumY = 0;
          let sumZ = 0;
          for (let index = 0; index < sampleSize; index++) {
            sumX += sections[index].x / skullSize[0];
            sumY += sections[index].y / skullSize[1];
            sumZ += sections[index].z / skullSize[2];
          }
          const facing =
            geometry.dot(
              geometry.V(
                axes.x.x * sumX + axes.y.x * sumY + axes.z.x * sumZ,
                axes.x.y * sumX + axes.y.y * sumY + axes.z.y * sumZ,
                axes.x.z * sumX + axes.y.z * sumY + axes.z.z * sumZ,
              ),
              camera,
            ) /
            headScale /
            (hypot(sumX, sumY, sumZ) || 1);
          return {
            sections,
            facing,
          };
        })
        .sort((left, right) => left.facing - right.facing);
      const paintEar = (ear) => {
        if (coat.ear) {
          fillContours(
            ctx,
            coat.ear,
            ear.sections.map((section) => contourFor(section, 0.6)),
          );
        }
        // 耳内浅色沿立耳截面的前侧分布。侧身和背身时随视角淡出，耳根止于头顶。
        if (coat.innerEar && headFacing > 0.35) {
          const inset = ear.sections
            .slice(2, Math.ceil(ear.sections.length * 0.57))
            .map((section) =>
              contourFor(
                {
                  ...section,
                  z: section.z + section.th * 0.48,
                  hw: section.hw * 0.55,
                  hh: section.hh * 0.6,
                  th: section.th * 0.3,
                },
                0,
              ),
            );
          ctx.save();
          ctx.globalAlpha *= geometry.smooth(headFacing, 0.35, 0.8);
          fillContours(ctx, coat.innerEar, inset);
          ctx.restore();
        }
      };
      const restoreEarOcclusion = (ear) => {
        if (!coat.ear) return;
        const samples = [];
        const forward = skeleton.headAxes.z;
        ear.sections.forEach((section, index) => {
          if (index % 2 === 0)
            for (const offset of [-0.75, 0, 0.75]) {
              const point = geometry.project(
                geometry.add(
                  geometry.hp(skeleton, section.x, section.y, section.z),
                  forward,
                  section.th * offset,
                ),
              );
              point.depth += 2;
              samples.push(point);
            }
        });
        restoreOccluders(samples, bodyParts);
      };
      const headFacing = geometry.dot(skeleton.headAxes.z, camera) / headScale;
      const lowerJaw = openness > 0.02 ? jawSections(openness) : null;
      const extension = lowerJaw ? tongueExtension(pose, openness) : 0;

      // 分层绘制下颌、口腔、舌头、上吻和鼻头。背对镜头时先画鼻头和舌头，让上吻遮住它们。
      const paintMuzzle = () => {
        const layers = [];
        if (lowerJaw) {
          layers.push([coat.tan, lowerJaw], [coat.mouth, mouthSections(openness)]);
          if (extension > 0.02) {
            layers.push([coat.tongue, tongueSections(openness, extension)]);
          }
        }
        layers.push([coat.tan, upperMuzzle.slice(1)], [coat.nose, noseSections]);
        if (headFacing < -0.1) {
          const noseLayer = layers.pop();
          const tongueLayers = layers[2] && layers[2][0] === coat.tongue ? layers.splice(2, 1) : [];
          layers.unshift(noseLayer, ...tongueLayers);
        }
        if (sockHeight) {
          fillContours(
            ctx,
            coat.fur,
            upperMuzzle.slice(1).map((section) => contourFor(section, 2.2)),
            ...(lowerJaw ? [[contourFor(lowerJaw, 2.2)]] : []),
          );
        }
        for (const [color, sections] of layers)
          fillContours(
            ctx,
            color,
            sections.map((section) => contourFor(section, color === coat.tan ? 0.7 : 0.2)),
          );
        // 唇线取样自吻部椭球的下半面，沿两颊向上弯。张嘴和侧转时渐隐。
        if (config.smile && headFacing > 0.35 && openness < 0.26) {
          const tip = upperMuzzle[2];
          ctx.save();
          ctx.globalAlpha *=
            geometry.smooth(headFacing, 0.35, 0.8) * (1 - geometry.smooth(openness, 0.08, 0.26));
          ctx.strokeStyle = coat.nose;
          ctx.lineWidth = 1.15;
          ctx.lineCap = "round";
          ctx.beginPath();
          for (let index = -8; index <= 8; index++) {
            const t = index / 8;
            const x = t * 0.65;
            const y = -0.72 + 0.37 * t * t;
            const z = sqrt(1 - x * x - y * y);
            const point = geometry.project(
              geometry.hp(skeleton, tip.r[0] * x, tip.y + tip.r[1] * y, tip.z + tip.r[2] * z),
            );
            ctx.lineTo(point.x, point.y);
          }
          ctx.stroke();
          ctx.restore();
        }
      };
      const restoreMuzzleOcclusion = () =>
        restoreOccluders(
          upperMuzzle
            .slice(1)
            .concat(noseSections)
            .map((section) => {
              const point = geometry.project(
                geometry.hp(skeleton, section.x, section.y, section.z),
              );
              point.depth += section.r[2] * 0.6;
              return point;
            }),
          bodyParts,
        );
      const coverMask = () => {
        if (hasFaceMask && headFacing < 0.3) {
          fillContours(ctx, coat.fur, [
            contourFor(
              ellipsoid(0, 0, 0, ...skullSize),
              0,
              geometry.mix(0.05, 1, geometry.smooth(-headFacing, -0.3, 0.12)),
            ),
          ]);
        }
      };
      if (headFacing < 0) {
        paintMuzzle();
        hasFaceMask ? coverMask() : coverWithSkull(headFacing);
      }
      for (const ear of ears)
        if (ear.facing < earFacingThreshold) {
          paintEar(ear);
          restoreEarOcclusion(ear);
          coverWithSkull(ear.facing);
        }
      if (sockHeight) {
        paintSocks(ctx, skeleton, geometry, coat, restoreOccluders);
      }
      if (markings) {
        paintMarkings(ctx, skeleton, geometry, coat, restoreOccluders, bodyParts);
      }
      if (headFacing >= 0) {
        paintMuzzle();
        coverMask();
      }
      restoreMuzzleOcclusion();
      for (const ear of ears)
        if (ear.facing >= earFacingThreshold) {
          if (coat.ear === coat.tan) {
            fillContours(
              ctx,
              coat.fur,
              ear.sections.map((section) => contourFor(section, 2.4)),
            );
          }
          paintEar(ear);
          restoreEarOcclusion(ear);
        }
      if (tailInFront) {
        paintTailTip();
      }
      if (swirlStart && tailInFront) {
        paintTailSwirl(ctx, skeleton, geometry, coat, restoreOccluders, true);
      }
    }

    // 短腿犬站立时降低躯干，并向相反方向移动骨盆和胸部。趴下时减弱修正，避免身体陷入地面。
    function adjustBodyProportions(pose) {
      const progress = max(0, min(1, (pose.pelvis.y - 12) / 10));
      const weight = progress * progress * (3 - 2 * progress);
      const shift = (joint, offset) =>
        Object.assign({}, joint, {
          y: joint.y - lowerBy * weight,
          z: joint.z + offset * weight,
        });
      return Object.assign({}, pose, {
        pelvis: shift(pose.pelvis, -lengthen),
        chest: shift(pose.chest, lengthen),
        head: shift(pose.head, lengthen),
      });
    }

    // 根据体型、躯干旋转和尾巴抬起程度修正耳朵与尾巴。
    function adaptPose(pose, geometry) {
      for (const glyph in barkGlyphs)
        geometry.LETTERS[glyph] || (geometry.LETTERS[glyph] = barkGlyphs[glyph]);
      if (lowerBy) {
        pose = adjustBodyProportions(pose);
      }
      const adjusted = Object.assign({}, pose);
      const gravity = gravityInHeadSpace(pose);
      const tail = pose.tail;
      const curlWeight = max(0, min(1, (tail.lift - 0.2) / 0.5));
      const root = pose.root;
      const squash = root.squash || 1;
      const pivotY = root.pivotY || 0;
      const lateralScale = 1 / sqrt(squash);
      const worldHeight = (x, y, z) =>
        (x * lateralScale * sin(root.roll) + (y * squash - pivotY) * cos(root.roll)) *
          cos(root.pitch) -
        z * lateralScale * sin(root.pitch) +
        pivotY;
      const pelvis = pose.pelvis;
      const chest = pose.chest;
      const head = pose.head;
      const headPull = Rig.ANIMALS[modelId].headPull;
      const bodyLift = max(
        0,
        8 - min(worldHeight(pelvis.x, pelvis.y, pelvis.z), worldHeight(chest.x, chest.y, chest.z)),
      );
      const floorDistance =
        max(
          worldHeight(
            geometry.mix(chest.x, head.x, headPull),
            geometry.mix(chest.y, head.y, headPull),
            geometry.mix(chest.z, head.z, headPull),
          ) + bodyLift,
          hypot(gravity[0] * skullSize[0], gravity[1] * skullSize[1], gravity[2] * skullSize[2]) *
            headScale,
        ) / headScale;
      adjusted.earL = Object.assign({}, pose.earL, {
        g: gravity,
        floor: floorDistance,
      });
      adjusted.earR = Object.assign({}, pose.earR, {
        g: gravity,
        floor: floorDistance,
      });
      adjusted.tail = Object.assign({}, tail, {
        curlUp: tail.curlUp + tailCurl * curlWeight,
      });
      return adjusted;
    }
    return {
      kind: "dog",
      head: headScale,
      mouth: false,
      ears: earSections,
      skull: buildSkull,
      paint: paintCanine,
      pose: adaptPose,
      body: bodyShape,
      dim: Object.assign(
        {
          skull: skullSize,
        },
        config.dim,
      ),
      earLoose: true,
      earMelt: 3,
    };
  }

  // 犬类共用五官颜色。下方 coats 可以按模型覆盖默认颜色。
  const palette = {
    eye: "#FFE9C6",
    lid: "#2B1509",
    pupil: "#1D0D04",
    mouth: "#701B27",
    tongue: "#F08C91",
    nose: "#17100D",
  };

  // Q 版使用这里的 dog 模型作为基础。SK 按左右、上下、前后排列头骨半轴。
  const dogShape = {
    // HEAD 控制整体头身比。下方各犬种可以独立覆盖这个比例。
    HEAD: 0.88,
    SK: [25.2, 21.3, 21],

    // 三组躯干半径从骨盆过渡到胸部，neck 单独控制颈部。每对数值随姿态插值。
    BODY: {
      pelvis: [14.2, 18.4],
      mid: [13.6, 18.4],
      chest: [15.6, 17.4],
      neck: [11.6, 13.4],
    },

    // 抬尾时附加的上卷角，单位为弧度。下方 tailLen 控制实际尾长。
    SICKLE: 0.45,

    // 垂耳的 x 为单侧耳根偏移，len 控制长度，flare 越大越向外张。
    EAR: {
      x: 18.6,
      y: 12.6,
      z: -3,
      len: 27.5,
      flare: 0.16,
      thick: [2.6, 3.5, 4.1, 3.9, 3],
      wide: [6.6, 8.4, 9, 8.5, 5.4],
    },

    // 上吻从脸部到鼻尖由三个椭球相连。缩短口鼻时一起减小末端、鼻头和嘴唇的 z，避免鼻头悬空。
    UPPER: [
      ellipsoid(0, -6.8, 11, 13, 8.4, 9),
      ellipsoid(0, -7.2, 20.5, 10.6, 7.6, 8),
      ellipsoid(0, -7.4, 27.8, 8.8, 6.4, 6.4),
    ],
    NOSE: ellipsoid(0, -3.6, 32.2, 4.4, 3.4, 3.1),
    CORNER: ellipsoid(0, -9.2, 18, 5.4, 1.6, 2.6),
    LIP: ellipsoid(0, -9.6, 27, 6.9, 2.8, 5),

    // 下颌转轴、末端和下唇宽度。调整后同时预览闭嘴、喘气和叫声姿态。
    JAW: {
      hy: -8.5,
      hz: 11,
      y: -2,
      z: 14,
      r: 7.4,
      lip: 5.6,
    },

    // tailR0 / tailR1 为尾根和尾尖半径。eyeAz / eyeEl 控制眼睛的水平和垂直角位置，eyeR 为半径。
    dim: {
      tailLen: 36,
      tailR0: 5.3,
      tailR1: 3.3,
      eyeAz: 0.44,
      eyeEl: 0.24,
      eyeR: 5.3,
      spinEl: 1.14,
      spinR: 7,
    },
  };
  Rig.addAnimal(
    "dog",
    Object.assign(createCanine("dog", dogShape), {
      scale: 1,
      badge: [25, 55.5, 0.66],
      word: "WOOF",
      coats: {
        dog: Object.assign({}, palette, {
          label: "Brown dog",
          fur: "#93603C",
          rim: "#56331E",
          ear: "#56331E",
          tan: "#EFCB99",
          spin: [
            [255, 255, 255],
            [84, 48, 25],
          ],
        }),
      },
    }),
  );

  // 立耳由从耳尖到耳根的一系列椭球组成，参与和身体相同的投影、深度判断与外轮廓融合。
  // 边牧耳尖向前折，柯基向两侧张开，哈士奇向上收尖。
  function shapedEars(style) {
    return function earSections(side, ear, highDetail) {
      const count = highDetail ? 16 : 9;
      const rounded = style === "round";
      const folded = style === "folded";
      const tilt = ear.pitch * 0.55;
      const height = folded ? 24 : rounded ? 17 : 15.5;
      const sections = [];
      for (let index = 0; index < count; index++) {
        // 截面从尖端排到耳根。边牧仅在外侧 45% 的区间向前折下。
        const progress = 1 - index / (count - 1);
        const fold = folded ? max(0, (progress - 0.55) / 0.45) : 0;
        // 宽耳根配合圆钝的尖端。柯基向外展开成扇形，哈士奇的耳根更靠近头顶中央。
        const taper = rounded
          ? sqrt(1 - 0.84 * progress ** 3)
          : 1 - (folded ? 0.64 : 0.61) * progress;
        const baseX = folded ? 13 : rounded ? 14 : 11;
        const reach = folded ? 5 : rounded ? 11 : 5;
        sections.push({
          x: side * (baseX + progress * (reach + ear.splay * 3) + fold * 9),
          y: 12 + progress * height * cos(tilt) - fold * 18,
          z: -2 - progress * height * sin(tilt) + fold * 10,
          hw: (folded ? 9.5 : rounded ? 12.6 : 11.6) * taper,
          hh: folded ? 3.2 : 4.5,
          th: (folded ? 5 : 6.3) * taper,
          a: 0,
          b: side * 0.21,
        });
      }
      return sections;
    };
  }

  // 头骨、口鼻和下颌使用同一套局部坐标。短吻由连续的椭球构成，侧脸仍保留鼻尖。
  // 毛色使用原版的 eye / lid / pupil 三个通道，不额外绘制眼睛贴图。
  function registerPuppy(id, coat, shape) {
    const config = {
      ...dogShape,
      HEAD: 0.94,
      SK: [24.5, 22, 21],
      ...shape,
      dim: { ...dogShape.dim, eyeAz: 0.49, eyeEl: 0.205, eyeR: 5.25, eyeW: 1.5, ...shape.dim },
    };
    Rig.addAnimal(id, {
      ...createCanine(id, config),
      word: "WOOF",
      badge: [25, 55.5, 0.66],
      coats: { [id]: { ...palette, spin: Rig.COATS.dog.spin, ear: null, ...coat } },
    });
  }

  // 犬吻从脸颊逐渐收至鼻尖。下颌和唇线一起前移，张嘴时舌头仍从吻部下方伸出。
  function dogMuzzle(length, width) {
    return {
      smile: true,
      // 鼻头上宽下窄，底部朝向嘴角弧线。
      noseBase: ellipsoid(0, -6.25, length + 5.6, 2.6, 2.1, 2.3),
      UPPER: [
        ellipsoid(0, -6, 12, 13, 8, 9),
        ellipsoid(0, -7.5, 20, 11, 7, 8),
        ellipsoid(0, -7.7, length, width, 6.5, 6.5),
      ],
      NOSE: ellipsoid(0, -4.2, length + 5.4, 4.7, 2.65, 3.1),
      CORNER: ellipsoid(0, -9, 18, 5, 1.5, 2.4),
      LIP: ellipsoid(0, -10.2, length - 1, 6.4, 2.5, 4),
      JAW: { hy: -8.5, hz: 11, y: -2, z: length - 13, r: 7, lip: 5.6 },
    };
  }

  // 柯基：降低站姿、延长躯干，白色口吻向两颊延伸。
  registerPuppy(
    "corgi",
    {
      fur: "#EF8C30",
      innerEar: "#FFBD79",
      rim: "#B4520F",
      tan: "#FFF4D9",
      eye: "#FFF5DD",
      pupil: "#231607",
    },
    {
      HEAD: 0.96,
      LOW: 5,
      LONG: 3,
      ...dogMuzzle(26, 9.4),
      earSections: shapedEars("round"),
      MARKS: [
        [0.35, -0.51, 0.44],
        [0, 0.02, 0.135, 2.7],
      ],
      dim: { tailLen: 14, tailR0: 6, tailR1: 5 },
    },
  );
  // 哈士奇：深灰背毛、冰蓝眼圈和上卷尾。
  registerPuppy(
    "husky",
    {
      fur: "#455469",
      innerEar: "#97A6B8",
      rim: "#263040",
      tan: "#F5F9FF",
      eye: "#83DBFF",
      lid: "#273749",
      pupil: "#13202B",
    },
    {
      ...dogMuzzle(28.5, 8.6),
      earSections: shapedEars("pointed"),
      SICKLE: 1.52,
      MARKS: [
        [0.55, -0.04, 0.46],
        [0, -0.42, 0.45],
      ],
      dim: { tailLen: 37, tailR0: 6, tailR1: 4.8 },
    },
  );
  // 边牧：沿用黑猫的琥珀色空心圆眼，额头留一条白斑。
  registerPuppy(
    "collie",
    {
      fur: "#101015",
      rim: "#35353B",
      tan: "#FFFCF3",
      eye: Rig.COATS.black.eye,
      lid: Rig.COATS.black.lid,
      pupil: null,
    },
    {
      ...dogMuzzle(26.5, 8.3), // 边牧的口吻略窄，保留额头白斑。
      earSections: shapedEars("folded"),
      MARKS: [[0, 0.22, 0.145, 3.9]],
      dim: { tailLen: 43, tailR0: 6, tailR1: 4.8 },
    },
  );
  // 金毛：耳朵沿用重力驱动的垂耳模型，尾巴加厚并取消白色尾尖。
  registerPuppy(
    "golden",
    {
      fur: "#F3AF43",
      rim: "#B56D1F",
      tan: "#FFE0A0",
      ear: "#C67B26",
      eye: "#FFF2D4",
      pupil: "#301B0B",
    },
    {
      ...dogMuzzle(26, 9.2), // 金毛的口吻更宽圆。
      EAR: { ...dogShape.EAR, len: 29, thick: [3, 4, 5.5, 5.5, 3.8], wide: [6, 8, 10, 10, 6] },
      TIP: false,
      SICKLE: 0.22,
      dim: { tailLen: 40, tailR0: 6.3, tailR1: 5 },
    },
  );

  // 巴哥犬单独注册。短吻、面罩和卷尾只影响 pug 模型。
  Rig.addAnimal(
    "pug",
    Object.assign(
      createCanine("pug", {
        HEAD: 0.95,
        SK: [27, 20.8, 19.6],
        BODY: {
          pelvis: [14, 19],
          mid: [14.8, 19.4],
          chest: [17, 18.8],
          neck: [13.6, 15.4],
        },
        TIP: 0,
        LOW: 3,
        SWIRL: 2,
        MASK: true,
        EAR: {
          x: 20,
          y: 14.6,
          z: -1,
          len: 14,
          flare: 0.45,
          thick: [2.4, 3, 3.2, 3, 2.4],
          wide: [6, 7, 6.6, 5.4, 3.2],
        },
        UPPER: [
          ellipsoid(0, -5.8, 9, 13.6, 9, 8.5),
          ellipsoid(0, -6.8, 11.8, 15.4, 9.4, 8.6),
          ellipsoid(0, -7, 19.6, 11.4, 8, 6.2),
        ],
        NOSE: ellipsoid(0, -1.6, 24.8, 4.4, 3, 2.4),
        CORNER: ellipsoid(0, -9.6, 13, 6, 1.6, 2.6),
        LIP: ellipsoid(0, -9.8, 18.8, 8.4, 2.6, 5),
        JAW: {
          hy: -9,
          hz: 6,
          y: -2,
          z: 12.4,
          r: 8.8,
          lip: 6.8,
        },
        dim: {
          tailLen: 45,
          tailR0: 5.5,
          tailR1: 5,
          eyeAz: 0.55,
          eyeEl: 0.17,
          eyeR: 5.8,
          spinEl: 1.12,
          spinR: 7,
        },
      }),
      {
        scale: 0.95,
        badge: [25, 55.5, 0.66],
        word: "ARF",
        coats: {
          pug: Object.assign({}, palette, {
            label: "Pug",
            fur: "#D8C2A0",
            rim: "#46362F",
            tan: "#46362F",
            ear: "#46362F",
            mouth: "#B4384A",
            nose: "#120C0B",
            spin: [
              [255, 255, 255],
              [128, 102, 68],
            ],
          }),
        },
      },
    ),
  );

  // 腊肠犬单独注册。LOW 降低躯干，LONG 拉长身体，MARKS 定义面部斑纹。
  Rig.addAnimal(
    "dachshund",
    Object.assign(
      createCanine("dachshund", {
        HEAD: 0.8,
        SK: [22.2, 19.4, 21.6],
        BODY: {
          pelvis: [12, 16.4],
          mid: [11.6, 16.4],
          chest: [13.4, 15.6],
          neck: [10, 12],
        },
        TIP: 0,
        LOW: 10,
        LONG: 8,
        MARKS: [[0.34, 0.64, 0.18]],
        SOCKS: 0.2,
        EAR: {
          x: 17,
          y: 11.4,
          z: -4,
          len: 31,
          flare: 0.12,
          thick: [2.6, 3.4, 4, 3.8, 3],
          wide: [6, 7.6, 9, 9, 6],
        },
        UPPER: [
          ellipsoid(0, -5.8, 11, 11, 8, 9),
          ellipsoid(0, -6.8, 25, 8.4, 6.6, 9),
          ellipsoid(0, -7.4, 38, 6.6, 5.2, 6),
        ],
        NOSE: ellipsoid(0, -4.4, 42.4, 3.9, 3.1, 2.8),
        CORNER: ellipsoid(0, -8.6, 21, 4.4, 1.6, 2.6),
        LIP: ellipsoid(0, -9, 36, 5.4, 2.4, 5),
        JAW: {
          hy: -8,
          hz: 12,
          y: -2,
          z: 22,
          r: 5.8,
          lip: 4.3,
        },
        dim: {
          tailLen: 40,
          tailR0: 4.2,
          tailR1: 1.9,
          eyeAz: 0.44,
          eyeEl: 0.26,
          eyeR: 4.9,
          spinEl: 1.14,
          spinR: 6.6,
        },
      }),
      {
        scale: 1,
        badge: [25, 55.5, 0.66],
        word: "WOOF",
        coats: {
          dachshund: Object.assign({}, palette, {
            label: "Dachshund",
            lid: "#F0CB98",
            fur: "#2D221E",
            rim: "#584336",
            ear: "#584336",
            tan: "#CB8742",
            spin: [
              [255, 255, 255],
              [90, 76, 70],
            ],
          }),
        },
      },
    ),
  );
  if (!Clips) return;

  // 动作参数约定：phase 为归一化进度，cycleSin / cycleCos 每增加 1 完成一周期。
  // phaseWindow(进度, 起点, 终点, 缓入缓出宽度) 产生动作权重。角度以弧度存储，度数乘 radiansPerDegree。
  const {
    sin: cycleSin,
    cos: cycleCos,
    clamp,
    mix,
    ss: smoothStep,
    frac: fraction,
    bump,
    win: phaseWindow,
    clone,
    over: withOverrides,
    seq: keyframes,
    DEG: radiansPerDegree,
    TAU: fullTurn,
  } = Clips.tools;
  const baseClips = Clips.clips;

  // 临时选择通用模型，取站姿和坐姿作关键帧，随后恢复之前的物种，避免采样到犬类自己的覆盖动作。
  const basePoses = (() => {
    const previousAnimal = Clips.animal;
    Clips.animal = "cat";
    const poses = [baseClips.idle.pose(0), baseClips.sit.pose(0)];
    Clips.animal = previousAnimal;
    return poses;
  })();
  const idleBase = basePoses[0];
  const sitBase = basePoses[1];

  // 依次传入姿态、相位、摆动次数和弧度幅度。尾尖相位稍晚于尾根。
  const wagTail = (pose, phase, cycles, amplitude) => {
    pose.tail.side += amplitude * cycleSin(cycles * phase);
    pose.tail.curlSide += amplitude * 1.1 * (cycleSin(cycles * phase - 0.16) + cycleSin(0.16));
  };

  // 喘气只增大张嘴量，保留基础动作中更大的开口。strength 控制强度，cycles 控制一个动作内的次数。
  const pant = (pose, strength, phase, cycles) => {
    pose.mouth.open = max(pose.mouth.open, strength * (0.5 + 0.1 * cycleSin(cycles * phase)));
  };

  // 左右张角独立叠加，俯仰同步变化。需要单耳动作时把另一侧增量设为零。
  const moveEars = (pose, leftSplay, rightSplay, pitch = 0) => {
    pose.earL.splay += leftSplay;
    pose.earR.splay += rightSplay;
    pose.earL.pitch += pitch;
    pose.earR.pitch += pitch;
  };

  // 四爪的起步相位。对角两腿接近同步。
  const legOffsets = {
    legFL: 0,
    legBR: 0.04,
    legFR: 0.5,
    legBL: 0.54,
  };

  // 入睡转圈专用。每转过 stepAngle 完成一步。前 stanceFraction 的时间脚掌着地，其余时间抬脚并收爪。
  function stepInCircle(pose, angle, stepAngle, stanceFraction, liftHeight, weight) {
    for (const legName in legOffsets) {
      const phase = fraction(angle / stepAngle - legOffsets[legName]);
      const leg = pose[legName];
      let rotation;
      let lift = 0;
      let curl = 0;
      if (phase < stanceFraction) rotation = stepAngle * (stanceFraction / 2 - phase);
      else {
        const swingProgress = (phase - stanceFraction) / (1 - stanceFraction);
        rotation = stepAngle * stanceFraction * (smoothStep(0, 1, swingProgress) - 0.5);
        lift = sin(PI * swingProgress);
        curl = lift * lift;
      }
      rotation *= weight;
      const originalX = leg.x;
      const originalZ = leg.z;
      leg.x = originalX * cos(rotation) + originalZ * sin(rotation);
      leg.z = originalZ * cos(rotation) - originalX * sin(rotation);
      leg.y += liftHeight * weight * lift;
      leg.curl = max(leg.curl, 0.9 * weight * curl);
    }
  }

  // 在指定时间窗内甩身。头先动，胸、骨盆和尾巴依次滞后，振幅在开始和结束时归零。
  function shakeBody(pose, phase, start, end, cycles) {
    if (phase <= start || phase >= end) return;
    const progress = (phase - start) / (end - start);
    const envelope = Math.pow(sin(PI * progress), 1.2);
    const shake = cycleSin(cycles * progress);
    const earSwing = cycleSin(cycles * progress - 0.17);
    pose.head.roll += 17 * radiansPerDegree * envelope * shake;
    pose.head.yaw += 14 * radiansPerDegree * envelope * shake;
    pose.chest.roll += 6 * radiansPerDegree * envelope * cycleSin(cycles * progress - 0.1);
    pose.pelvis.roll += 5 * radiansPerDegree * envelope * cycleSin(cycles * progress - 0.22);
    moveEars(pose, envelope * (0.55 - 0.5 * earSwing), envelope * (0.55 + 0.5 * earSwing));
    pose.tail.side -= 0.3 * envelope * cycleSin(cycles * progress - 0.3);
    pose.eyes.open *= 1 - 0.95 * smoothStep(0, 0.2, progress) * (1 - smoothStep(0.8, 1, progress));
  }

  // 睡姿模板。这里的高度和足端位置决定趴卧轮廓，呼吸与抽动由 sleepPose 逐帧叠加。
  const sleepingBase = withOverrides(idleBase, {
    pelvis: {
      x: 0,
      y: 11.5,
      z: -15,
      roll: 0,
    },
    chest: {
      x: 0,
      y: 12,
      z: 6,
      roll: 0,
    },
    head: {
      x: 3,
      y: 21.8,
      z: 21,
      yaw: 20 * radiansPerDegree,
      pitch: 9 * radiansPerDegree,
      roll: 7 * radiansPerDegree,
    },
    earL: {
      pitch: 0,
      splay: 0,
    },
    earR: {
      pitch: 0,
      splay: 0,
    },
    legFL: {
      x: 13,
      y: 0,
      z: 45,
      curl: 0,
    },
    legFR: {
      x: -9,
      y: 0,
      z: 43,
      curl: 0,
    },
    legBL: {
      x: 21,
      y: 0,
      z: -9,
      curl: 0,
    },
    legBR: {
      x: -20,
      y: 0,
      z: -10,
      curl: 0,
    },
    tail: {
      lift: -8 * radiansPerDegree,
      side: 66 * radiansPerDegree,
      curlUp: 0,
      curlSide: 62 * radiansPerDegree,
    },
    eyes: {
      open: 0,
    },
    shadow: {
      scale: 1.05,
    },
  });

  // 胸部先起伏，头部滞后 0.08 周期。两次短促的 bump 驱动左耳和尾尖抽动。
  function sleepPose(phase) {
    const pose = clone(sleepingBase);
    const breath = 0.5 - 0.5 * cycleCos(phase);
    pose.root.squash = 1 + 0.035 * breath;
    pose.chest.y += 1.4 * breath;
    pose.pelvis.y += breath;
    pose.head.y += 0.6 * (0.5 - 0.5 * cycleCos(phase - 0.08));
    const twitch = bump(phase, 0.7, 0.03) + 0.7 * bump(phase, 0.77, 0.03);
    pose.earL.splay += 0.25 * twitch;
    pose.tail.curlSide += 16 * radiansPerDegree * twitch;
    pose.fx.zzz = 1;
    pose.fx.phase = phase;
    return pose;
  }
  const sleepingRest = sleepPose(0);

  // 入睡关键帧按进度排列。先坐下、压低身体，再趴下放低头部。首尾姿态需和待机及睡眠衔接。
  const lieDownTransition = (() => {
    const seated = withOverrides(sitBase, {
      head: {
        pitch: 3 * radiansPerDegree,
      },
    });
    const crouched = withOverrides(idleBase, {
      pelvis: {
        y: 21,
        z: -14,
      },
      chest: {
        y: 21,
        z: 11,
      },
      head: {
        y: 38,
        z: 21,
        yaw: 16 * radiansPerDegree,
        pitch: 17 * radiansPerDegree,
      },
      tail: {
        lift: 34 * radiansPerDegree,
        curlUp: 40 * radiansPerDegree,
      },
    });
    const headRaised = withOverrides(sleepingRest, {
      pelvis: {
        y: 13,
      },
      chest: {
        y: 13.5,
        z: 6,
      },
      head: {
        x: 1,
        y: 33,
        z: 23,
        yaw: 12 * radiansPerDegree,
        pitch: 4 * radiansPerDegree,
        roll: 2 * radiansPerDegree,
      },
      eyes: {
        open: 0.6,
      },
      fx: {
        zzz: 0,
      },
    });
    const settled = withOverrides(sleepingRest, {
      root: {
        squash: 0.95,
      },
      head: {
        y: 20.5,
      },
      fx: {
        zzz: 0,
      },
    });
    return keyframes(
      [
        [0, idleBase],
        [0.15, seated],
        [0.19, seated],
        [0.29, crouched],
        [0.6, crouched],
        [0.75, headRaised],
        [
          0.81,
          withOverrides(headRaised, {
            head: {
              y: 32,
            },
          }),
        ],
        [0.92, settled],
        [1, sleepingRest],
      ],
      {
        tail: 0.03,
        earL: 0.02,
        earR: 0.02,
        head: 0.015,
      },
    );
  })();

  // 进度 0.22 到 0.68 之间转一圈。转角同时驱动踏步和身体起伏，修改步数时保持两者同步。
  function lieDownPose(phase) {
    const pose = lieDownTransition(phase);
    const turnProgress = smoothStep(0.22, 0.68, phase) * 0.45 + clamp((phase - 0.22) / 0.46) * 0.55;
    const angle = fullTurn * turnProgress;
    const weight = phaseWindow(phase, 0.21, 0.69, 0.08);
    pose.root.yaw = angle;
    stepInCircle(pose, angle, fullTurn / 4, 0.56, 8, weight);
    const stepPhase = (angle / fullTurn) * 4;
    pose.chest.y += 1.2 * weight * cycleCos(2 * stepPhase);
    pose.pelvis.y += 1.1 * weight * cycleCos(2 * stepPhase - 0.2);
    pose.head.y += 1.5 * weight * cycleCos(2 * stepPhase - 0.15);
    pose.pelvis.roll += 4 * radiansPerDegree * weight * cycleSin(stepPhase);
    moveEars(
      pose,
      0.12 * weight * (1 + cycleCos(2 * stepPhase - 0.3)),
      0.12 * weight * (1 + cycleCos(2 * stepPhase - 0.3)),
    );
    moveEars(pose, 0.35 * bump(phase, 0.91, 0.06), 0.35 * bump(phase, 0.91, 0.06));
    pose.tail.side += 0.3 * phaseWindow(phase, 0.02, 0.26, 0.06) * cycleSin(phase * 14);
    pose.fx.zzz = smoothStep(0.93, 1, phase);
    pose.fx.phase = 0;
    return pose;
  }

  // 醒来时依次抬头、起身、伸前爪、打哈欠、站稳。每个关键帧的第一项是进度。
  const wakeTransition = (() => {
    const alert = withOverrides(sleepingRest, {
      head: {
        y: 30,
        z: 25,
        yaw: 10 * radiansPerDegree,
        pitch: 2 * radiansPerDegree,
        roll: 8 * radiansPerDegree,
      },
      eyes: {
        open: 0.6,
      },
      fx: {
        zzz: 0,
      },
    });
    const crouched = withOverrides(idleBase, {
      pelvis: {
        y: 22,
        z: -15,
      },
      chest: {
        y: 17,
        z: 7,
      },
      head: {
        y: 37,
        z: 20,
        pitch: 4 * radiansPerDegree,
      },
      legFL: {
        z: 24,
      },
      legFR: {
        z: 24,
      },
      eyes: {
        open: 0.7,
      },
    });
    const stretch = withOverrides(idleBase, {
      pelvis: {
        y: 32,
        z: -18,
      },
      chest: {
        y: 13,
        z: 7,
      },
      head: {
        y: 30,
        z: 20,
        pitch: -8 * radiansPerDegree,
      },
      legFL: {
        x: 11,
        z: 38,
      },
      legFR: {
        x: -11,
        z: 38,
      },
      legBL: {
        x: 11,
        z: -18,
      },
      legBR: {
        x: -11,
        z: -18,
      },
      tail: {
        lift: 70 * radiansPerDegree,
      },
      eyes: {
        open: 0,
      },
    });
    const deepStretch = withOverrides(stretch, {
      pelvis: {
        y: 33.5,
        z: -19,
      },
      chest: {
        y: 11.5,
      },
      head: {
        y: 28.5,
        pitch: -15 * radiansPerDegree,
      },
      legFL: {
        z: 40,
      },
      legFR: {
        z: 40,
      },
      mouth: {
        open: 0.75,
      },
    });
    const standing = withOverrides(idleBase, {
      chest: {
        y: 30.5,
        z: 15,
      },
      head: {
        y: 54,
        z: 24,
      },
      eyes: {
        open: 0.8,
      },
    });
    return keyframes(
      [
        [0, sleepingRest],
        [0.13, alert],
        [
          0.2,
          withOverrides(alert, {
            head: {
              y: 31,
              roll: -4 * radiansPerDegree,
            },
          }),
        ],
        [0.34, crouched],
        [0.46, stretch],
        [0.59, deepStretch],
        [0.72, standing],
        [0.92, idleBase],
        [1, idleBase],
      ],
      {
        tail: 0.03,
        earL: 0.02,
        earR: 0.02,
      },
    );
  })();

  // 左右前爪的抬起时间略微错开。最后在 0.71 到 0.90 之间甩身四次。
  function wakePose(phase) {
    const pose = wakeTransition(phase);
    pose.fx.zzz = 1 - smoothStep(0, 0.09, phase);
    pose.fx.phase = 0;
    pose.legFL.y +=
      4 * bump(phase, 0.27, 0.05) + 3 * bump(phase, 0.4, 0.05) + 5 * bump(phase, 0.66, 0.05);
    pose.legFR.y +=
      4 * bump(phase, 0.31, 0.05) + 3 * bump(phase, 0.43, 0.05) + 5 * bump(phase, 0.7, 0.05);
    pose.eyes.open *= 1 - bump(phase, 0.17, 0.03);
    shakeBody(pose, phase, 0.71, 0.9, 4);
    pose.tail.side +=
      0.45 * phaseWindow(phase, 0.46, 0.7, 0.06) * cycleSin(phase * 20) +
      0.4 * phaseWindow(phase, 0.88, 1, 0.05) * cycleSin(phase * 20);
    return pose;
  }

  // 在通用伸展姿态上加入摇尾和喘气。伸展距离越大，额外抬头量越小。
  function stretchPose(phase, reach, sampleBase) {
    const pose = sampleBase(phase, reach);
    const reachWeight = clamp(reach / 34);
    pose.head.y += 3.5 - 2 * reachWeight;
    pose.head.pitch -= 9 * radiansPerDegree;
    pose.head.roll += 5 * radiansPerDegree * cycleSin(phase);
    pose.pelvis.y += 1.2 * (0.5 - 0.5 * cycleCos(4 * phase));
    pose.earL.pitch = pose.earR.pitch = 0.04;
    pose.earL.splay = pose.earR.splay = 0.08 + 0.06 * cycleCos(4 * phase - 0.2);
    pose.tail.side = 0;
    pose.tail.curlSide = 0;
    wagTail(pose, phase, 8, 34 * radiansPerDegree);
    pose.pelvis.x += 1.5 * cycleSin(8 * phase - 0.1);
    pant(pose, 1, phase, 8);
    return pose;
  }

  // 复用通用叫声接口。elapsed 以秒计，每 0.36 秒一次张嘴和前探，fx.meow 仍是共享特效字段。
  function adaptBark(pose, intensity, loudness, elapsed, sampleBase) {
    const cycle = elapsed / 0.36;
    const pulse = Math.pow(0.5 - 0.5 * cycleCos(cycle - 0.02), 0.7);
    const weight = clamp(intensity);
    const previousMouth = pose.mouth.open;
    const previousHappy = pose.eyes.happy;
    pose.mouth.open = 0;
    sampleBase(pose, intensity * (0.3 + 0.7 * pulse), loudness, elapsed);
    pose.mouth.open = mix(
      previousMouth,
      weight * (0.3 + 0.75 * pulse) * (0.7 + 0.3 * loudness),
      smoothStep(0, 0.3, weight),
    );
    pose.fx.meow = max(pose.fx.meow, weight);
    pose.eyes.happy = max(previousHappy, smoothStep(0.3, 0.7, weight));
    const strength = weight * (0.55 + 0.45 * loudness);
    pose.head.pitch -= 5 * radiansPerDegree * strength * pulse;
    pose.head.z += 2.5 * strength * pulse;
    pose.chest.y += 1.5 * strength * pulse;
    pose.pelvis.y -= strength * pulse;
    pose.earL.pitch = pose.earR.pitch = mix((pose.earL.pitch + pose.earR.pitch) / 2, 0.15, weight);
    pose.earL.splay = pose.earR.splay = mix(
      (pose.earL.splay + pose.earR.splay) / 2,
      0.1 + 0.6 * Math.pow(0.5 - 0.5 * cycleCos(cycle - 0.2), 0.7),
      weight,
    );
    return pose;
  }
  const baseScream = Clips.scream;
  const baseStretch = Clips.stretchAt;
  const isCanine = () => (Rig.ANIMALS[Clips.animal] || {}).kind === "dog";
  Clips.scream = (pose, intensity, loudness, elapsed) =>
    isCanine()
      ? adaptBark(pose, intensity, loudness, elapsed, baseScream)
      : baseScream(pose, intensity, loudness, elapsed);
  Clips.stretchAt = (phase, reach) =>
    isCanine()
      ? applyBreedStyle(stretchPose(phase, reach, baseStretch), "stretch", phase)
      : baseStretch(phase, reach);

  // 摆腿时让爪子沿腹侧绕行。保留着地点和步幅，短腿柯基的抬爪高度更低。
  function clearBelly(pose) {
    const shortLegs = Rig.coat === "corgi";
    // 同侧前后爪在收腿时会迎面接近。按离地高度分配让位距离，着地爪不滑动。
    for (const side of ["L", "R"]) {
      const front = pose["legF" + side], rear = pose["legB" + side];
      const lift = front.y + rear.y;
      const gap = front.z - rear.z;
      if (lift <= 0 || gap >= 19) continue;
      const shift = (gap < 11 ? 15 - gap : (19 - gap) ** 2 / 16) / lift;
      front.z += shift * front.y;
      rear.z -= shift * rear.y;
    }
    for (const name of legNames) {
      const paw = pose[name];
      const lift = paw.y;
      paw.x += Math.sign(paw.x) * lift * 0.24;
      paw.y *= shortLegs ? 0.36 : 0.62;
    }
  }

  // 第三个参数为通用动作采样函数。先取基础姿态，再叠加摇尾、歪头和耳朵起伏。
  Clips.own.dog = {
    // 待机每轮摆尾 9 次，尾根幅度 24 度。只想减小幅度时改 24，保持骨盆摆动频率同步。
    idle(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      wagTail(pose, phase, 9, 24 * radiansPerDegree);
      pose.head.roll += 12 * radiansPerDegree * phaseWindow(phase, 0.4, 0.8, 0.09);
      pose.head.y -= phaseWindow(phase, 0.4, 0.8, 0.09);
      pose.pelvis.x += 0.8 * cycleSin(9 * phase);
      return pose;
    },

    // 行走每周期摆尾两次。bounce 调整耳朵起伏，四肢落点由 clips.js 的 walkPose 决定。
    walk(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      clearBelly(pose);
      wagTail(pose, phase, 2, 26 * radiansPerDegree);
      const bounce = 0.5 + 0.5 * cycleCos(2 * phase - 0.55);
      pose.earL.pitch = pose.earR.pitch = 0.05;
      moveEars(pose, 0.05 + 0.2 * bounce, 0.05 + 0.2 * bounce);
      pose.pelvis.roll += 2 * radiansPerDegree * cycleSin(2 * phase);
      return pose;
    },

    // 跑步时耳朵向后摆、尾巴抬高并卷起。调整 pitch 和 splay 的系数可改变耳朵摆幅。
    run(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      clearBelly(pose);
      const bounce = 0.5 + 0.5 * cycleCos(phase - 0.72);
      pose.earL.pitch = pose.earR.pitch = 0.75 - 0.35 * bounce;
      pose.earL.splay = pose.earR.splay = 0.15 + 0.75 * bounce;
      pose.tail.lift += 12 * radiansPerDegree;
      pose.tail.curlUp += 10 * radiansPerDegree;
      pant(pose, 1, phase, 1);
      return pose;
    },

    // 坐下后先把尾巴置于身体一侧，再小幅摆动。胸口和张嘴使用同一喘气频率。
    sit(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      const pantWeight = phaseWindow(phase, 0.05, 0.93, 0.05);
      pose.earR.splay = pose.earR.pitch = 0;
      pose.tail.curlSide = -100 * radiansPerDegree;
      pose.tail.side = 128 * radiansPerDegree;
      pose.tail.curlUp = 0;
      wagTail(pose, phase, 10, 17 * radiansPerDegree);
      pose.chest.y += 0.5 * pantWeight * (0.5 - 0.5 * cycleCos(16 * phase));
      pant(pose, pantWeight, phase, 16);
      pose.head.pitch -= 4 * radiansPerDegree * pantWeight;
      return pose;
    },

    // 等待时先小幅偏头，随后向另一侧大幅歪头。两个时间窗分别控制左右停留时间。
    loading(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      const firstTilt = phaseWindow(phase, 0.1, 0.48, 0.08);
      const secondTilt = phaseWindow(phase, 0.56, 0.94, 0.08);
      pose.head.roll += 3 * radiansPerDegree * firstTilt - 17 * radiansPerDegree * secondTilt;
      pose.head.pitch += 7 * radiansPerDegree;
      pose.head.x += 1.5 * firstTilt - 2 * secondTilt;
      pose.head.yaw -= 8 * radiansPerDegree * secondTilt;
      pose.earL.splay = pose.earR.splay = 0;
      moveEars(
        pose,
        0.14 * (bump(phase, 0.19, 0.07) + bump(phase, 0.65, 0.07)),
        0.14 * (bump(phase, 0.19, 0.07) + bump(phase, 0.65, 0.07)),
      );
      pose.tail.curlSide = -100 * radiansPerDegree;
      pose.tail.side = 128 * radiansPerDegree;
      wagTail(pose, phase, 5, 13 * radiansPerDegree);
      return pose;
    },
    lieDown: lieDownPose,
    sleep: sleepPose,
    wake: wakePose,

    // 沿用 purr360 动作名，犬类关闭呼噜特效，改由尾巴带动骨盆与胸部反向摆动。
    purr360(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      const weight = phaseWindow(phase, 0.05, 0.97, 0.09);
      const bounce = 0.5 + 0.5 * cycleCos(12 * phase - 0.2);
      pose.fx.purr = 0;
      pose.tail.wave = 0;
      pose.tail.curlSide = 0;
      pose.tail.lift = mix(pose.tail.lift, 62 * radiansPerDegree, weight);
      pose.tail.curlUp = mix(pose.tail.curlUp, 45 * radiansPerDegree, weight);
      pose.tail.side = 0;
      const swing = weight * cycleSin(12 * phase);
      pose.tail.side += 42 * radiansPerDegree * swing;
      pose.tail.curlSide +=
        50 * radiansPerDegree * weight * cycleSin(12 * phase - 0.15) +
        idleBase.tail.curlSide * (1 - weight);
      pose.pelvis.x += 2.6 * swing;
      pose.pelvis.roll -= 6 * radiansPerDegree * swing;
      pose.chest.x -= 1.2 * swing;
      moveEars(pose, 0.1 * weight + 0.4 * weight * bounce, 0.1 * weight + 0.4 * weight * bounce);
      pant(pose, phaseWindow(phase, 0.1, 0.92, 0.07), phase, 9);
      return pose;
    },

    // 旋转时张耳，落地后短暂喘气。旋转轨迹仍由通用动作提供。
    spinFall(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      const weight = phaseWindow(phase, 0.07, 0.46, 0.06);
      moveEars(pose, 0.75 * weight, 0.75 * weight);
      pose.earL.pitch *= 1 - weight;
      pose.earR.pitch *= 1 - weight;
      pant(pose, phaseWindow(phase, 0.6, 0.87, 0.04), phase, 14);
      return pose;
    },
    stretch: (phase) => Clips.stretchAt(phase, 0),
    meow: (phase) => Clips.scream(clone(idleBase), Clips.meowAt(phase), 1, phase * 1.1),

    // 翻滚时收耳，抬高身体的同时缩小阴影。两项共用 lift 以保持离地感。
    roll(phase, context, sampleBase) {
      const pose = sampleBase(phase);
      const lift = Math.pow(0.5 + 0.5 * cos(fullTurn * phase - 130 * radiansPerDegree), 1.5);
      pose.root.y = 2 * lift;
      pose.shadow.scale = 1 - 0.06 * lift;
      pose.earL.pitch = pose.earR.pitch = 2;
      pose.earL.splay = pose.earR.splay = -0.1;
      return pose;
    },
  };
  const breedSettings = {
    dog: {},
  };

  // 仅带 curl 配置的犬种使用。数组依次为摆动次数、弧度幅度、可选的起止进度。
  const wagSettings = {
    idle: [9, 0.34],
    walk: [2, 0.3],
    run: [2, 0.2],
    sit: [10, 0.36],
    loading: [5, 0.26],
    stretch: [8, 0.5],
    purr360: [12, 0.6, 0.05, 0.97],
    wake: [20, 0.4, 0.46, 1],
    lieDown: [14, 0.3, 0.02, 0.26],
  };

  // 先处理卷尾，再让品种特有的 trait 微调姿态。普通 dog 的摇尾幅度直接在各动作中调整。
  function applyBreedStyle(pose, action, phase) {
    const settings = breedSettings[Clips.animal];
    if (!settings) return pose;
    if (!settings.curl) return (settings.trait && settings.trait(pose, action, phase)) || pose;
    const wag = wagSettings[action];
    const amplitude = wag
      ? wag[1] * (wag[2] == null ? 1 : phaseWindow(phase, wag[2], wag[3], 0.06))
      : 0;
    const swing = wag ? cycleSin(wag[0] * phase) * amplitude : 0;
    const delayedSwing = wag
      ? (cycleSin(wag[0] * phase - 0.12) - (wag[2] == null ? cycleSin(-0.12) : 0)) * amplitude
      : 0;
    Object.assign(pose.tail, {
      lift: settings.curl.lift,
      curlUp: settings.curl.up,
      side: settings.curl.side + swing,
      curlSide: settings.curl.out + 0.5 * delayedSwing,
      wave: 0,
      phase: 0,
      ground: 0,
    });
    return (settings.trait && settings.trait(pose, action, phase)) || pose;
  }

  // 为扩展犬种建立动作表。优先复用 dog 的动作，其次调用通用采样器，最后应用犬种差异。
  function registerMoves(breed, settings) {
    breedSettings[breed] = settings;
    const dogMoves = Clips.own.dog;
    const moves = (Clips.own[breed] = {});
    for (const action of Clips.names)
      moves[action] =
        action === "stretch"
          ? dogMoves.stretch
          : action === "meow"
            ? (phase) =>
                Clips.scream(
                  moves.idle(0, 0, () => clone(idleBase)),
                  Clips.meowAt(phase),
                  1,
                  phase * 1.1,
                )
            : (phase, context, sampleBase) =>
                applyBreedStyle(
                  dogMoves[action]
                    ? dogMoves[action](phase, context, sampleBase)
                    : sampleBase(phase, context),
                  action,
                  phase,
                );
  }
  registerMoves("pug", {
    curl: {
      lift: 0.05,
      up: 5.5,
      side: 0,
      out: 0.12,
    },
    trait(pose, action, phase) {
      if (action === "sit" || action === "loading") {
        pose.tail.lift = 0;
        pose.tail.curlUp = 4.4;
      }
      if (action === "roll") {
        pose.tail.lift = 1.4;
        pose.tail.curlUp = 6;
      }
      if (action === "sit") {
        pose.head.roll +=
          17 * radiansPerDegree * phaseWindow(phase, 0.2, 0.44, 0.05) -
          15 * radiansPerDegree * phaseWindow(phase, 0.58, 0.8, 0.05);
      }
      if (action === "walk" || action === "run") {
        const sway = cycleSin(phase - 0.1) * (action === "walk" ? 1 : 0.5);
        pose.pelvis.roll += 6 * radiansPerDegree * sway;
        pose.pelvis.x += 1.6 * sway;
        pose.chest.roll += 4 * radiansPerDegree * sway;
      }
    },
  });
  registerMoves("dachshund", {
    trait(pose, action, phase) {
      if (action === "idle") {
        const sniff = phaseWindow(phase, 0.28, 0.92, 0.25);
        pose.head.roll -= 12 * radiansPerDegree * sniff;
        pose.head.y -= 7 * sniff;
        pose.head.z += 2 * sniff;
        pose.head.pitch += radiansPerDegree * sniff * (17 + 4 * cycleSin(9 * phase));
        pose.head.yaw += 14 * radiansPerDegree * sniff * cycleSin(4 * phase);
      }
      if (action === "roll") {
        for (const joint of ["pelvis", "chest", "head"]) {
          pose[joint].y += 10;
          pose[joint].z += joint === "pelvis" ? 8 : -8;
        }
        pose.head.z -= 4;
        pose.head.pitch += 0.25;
      }
    },
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
