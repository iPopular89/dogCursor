// DogCursor Q 版小狗，移植自 four_dogs.html。桌面和 directions.html 共用 drawFourDogs。
// 快速定位
//   改外观先看 BREEDS。四种狗按英文名索引，声明顺序与菜单顺序无关。
//   改动作节奏去 canine.js 的 Clips.own.dog 或 clips.js 的步态参数。
//   改跟随、眨眼和歪头去上级 rig.js。这里按输入姿态解算关节和表面，不自行推进动作时间。
//   排查穿模按 solveDogSkeleton → buildBodyEllipsoids → paintDogMarkings 的顺序检查。
// 模型中正 x 朝狗的左侧，正 y 朝上，正 z 朝前。头部局部坐标原点是头骨中心。
// 角度用弧度，长度用模型单位。屏幕 y 向下，投影后 depth 越大越靠近观察者。
(() => {
  "use strict";

  /* ============================================================================
   * 1. 基础 3D 向量与 22° 俯视正交投影（沿用 CatRig 相机系统）
   * ============================================================================ */
  const { sin, cos, sqrt, abs, min, max, hypot, atan2, asin, PI } = Math;
  const fullTurn = PI * 2;
  const radiansPerDegree = PI / 180;
  const cameraElevation = 22 * radiansPerDegree;
  const sinElevation = sin(cameraElevation);
  const cosElevation = cos(cameraElevation);
  const clamp = (value, lower, upper) => (value < lower ? lower : value > upper ? upper : value);
  const mix = (a, b, t) => a + (b - a) * t;
  const smoothStep = (x, start, end) => {
    const t = clamp((x - start) / (end - start), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const vector3 = (x, y, z) => ({
    x,
    y,
    z,
  });
  const addScaled = (first, second, scale = 1) =>
    vector3(first.x + second.x * scale, first.y + second.y * scale, first.z + second.z * scale);
  const subtract = (first, second) =>
    vector3(first.x - second.x, first.y - second.y, first.z - second.z);
  const dot = (first, second) => first.x * second.x + first.y * second.y + first.z * second.z;
  const vectorLength = (first) => hypot(first.x, first.y, first.z);
  const normalize = (first, fallback = vector3(0, 0, 1)) => {
    const magnitude = vectorLength(first);
    return magnitude > 1e-6
      ? vector3(first.x / magnitude, first.y / magnitude, first.z / magnitude)
      : fallback;
  };
  const interpolateVector = (first, second, t) =>
    vector3(mix(first.x, second.x, t), mix(first.y, second.y, t), mix(first.z, second.z, t));
  const cross = (first, second) =>
    vector3(
      first.y * second.z - first.z * second.y,
      first.z * second.x - first.x * second.z,
      first.x * second.y - first.y * second.x,
    );
  const quadraticBezier = (startPoint, controlPoint, endPoint, t) => {
    const u = 1 - t,
      u2 = u * u,
      uv = 2 * u * t,
      bitangentAxis = t * t;
    return vector3(
      startPoint.x * u2 + controlPoint.x * uv + endPoint.x * bitangentAxis,
      startPoint.y * u2 + controlPoint.y * uv + endPoint.y * bitangentAxis,
      startPoint.z * u2 + controlPoint.z * uv + endPoint.z * bitangentAxis,
    );
  };
  const rotateAroundAxis = (vector, axis, angle) => {
    const cosAngle = cos(angle),
      sinAngle = sin(angle),
      axisProjection = dot(vector, axis) * (1 - cosAngle),
      perpendicular = cross(axis, vector);
    return vector3(
      vector.x * cosAngle + perpendicular.x * sinAngle + axis.x * axisProjection,
      vector.y * cosAngle + perpendicular.y * sinAngle + axis.y * axisProjection,
      vector.z * cosAngle + perpendicular.z * sinAngle + axis.z * axisProjection,
    );
  };
  const project = (point) => ({
    x: point.x,
    y: point.z * sinElevation - point.y * cosElevation,
    depth: point.z * cosElevation + point.y * sinElevation,
  });

  /* ============================================================================
   * 2. 四大犬种建模配置：柯基 / 哈士奇 / 金毛 / 边牧
   * ============================================================================ */
  const COLORS = {
    sticker: "#F6F6F3",
    ink: "#1A130F",
    amber: "#F3B63F",
    tongue: "#F28B92",
    mouth: "#721A26",
    nose: "#171110",
  };

  // 配置速查。以下字段只影响当前犬种，建议一次只改一组，并同时看正面和侧面。
  // headScale 同时缩放头、五官和耳朵。headPull 控制头中心从胸部移向头部目标的比例。
  // skull 和 radii 都按左右、上下、前后排列半轴。muzzle 从嘴根排到嘴尖，拉长时也要前移 nose.z。
  // eyeAzimuth 增大时双眼分得更开，eyeElevation 增大时眼位上移，eyeRadius 控制眼睛大小。
  // body 的 pelvis、mid、chest 各存两档半径，按脊柱从水平到竖直插值。
  // legs 的 upper、fore 是前腿两节长度，thigh、shin 是后腿两节长度。调短腿时一起调整站高。
  // tail.length 决定总长，segmentCount 决定分段数。baseRadius 和 tipRadius 控制粗细变化。
  // pattern 控制色块开关。sockHeight 是从爪心沿小腿朝膝盖延伸的比例。
  const BREEDS = {
    // 柯基的大耳与短腿。增大 standingDrop 会降低躯干，bodyExtension 会同时向前后拉长身体。
    corgi: {
      label: "柯基",
      tag: "短腿大耳 · 白屁屁",
      word: "ARF",
      fur: "#DF923F",
      rim: "#934B10",
      earColor: "#DF923F",
      cream: "#FFF7EA",
      eye: "#FFF6E8",
      lid: "#331707",
      pupil: "#1A0C04",
      iris: null,
      innerEar: "#F5B2AC",
      earType: "upright",
      earShape: {
        tipX: 20.6,
        tipY: 45.8,
        tipZ: -1.4,
        height: 29.2,
        widthScale: 1.25,
        thicknessScale: 0.92,
        baseSplay: 0.25,
      },
      headScale: 0.87,
      headPull: 0.88,
      skull: [25.0, 20.2, 20.6],
      muzzle: [
        {
          x: 0,
          y: -6.0,
          z: 11.8,
          radii: [12.0, 8.0, 8.5],
        },
        {
          x: 0,
          y: -6.4,
          z: 20.4,
          radii: [9.4, 6.8, 7.2],
        },
        {
          x: 0,
          y: -6.6,
          z: 26.2,
          radii: [7.4, 5.5, 5.5],
        },
      ],
      nose: {
        x: 0,
        y: -3.2,
        z: 30.6,
        radii: [4.1, 3.1, 2.9],
      },
      jaw: {
        hingeY: -8.2,
        hingeZ: 10.5,
        y: -1.8,
        z: 13.0,
        halfWidth: 6.4,
      },
      body: {
        pelvis: [16.0, 19.4],
        mid: [15.4, 19.2],
        chest: [16.6, 18.6],
        neck: [12.6, 14.0],
        front: [7.0, 6.0],
        back: [
          [9.2, 11.6],
          [7.3, 9.2],
        ],
        paw: 4.8,
        foot: [4.4, 6.6, 5.0],
      },
      legs: {
        upper: 8.2,
        fore: 8.0,
        thigh: 8.8,
        shin: 8.4,
        standingDrop: 7.2,
        bodyExtension: 6.2,
      },
      tail: {
        segmentCount: 6,
        length: 9.5,
        baseRadius: 5.8,
        tipRadius: 4.9,
        lift: 24 * radiansPerDegree,
        curlUp: 24 * radiansPerDegree,
        tipCream: true,
      },
      eyeAzimuth: 0.46,
      eyeElevation: 0.21,
      eyeRadius: 5.2,
      pattern: {
        chestBib: true,
        neckCollar: false,
        socks: true,
        sockHeight: 0.42,
        cheekMask: true,
        huskyMask: false,
        brows: false,
        blaze: true,
        whiteRump: true,
      },
    },

    // 哈士奇与柯基共用立耳算法。耳尖位置、宽度和外张角独立，卷尾主要由 curlUp 控制。
    husky: {
      label: "哈士奇",
      tag: "三把火 · 冰蓝眸",
      word: "AWOO",
      fur: "#4A5360",
      rim: "#222831",
      earColor: "#3D4550",
      cream: "#F7F9FC",
      eye: "#26303B",
      lid: "#222831",
      pupil: "#10161F",
      iris: "#7EE0FF",
      innerEar: "#E2D4D2",
      earType: "upright",
      earShape: {
        tipX: 14.4,
        tipY: 42.6,
        tipZ: -2.0,
        height: 25.0,
        widthScale: 0.94,
        thicknessScale: 0.98,
        baseSplay: -0.04,
      },
      headScale: 0.86,
      headPull: 0.85,
      skull: [24.4, 20.4, 21.4],
      muzzle: [
        {
          x: 0,
          y: -6.2,
          z: 12.2,
          radii: [11.8, 8.0, 8.8],
        },
        {
          x: 0,
          y: -6.6,
          z: 21.6,
          radii: [9.2, 6.9, 7.6],
        },
        {
          x: 0,
          y: -6.8,
          z: 28.4,
          radii: [7.4, 5.6, 5.8],
        },
      ],
      nose: {
        x: 0,
        y: -3.4,
        z: 32.8,
        radii: [4.1, 3.1, 2.9],
      },
      jaw: {
        hingeY: -8.2,
        hingeZ: 11.2,
        y: -1.9,
        z: 14.2,
        halfWidth: 6.5,
      },
      body: {
        pelvis: [14.4, 18.2],
        mid: [14.2, 18.4],
        chest: [16.0, 18.0],
        neck: [12.4, 14.0],
        front: [7.1, 6.1],
        back: [
          [8.6, 11.4],
          [7.0, 9.0],
        ],
        paw: 4.9,
        foot: [4.4, 6.8, 5.0],
      },
      legs: {
        upper: 11.2,
        fore: 11.0,
        thigh: 12.0,
        shin: 11.4,
        standingDrop: 0,
        bodyExtension: 0,
      },
      tail: {
        segmentCount: 12,
        length: 43,
        baseRadius: 6.0,
        tipRadius: 4.4,
        lift: 56 * radiansPerDegree,
        curlUp: 112 * radiansPerDegree,
        tipCream: true,
      },
      eyeAzimuth: 0.45,
      eyeElevation: 0.22,
      eyeRadius: 5.3,
      pattern: {
        chestBib: true,
        neckCollar: false,
        socks: true,
        sockHeight: 0.72,
        cheekMask: false,
        huskyMask: true,
        brows: true,
        blaze: true,
        whiteRump: false,
      },
    },

    // 金毛从耳根沿重力方向延伸。thick 和 wide 的五个采样值依次从耳根排到耳尖。
    golden: {
      label: "金毛",
      tag: "大垂耳 · 蓬松羽尾",
      word: "WOOF",
      fur: "#E4AE50",
      rim: "#9A651A",
      earColor: "#C78A32",
      cream: "#FFF0C9",
      eye: "#FFF4D8",
      lid: "#3E2209",
      pupil: "#201106",
      iris: null,
      innerEar: null,
      earType: "floppy",
      earShape: {
        x: 18.8,
        y: 12.4,
        z: -2.6,
        length: 27.5,
        flare: 0.2,
        thick: [2.8, 3.8, 4.4, 4.1, 3.0],
        wide: [6.8, 8.8, 9.5, 8.8, 5.8],
      },
      headScale: 0.89,
      headPull: 0.85,
      skull: [25.6, 21.2, 21.2],
      muzzle: [
        {
          x: 0,
          y: -6.6,
          z: 11.8,
          radii: [13.2, 8.6, 9.0],
        },
        {
          x: 0,
          y: -7.0,
          z: 21.2,
          radii: [10.6, 7.6, 8.0],
        },
        {
          x: 0,
          y: -7.1,
          z: 28.0,
          radii: [8.6, 6.4, 6.5],
        },
      ],
      nose: {
        x: 0,
        y: -3.2,
        z: 32.5,
        radii: [4.5, 3.4, 3.1],
      },
      jaw: {
        hingeY: -8.6,
        hingeZ: 11.4,
        y: -2.0,
        z: 14.4,
        halfWidth: 7.4,
      },
      body: {
        pelvis: [15.4, 19.2],
        mid: [15.2, 19.4],
        chest: [17.0, 18.8],
        neck: [13.4, 14.8],
        front: [7.6, 6.5],
        back: [
          [9.0, 12.0],
          [7.5, 9.6],
        ],
        paw: 5.2,
        foot: [4.6, 7.1, 5.3],
      },
      legs: {
        upper: 11.0,
        fore: 10.8,
        thigh: 11.8,
        shin: 11.2,
        standingDrop: 0,
        bodyExtension: 0,
      },
      tail: {
        segmentCount: 12,
        length: 44,
        baseRadius: 6.2,
        tipRadius: 4.2,
        lift: 42 * radiansPerDegree,
        curlUp: 54 * radiansPerDegree,
        tipCream: true,
      },
      eyeAzimuth: 0.45,
      eyeElevation: 0.23,
      eyeRadius: 5.2,
      pattern: {
        chestBib: true,
        neckCollar: false,
        socks: true,
        sockHeight: 0.28,
        cheekMask: false,
        huskyMask: false,
        brows: false,
        blaze: false,
        whiteRump: false,
        softMuzzle: true,
      },
    },

    // 边牧的 bendAt 是折点在耳长中的比例。减小它会让耳朵更早弯折，垂下的部分更长。
    collie: {
      label: "边牧",
      tag: "半立折耳 · 黑白七白",
      word: "WOOF",
      fur: "#1E2228",
      rim: "#565F6D",
      earColor: "#1E2228",
      cream: "#F8F9FB",
      eye: "#EAB949",
      lid: "#EAB949",
      pupil: "#15100A",
      iris: "#E5AE3E",
      innerEar: "#49454A",
      earType: "tipped",
      earShape: {
        x: 14.8,
        y: 16.5,
        z: -1.8,
        length: 26.5,
        bendAt: 0.52,
      },
      headScale: 0.85,
      headPull: 0.86,
      skull: [24.0, 20.0, 21.2],
      muzzle: [
        {
          x: 0,
          y: -6.2,
          z: 12.0,
          radii: [11.6, 7.8, 8.6],
        },
        {
          x: 0,
          y: -6.6,
          z: 21.2,
          radii: [9.0, 6.6, 7.4],
        },
        {
          x: 0,
          y: -6.8,
          z: 27.8,
          radii: [7.2, 5.4, 5.6],
        },
      ],
      nose: {
        x: 0,
        y: -3.4,
        z: 32.2,
        radii: [4.0, 3.0, 2.8],
      },
      jaw: {
        hingeY: -8.2,
        hingeZ: 11.0,
        y: -1.9,
        z: 13.8,
        halfWidth: 6.4,
      },
      body: {
        pelvis: [13.8, 17.6],
        mid: [13.4, 17.6],
        chest: [15.2, 17.2],
        neck: [11.8, 13.4],
        front: [6.9, 5.9],
        back: [
          [8.4, 11.2],
          [6.8, 8.8],
        ],
        paw: 4.8,
        foot: [4.3, 6.7, 4.9],
      },
      legs: {
        upper: 11.2,
        fore: 11.0,
        thigh: 12.2,
        shin: 11.4,
        standingDrop: 0,
        bodyExtension: 0,
      },
      tail: {
        segmentCount: 12,
        length: 43,
        baseRadius: 5.8,
        tipRadius: 4.0,
        lift: 36 * radiansPerDegree,
        curlUp: 62 * radiansPerDegree,
        tipCream: true,
      },
      eyeAzimuth: 0.45,
      eyeElevation: 0.22,
      eyeRadius: 5.2,
      pattern: {
        chestBib: true,
        neckCollar: true,
        socks: true,
        sockHeight: 0.56,
        cheekMask: false,
        huskyMask: false,
        brows: false,
        blaze: true,
        whiteRump: false,
      },
    },
  };
  /* ============================================================================
   * 3. 3D 骨架、两连杆 IK 与三种耳朵几何（垂耳 / 立耳 / 边牧半折耳）
   * ============================================================================ */

  // 先翻滚、再俯仰、最后转身。竖直压缩时横向补偿，避免落地瞬间整个身体一起缩小。
  // 方向只旋转，轴向量还要缩放，关节点最后才加平移和离地高度。
  function createRootTransform(root) {
    const verticalScale = clamp(root.squash ?? 1, 0.4, 2);
    const horizontalScale = 1 / sqrt(verticalScale);
    const pivotY = root.pivotY || 0;
    const cosYaw = cos(root.yaw),
      sinYaw = sin(root.yaw);
    const cosPitch = cos(root.pitch),
      sinPitch = sin(root.pitch);
    const cosRoll = cos(root.roll),
      sinRoll = sin(root.roll);
    const rotateLocal = (x, y, z) => {
      const rolledX = x * cosRoll - y * sinRoll,
        rolledY = x * sinRoll + y * cosRoll;
      const pitchedY = rolledY * cosPitch - z * sinPitch,
        pitchedZ = rolledY * sinPitch + z * cosPitch;
      return vector3(
        rolledX * cosYaw + pitchedZ * sinYaw,
        pitchedY,
        -rolledX * sinYaw + pitchedZ * cosYaw,
      );
    };
    const frame = {
      lift: 0,
      transformDirection: (vector) => rotateLocal(vector.x, vector.y, vector.z),
      transformVector: (vector) =>
        rotateLocal(
          vector.x * horizontalScale,
          vector.y * verticalScale,
          vector.z * horizontalScale,
        ),
      transformPoint: (vector) => {
        const rotated = rotateLocal(
          vector.x * horizontalScale,
          vector.y * verticalScale - pivotY,
          vector.z * horizontalScale,
        );
        return vector3(
          rotated.x + root.x,
          rotated.y + pivotY + root.y + frame.lift,
          rotated.z + root.z,
        );
      },
    };
    return frame;
  }

  // 已知肩或髋、爪子目标和两节长度，用余弦定理求膝盖位置。pole 决定膝盖朝哪边弯。
  // 目标过远时允许有限拉伸，再截断爪子位置。保留一点弯曲可减少伸直时膝盖突然反向。
  function solveTwoBoneIK(hip, target, upperLength, lowerLength, pole) {
    let toTarget = subtract(target, hip);
    let targetDistance = vectorLength(toTarget);
    const maxReach = (upperLength + lowerLength) * 0.985;
    let paw = target;
    if (targetDistance > maxReach) {
      const stretch = min(targetDistance / maxReach, 1.65);
      upperLength *= stretch;
      lowerLength *= stretch;
      if (targetDistance > maxReach * 1.65) {
        paw = addScaled(hip, toTarget, (maxReach * 1.65) / targetDistance);
        toTarget = subtract(paw, hip);
        targetDistance = maxReach * 1.65;
      }
    }
    const direction = normalize(toTarget, vector3(0, -1, 0));
    const solveDistance = max(targetDistance, abs(upperLength - lowerLength) + 0.5);
    let bend = addScaled(pole, direction, -dot(pole, direction));
    if (vectorLength(bend) < 0.05) bend = addScaled(vector3(0, 1, 0), direction, -direction.y);
    bend = normalize(bend, vector3(0, 1, 0));
    const along = clamp(
      (upperLength * upperLength - lowerLength * lowerLength + solveDistance * solveDistance) /
        (2 * solveDistance),
      -upperLength,
      upperLength,
    );
    const kneeOffset = sqrt(max(0, upperLength * upperLength - along * along));
    return {
      knee: addScaled(addScaled(hip, direction, along), bend, kneeOffset),
      paw,
    };
  }

  // 把世界向下方向逆旋转到头部坐标。歪头时垂耳仍然下坠。
  function gravityInHeadSpace(pose) {
    let x = 0,
      y = -1,
      z = 0;
    const undoRotation = (rotation) => {
      let cosAngle = cos(rotation.yaw),
        sinAngle = sin(rotation.yaw),
        t;
      t = x * cosAngle - z * sinAngle;
      z = x * sinAngle + z * cosAngle;
      x = t;
      cosAngle = cos(rotation.pitch);
      sinAngle = sin(rotation.pitch);
      t = y * cosAngle + z * sinAngle;
      z = -y * sinAngle + z * cosAngle;
      y = t;
      cosAngle = cos(rotation.roll);
      sinAngle = sin(rotation.roll);
      t = x * cosAngle + y * sinAngle;
      y = -x * sinAngle + y * cosAngle;
      x = t;
    };
    undoRotation(pose.root);
    undoRotation(pose.head);
    return [x, y, z];
  }

  // 1) 金毛：重力垂耳

  // 先算耳根到耳尖的中心线，再避开头骨和地面。最后倒序采样，统一让第 0 节表示耳尖。
  function buildFloppyEar(side, earPose, breed, gravity, floorLocal) {
    const earShape = breed.earShape,
      skullRadii = breed.skull,
      steps = 16;
    const splay = 1.45 * (earPose.splay || 0),
      pitch = 1.05 * (earPose.pitch || 0);
    let dx = gravity[0] + side * (splay + earShape.flare);
    let dy = gravity[1] - 0.22;
    let dz = clamp(gravity[2], -0.8, 0.4) - pitch;
    const directionLength = hypot(dx, dy, dz) || 1;
    dx /= directionLength;
    dy /= directionLength;
    dz /= directionLength;
    const points = [[side * earShape.x, earShape.y, earShape.z]];
    let x = points[0][0],
      y = points[0][1],
      z = points[0][2];
    const floorLimit = (floorLocal ?? 99) - 2.6;
    for (let i = 1; i <= steps; i++) {
      const blend = smoothStep(i / steps, 0, 0.45);
      let vx = side * 0.5 * (1 - blend) + dx * blend;
      let vy = -0.78 * (1 - blend) + dy * blend;
      let vz = dz * blend;
      let floorOverlap = x * gravity[0] + y * gravity[1] + z * gravity[2] - floorLimit;
      if (floorOverlap > -3) {
        const contactWeight = smoothStep(floorOverlap, -3, 0);
        const normalSpeed =
          max(0, vx * gravity[0] + vy * gravity[1] + vz * gravity[2]) * contactWeight;
        vx += side * 0.35 * contactWeight - normalSpeed * gravity[0];
        vy -= normalSpeed * gravity[1];
        vz -= normalSpeed * gravity[2];
      }
      const stepScale = earShape.length / steps / (hypot(vx, vy, vz) || 1);
      x += vx * stepScale;
      y += vy * stepScale;
      z += vz * stepScale;
      floorOverlap = x * gravity[0] + y * gravity[1] + z * gravity[2] - floorLimit;
      if (floorOverlap > 0) {
        x -= floorOverlap * gravity[0];
        y -= floorOverlap * gravity[1];
        z -= floorOverlap * gravity[2];
      }
      const skullDistance = hypot(
        x / (skullRadii[0] + 1.4),
        y / (skullRadii[1] + 1.4),
        z / (skullRadii[2] + 1.4),
      );
      if (skullDistance < 1) {
        x /= skullDistance;
        y /= skullDistance;
        z /= skullDistance;
      }
      points.push([x, y, z]);
    }
    for (let iteration = 0; iteration < 10; iteration++) {
      for (let i = 1; i < steps; i++) {
        points[i] = [
          (points[i - 1][0] + 2 * points[i][0] + points[i + 1][0]) * 0.25,
          (points[i - 1][1] + 2 * points[i][1] + points[i + 1][1]) * 0.25,
          (points[i - 1][2] + 2 * points[i][2] + points[i + 1][2]) * 0.25,
        ];
      }
    }
    const sections = [],
      sectionCount = 8;
    for (let i = 0; i < sectionCount; i++) {
      const u = 1 - i / (sectionCount - 1);
      const index = min(steps - 1, Math.floor(u * steps));
      const fraction = u * steps - index;
      const startPoint = points[index],
        endPoint = points[index + 1];
      const previous = points[max(0, index - 1)],
        next = points[min(steps, index + 2)];
      let tangentX = next[0] - previous[0],
        tangentY = next[1] - previous[1],
        tangentZ = next[2] - previous[2];
      const tangentLength = hypot(tangentX, tangentY, tangentZ) || 1;
      tangentX /= tangentLength;
      tangentY /= tangentLength;
      tangentZ /= tangentLength;
      const profilePosition = u * 4,
        profileIndex = min(3, Math.floor(profilePosition));
      const sample = (values) =>
        mix(
          values[profileIndex],
          values[profileIndex + 1],
          smoothStep(profilePosition - profileIndex, 0, 1),
        );
      sections.push({
        x: startPoint[0] + (endPoint[0] - startPoint[0]) * fraction,
        y: startPoint[1] + (endPoint[1] - startPoint[1]) * fraction,
        z: startPoint[2] + (endPoint[2] - startPoint[2]) * fraction,
        halfWidth: sample(earShape.thick),
        halfHeight: 3.6,
        halfDepth: sample(earShape.wide),
        pitchAngle: asin(clamp(-tangentZ, -0.96, 0.96)),
        rollAngle: atan2(tangentX, -tangentY),
      });
    }
    return sections;
  }

  // 2) 柯基 & 哈士奇：直立耳

  // 从耳尖向下取截面。tipX 调间距，tipY 调高度，baseSplay 调静态外张角。
  // 越接近耳根，动作中 pitch 和 splay 的影响越小，耳根不会跟着耳尖一起滑动。
  function buildUprightEar(side, earPose, breed) {
    const earShape = breed.earShape,
      sections = [],
      sectionCount = 7;
    const profile = (distanceFromTip, maxWidth, exponent) =>
      maxWidth * Math.pow(1 - Math.pow(1 - min(distanceFromTip / 34, 1), exponent), 0.86);
    for (let i = 0; i < sectionCount; i++) {
      const sectionFraction = i / (sectionCount - 1);
      const distanceFromTip =
        earShape.height * (0.4 * sectionFraction + 0.6 * sectionFraction * sectionFraction);
      const outerWidth = (1 + profile(distanceFromTip, 10.6, 1.85)) * earShape.widthScale;
      const innerWidth = (1 + profile(distanceFromTip, 12.2, 1.55)) * earShape.widthScale;
      const halfDepth = (1 + profile(distanceFromTip, 8.8, 1.5)) * earShape.thicknessScale;
      const flex = smoothStep(-distanceFromTip, -34, -10);
      const gx = earShape.tipX + (outerWidth - innerWidth) * 0.5,
        gy = earShape.tipY - distanceFromTip,
        gz = earShape.tipZ + 0.06 * distanceFromTip;
      const pivotX = 15,
        pivotY = 13,
        pivotZ = -2;
      const pitchAngle = -(earPose.pitch || 0) * flex;
      const splayAngle = -((earPose.splay || 0) + (earShape.baseSplay || 0)) * flex;
      let x = gx - pivotX,
        y = gy - pivotY,
        z = gz - pivotZ,
        t;
      t = y * cos(pitchAngle) - z * sin(pitchAngle);
      z = y * sin(pitchAngle) + z * cos(pitchAngle);
      y = t;
      t = x * cos(splayAngle) - y * sin(splayAngle);
      y = x * sin(splayAngle) + y * cos(splayAngle);
      x = t;
      sections.push({
        x: side * (pivotX + x),
        y: pivotY + y,
        z: pivotZ + z,
        halfWidth: (outerWidth + innerWidth) * 0.5,
        halfHeight: 1.2 + 0.03 * distanceFromTip,
        halfDepth: halfDepth,
        pitchAngle: pitchAngle,
        rollAngle: side * splayAngle,
      });
    }
    return sections;
  }

  // 3) 边牧：标志性半立折耳（下半段直立向上，上半段向前折弯微垂）

  // 沿中心线混合直立和前折两个方向。bendAt 两边的过渡范围控制折痕软硬。
  function buildTippedEar(side, earPose, breed) {
    const earShape = breed.earShape,
      steps = 12;
    const splay = clamp(earPose.splay || 0, -0.5, 0.8);
    const pitch = clamp(earPose.pitch || 0, -0.4, 1.0);
    const points = [[side * earShape.x, earShape.y, earShape.z]];
    let x = points[0][0],
      y = points[0][1],
      z = points[0][2];
    const segmentLength = earShape.length / steps;
    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const bend = smoothStep(u, earShape.bendAt - 0.14, earShape.bendAt + 0.24);
      // 下半段挺立微外展；上半段向前微下垂（奔跑时往后略收）
      let vx = side * mix(0.36 + splay * 0.35, 0.52 + splay * 0.45, bend);
      let vy = mix(0.92, -0.44, bend);
      let vz = mix(0.08 - pitch * 0.45, 0.78 - pitch * 0.55, bend);
      const vectorLengthAtStep = hypot(vx, vy, vz) || 1;
      x += (vx / vectorLengthAtStep) * segmentLength;
      y += (vy / vectorLengthAtStep) * segmentLength;
      z += (vz / vectorLengthAtStep) * segmentLength;
      points.push([x, y, z]);
    }
    const sections = [],
      sectionCount = 8;
    for (let i = 0; i < sectionCount; i++) {
      const u = 1 - i / (sectionCount - 1); // 0 = 耳尖，outN-1 = 耳根（与其余耳朵约定一致）
      const index = min(steps - 1, Math.floor(u * steps));
      const fraction = u * steps - index;
      const startPoint = points[index],
        endPoint = points[index + 1];
      const previous = points[max(0, index - 1)],
        next = points[min(steps, index + 2)];
      let tangentX = next[0] - previous[0],
        tangentY = next[1] - previous[1],
        tangentZ = next[2] - previous[2];
      const tangentLength = hypot(tangentX, tangentY, tangentZ) || 1;
      tangentX /= tangentLength;
      tangentY /= tangentLength;
      tangentZ /= tangentLength;
      const width = mix(10.6, 2.2, Math.pow(u, 1.15));
      const thick = mix(5.2, 1.7, u);
      sections.push({
        x: startPoint[0] + (endPoint[0] - startPoint[0]) * fraction,
        y: startPoint[1] + (endPoint[1] - startPoint[1]) * fraction,
        z: startPoint[2] + (endPoint[2] - startPoint[2]) * fraction,
        halfWidth: width,
        halfHeight: 2.6,
        halfDepth: thick,
        pitchAngle: asin(clamp(-tangentZ, -0.95, 0.95)),
        rollAngle: atan2(tangentX, tangentY) * 0.45,
      });
    }
    return sections;
  }

  // 胸与骨盆决定脊柱方向。用脊柱倾斜程度连续调整坐姿和站姿的肩髋位置。
  function solveDogSkeleton(pose, breed) {
    const rootFrame = createRootTransform(pose.root);
    const pelvis = vector3(pose.pelvis.x, pose.pelvis.y, pose.pelvis.z);
    const chest = vector3(pose.chest.x, pose.chest.y, pose.chest.z);
    const spineVector = subtract(chest, pelvis);
    const spineDirection = normalize(spineVector);
    const spineLength = vectorLength(spineVector);
    const uprightWeight = smoothStep(spineDirection.y, 0.05, 0.85);
    const forward = normalize(
      vector3(spineVector.x, 0, max(spineVector.z, -6) + 9 + 6 * uprightWeight),
    );
    const sideAxis = vector3(forward.z, 0, -forward.x);
    const mountHip = (center, side, sideOffset, downOffset, forwardOffset, roll) => {
      const cosRoll = cos(roll),
        sinRoll = sin(roll),
        u = side * sideOffset,
        v = -downOffset;
      return addScaled(
        addScaled(
          vector3(center.x, center.y + u * sinRoll + v * cosRoll, center.z),
          sideAxis,
          u * cosRoll - v * sinRoll,
        ),
        forward,
        forwardOffset,
      );
    };
    let back = vector3(-forward.x * uprightWeight, 1 - uprightWeight, -forward.z * uprightWeight);
    back = normalize(addScaled(back, spineDirection, -dot(back, spineDirection)), vector3(0, 1, 0));
    const arch = clamp(1.4 + (28 - spineLength) * 0.34, -2, 7);
    const mid = addScaled(interpolateVector(pelvis, chest, 0.5), back, arch);
    const minY = min(
      rootFrame.transformPoint(pelvis).y - pose.root.y,
      rootFrame.transformPoint(chest).y - pose.root.y,
    );
    rootFrame.lift = max(0, 7.5 - minY);
    const headPose = pose.head;
    const cosYaw = cos(headPose.yaw),
      sinYaw = sin(headPose.yaw),
      cosPitch = cos(headPose.pitch),
      sinPitch = sin(headPose.pitch),
      cosRoll = cos(headPose.roll),
      sinRoll = sin(headPose.roll);
    const rotateHead = (x, y, z) => {
      const rolledX = x * cosRoll - y * sinRoll,
        rolledY = x * sinRoll + y * cosRoll;
      const pitchedY = rolledY * cosPitch - z * sinPitch,
        pitchedZ = rolledY * sinPitch + z * cosPitch;
      return vector3(
        rolledX * cosYaw + pitchedZ * sinYaw,
        pitchedY,
        -rolledX * sinYaw + pitchedZ * cosYaw,
      );
    };
    const headScale = breed.headScale;
    const headAxisX = rootFrame.transformVector(rotateHead(headScale, 0, 0)),
      headAxisY = rootFrame.transformVector(rotateHead(0, headScale, 0)),
      headAxisZ = rootFrame.transformVector(rotateHead(0, 0, headScale));
    const headCenter = rootFrame.transformPoint(
      interpolateVector(chest, vector3(headPose.x, headPose.y, headPose.z), breed.headPull),
    );
    const skullRadii = breed.skull;
    const skullHalfY = hypot(
      headAxisX.y * skullRadii[0],
      headAxisY.y * skullRadii[1],
      headAxisZ.y * skullRadii[2],
    );
    headCenter.y += max(0, skullHalfY - (headCenter.y - pose.root.y));
    const headToWorld = (x, y, z) =>
      vector3(
        headCenter.x + headAxisX.x * x + headAxisY.x * y + headAxisZ.x * z,
        headCenter.y + headAxisX.y * x + headAxisY.y * y + headAxisZ.y * z,
        headCenter.z + headAxisX.z * x + headAxisY.z * y + headAxisZ.z * z,
      );
    const legs = {};

    // 四爪目标来自步态。前后腿采用相反的弯曲方向，抬爪时再按 curl 收起脚尖。
    const solveLeg = (name, side, isFront, legPose) => {
      const hipLocal = isFront
        ? mountHip(chest, side, 8.6, 5 + uprightWeight, 1 + 9 * uprightWeight, pose.chest.roll || 0)
        : mountHip(
            pelvis,
            side,
            9.0 + 2 * uprightWeight,
            5 - 3.8 * uprightWeight,
            2.5 * uprightWeight,
            pose.pelvis.roll || 0,
          );
      const liftWeight = smoothStep(legPose.y, 4, 16),
        curl = clamp(legPose.curl || 0, 0, 1);
      const restFootDirection = normalize(addScaled(vector3(0.1 * side, 0, 1), forward, 0.6));
      const target = vector3(legPose.x, legPose.y + 4.5, legPose.z);
      const targetDirection = normalize(subtract(target, hipLocal), vector3(0, -1, 0));
      const bendAxis = cross(targetDirection, sideAxis);
      const sign = isFront ? -1 : 1;
      const pole = addScaled(
        addScaled(
          vector3(bendAxis.x * sign, bendAxis.y * sign, bendAxis.z * sign),
          isFront ? vector3(0, 1, 0) : forward,
          0.65 * sign * Math.pow(dot(targetDirection, sideAxis), 2),
        ),
        sideAxis,
        0.25 * side,
      );
      const jointSolution = isFront
        ? solveTwoBoneIK(hipLocal, target, breed.legs.upper, breed.legs.fore, pole)
        : solveTwoBoneIK(hipLocal, target, breed.legs.thigh, breed.legs.shin, pole);
      const shinDirection = normalize(
        addScaled(
          normalize(subtract(jointSolution.paw, jointSolution.knee), vector3(0, -1, 0)),
          forward,
          isFront ? 0.85 : 0,
        ),
      );
      let footDirection = normalize(
        interpolateVector(restFootDirection, shinDirection, liftWeight * 0.8),
        restFootDirection,
      );
      footDirection = normalize(
        interpolateVector(footDirection, vector3(0, -1, -0.25), curl * 0.75),
        restFootDirection,
      );
      const footLocal = addScaled(jointSolution.paw, footDirection, 1.8);
      footLocal.y -= 0.2;
      legs[name] = {
        hip: rootFrame.transformPoint(hipLocal),
        knee: rootFrame.transformPoint(jointSolution.knee),
        paw: rootFrame.transformPoint(jointSolution.paw),
        foot: rootFrame.transformPoint(footLocal),
        transformDirection: footDirection,
        side,
        front: isFront,
      };
    };
    solveLeg("legFL", 1, true, pose.legFL);
    solveLeg("legFR", -1, true, pose.legFR);
    solveLeg("legBL", 1, false, pose.legBL);
    solveLeg("legBR", -1, false, pose.legBR);
    const tailPose = pose.tail,
      tailSegments = breed.tail.segmentCount,
      segmentLength = breed.tail.length / tailSegments;

    // 根部朝向由 lift 和 side 决定。卷曲角分摊到各节，摆动用相邻采样的相位差，避免逐节放大。
    const tailRadiusAt = (i) =>
      mix(breed.tail.baseRadius, breed.tail.tipRadius, Math.pow(i / tailSegments, 0.9));
    let tailDirection = vector3(
      -forward.x * cos(tailPose.lift),
      sin(tailPose.lift),
      -forward.z * cos(tailPose.lift),
    );
    let tailUp = vector3(
      forward.x * sin(tailPose.lift),
      cos(tailPose.lift),
      forward.z * sin(tailPose.lift),
    );
    tailDirection = rootFrame.transformDirection(
      rotateAroundAxis(tailDirection, vector3(0, 1, 0), -tailPose.side),
    );
    tailUp = rootFrame.transformDirection(
      rotateAroundAxis(tailUp, vector3(0, 1, 0), -tailPose.side),
    );
    const tailBase = addScaled(
      addScaled(
        addScaled(pelvis, spineDirection, -8.8 - uprightWeight),
        forward,
        -3 - 6.5 * uprightWeight,
      ),
      back,
      3 * (1 - uprightWeight),
    );
    const tail = [rootFrame.transformPoint(tailBase)];
    const groundWeight = clamp(tailPose.ground ?? 1, 0, 1);
    if (groundWeight) tail[0].y = max(tail[0].y, pose.root.y + tailRadiusAt(0));
    let previousWave = 0;
    for (let i = 1; i <= tailSegments; i++) {
      const u = i / tailSegments,
        right = cross(tailUp, tailDirection);
      const waveAngle =
        (tailPose.wave || 0) * sin((tailPose.phase || 0) - 3.4 * u) * (0.15 + 0.85 * u);
      const sideBend = (tailPose.curlSide || 0) / tailSegments + (waveAngle - previousWave);
      const upwardBend = (tailPose.curlUp || 0) / tailSegments;
      previousWave = waveAngle;
      const sideDirection = normalize(
        addScaled(tailDirection, right, -Math.tan(clamp(sideBend, -1.1, 1.1))),
      );
      const nextDirection = normalize(
        addScaled(
          vector3(
            sideDirection.x * cos(upwardBend),
            sideDirection.y * cos(upwardBend),
            sideDirection.z * cos(upwardBend),
          ),
          tailUp,
          sin(upwardBend),
        ),
      );
      tailUp = normalize(
        addScaled(tailUp, sideDirection, -sin(upwardBend) / max(0.25, cos(upwardBend))),
      );
      tailDirection = nextDirection;
      tailUp = normalize(addScaled(tailUp, tailDirection, -dot(tailUp, tailDirection)));
      const previous = tail[i - 1];
      let nextPoint = addScaled(previous, tailDirection, segmentLength);
      const minHeight = pose.root.y + tailRadiusAt(i);
      if (groundWeight && nextPoint.y < minHeight) {
        const dy = clamp(minHeight - previous.y, -segmentLength, segmentLength);
        const horizontal = sqrt(max(0.05, segmentLength * segmentLength - dy * dy));
        const horizontalLength = hypot(tailDirection.x, tailDirection.z) || 1;
        nextPoint = vector3(
          previous.x + (tailDirection.x / horizontalLength) * horizontal,
          minHeight,
          previous.z + (tailDirection.z / horizontalLength) * horizontal,
        );
        tailDirection = normalize(subtract(nextPoint, previous));
        tailUp = normalize(
          addScaled(tailUp, tailDirection, -dot(tailUp, tailDirection)),
          vector3(0, 1, 0),
        );
      }
      tail.push(nextPoint);
    }
    const gravity = gravityInHeadSpace(pose);
    const floorLocal = max((headCenter.y - pose.root.y) / headScale, 18);
    const makeEar = (side, earPose) =>
      breed.earType === "floppy"
        ? buildFloppyEar(side, earPose, breed, gravity, floorLocal)
        : breed.earType === "tipped"
          ? buildTippedEar(side, earPose, breed)
          : buildUprightEar(side, earPose, breed);
    const leftEarSections = makeEar(1, pose.earL);
    const rightEarSections = makeEar(-1, pose.earR);
    return {
      rootFrame: rootFrame,
      up: uprightWeight,
      spineLength: spineLength,
      back: rootFrame.transformDirection(back),
      pelvis: rootFrame.transformPoint(pelvis),
      chest: rootFrame.transformPoint(chest),
      mid: rootFrame.transformPoint(mid),
      neckControl: rootFrame.transformPoint(addScaled(chest, spineDirection, 6)),
      head: headCenter,
      headAxes: {
        x: headAxisX,
        y: headAxisY,
        z: headAxisZ,
      },
      headToWorld: headToWorld,
      legs,
      tail,
      tailRadiusAt: tailRadiusAt,
      leftEarSections: leftEarSections,
      rightEarSections: rightEarSections,
      leftEarTip: headToWorld(leftEarSections[0].x, leftEarSections[0].y, leftEarSections[0].z),
      rightEarTip: headToWorld(rightEarSections[0].x, rightEarSections[0].y, rightEarSections[0].z),
    };
  }

  /* ============================================================================
   * 4. 3D 椭球协方差投影 + 解析 Z-Buffer + 2D SDF 融合 + Marching Squares
   * ============================================================================ */
  const maxEllipsoids = 180,
    directionCount = 36;
  const directionX = new Float64Array(directionCount),
    directionY = new Float64Array(directionCount);
  for (let i = 0; i < directionCount; i++) {
    const angle = (i / directionCount) * fullTurn;
    directionX[i] = cos(angle);
    directionY[i] = sin(angle);
  }
  const PART_BODY = 0,
    PART_TAIL = 5,
    PART_SKULL = 6,
    PART_LEFT_EAR = 7,
    PART_RIGHT_EAR = 8;
  const partByEllipsoid = new Uint8Array(maxEllipsoids),
    worldHeight = new Float64Array(maxEllipsoids);
  const screenCenterX = new Float64Array(maxEllipsoids),
    screenCenterY = new Float64Array(maxEllipsoids),
    centerDepth = new Float64Array(maxEllipsoids);
  const ellipseXX = new Float64Array(maxEllipsoids),
    ellipseXY = new Float64Array(maxEllipsoids),
    ellipseYY = new Float64Array(maxEllipsoids);
  const inverseXX = new Float64Array(maxEllipsoids),
    inverseXY = new Float64Array(maxEllipsoids),
    inverseYY = new Float64Array(maxEllipsoids);
  const depthSlopeX = new Float64Array(maxEllipsoids),
    depthSlopeY = new Float64Array(maxEllipsoids),
    depthRadiusSquared = new Float64Array(maxEllipsoids);
  const boundRadiusSquared = new Float64Array(maxEllipsoids),
    averageRadius = new Float64Array(maxEllipsoids);
  const shadowCenterX = new Float64Array(maxEllipsoids),
    shadowCenterZ = new Float64Array(maxEllipsoids),
    shadowXX = new Float64Array(maxEllipsoids),
    shadowXZ = new Float64Array(maxEllipsoids),
    shadowZZ = new Float64Array(maxEllipsoids),
    shadowMinRadius = new Float64Array(maxEllipsoids);
  const supportX = new Float64Array(maxEllipsoids * directionCount),
    supportY = new Float64Array(maxEllipsoids * directionCount),
    supportDistance = new Float64Array(maxEllipsoids * directionCount),
    shadowInsetLimit = new Float64Array(maxEllipsoids * directionCount),
    capsuleSupport = new Float64Array(directionCount);
  let ellipsoidCount = 0,
    partChains = [];

  // 输入是三维形状矩阵的六个独立分量。先处理贴地压扁，再缓存投影椭圆、深度和影子。
  // 所有平行数组共用椭球编号，每帧仅使用 ellipsoidCount 以内的数据。
  function appendProjectedEllipsoid(part, center, sxx, sxy, sxz, syy, syz, szz, groundY) {
    const id = ellipsoidCount++;
    if (groundY != null) {
      const halfHeight = sqrt(max(1e-6, syy)),
        heightAboveGround = center.y - groundY;
      if (heightAboveGround < halfHeight) {
        const compression = max(0.32, heightAboveGround / halfHeight),
          expansion = Math.pow(compression, -0.22);
        sxy *= compression * expansion;
        syz *= compression * expansion;
        syy *= compression * compression;
        sxx *= expansion * expansion;
        sxz *= expansion * expansion;
        szz *= expansion * expansion;
      }
    }
    partByEllipsoid[id] = part;
    worldHeight[id] = center.y;
    screenCenterX[id] = center.x;
    screenCenterY[id] = center.z * sinElevation - center.y * cosElevation;
    centerDepth[id] = center.z * cosElevation + center.y * sinElevation;
    const projectedXX = sxx,
      projectedXY = sxz * sinElevation - sxy * cosElevation,
      projectedYY =
        szz * sinElevation * sinElevation -
        2 * syz * sinElevation * cosElevation +
        syy * cosElevation * cosElevation;
    const projectedXDepth = sxz * cosElevation + sxy * sinElevation,
      projectedYDepth =
        szz * sinElevation * cosElevation +
        syz * (sinElevation * sinElevation - cosElevation * cosElevation) -
        syy * sinElevation * cosElevation;
    const projectedDepthSquared =
      szz * cosElevation * cosElevation +
      2 * syz * sinElevation * cosElevation +
      syy * sinElevation * sinElevation;
    ellipseXX[id] = projectedXX;
    ellipseXY[id] = projectedXY;
    ellipseYY[id] = projectedYY;
    const determinant = max(projectedXX * projectedYY - projectedXY * projectedXY, 1e-6);
    inverseXX[id] = projectedYY / determinant;
    inverseXY[id] = -projectedXY / determinant;
    inverseYY[id] = projectedXX / determinant;
    depthSlopeX[id] = inverseXX[id] * projectedXDepth + inverseXY[id] * projectedYDepth;
    depthSlopeY[id] = inverseXY[id] * projectedXDepth + inverseYY[id] * projectedYDepth;
    depthRadiusSquared[id] = max(
      0,
      projectedDepthSquared -
        (depthSlopeX[id] * projectedXDepth + depthSlopeY[id] * projectedYDepth),
    );
    boundRadiusSquared[id] = projectedXX + projectedYY;
    averageRadius[id] = sqrt((projectedXX + projectedYY) * 0.5);
    const shadowSlopeX = 0.34,
      shadowSlopeZ = 0.13,
      falloffHeight = 34,
      attenuation = Math.exp(-max(0, center.y) / falloffHeight);
    const localSlopeX = shadowSlopeX * attenuation,
      localSlopeZ = shadowSlopeZ * attenuation,
      drop = falloffHeight * (1 - attenuation);
    shadowCenterX[id] = center.x + shadowSlopeX * drop;
    shadowCenterZ[id] = center.z + shadowSlopeZ * drop;
    shadowXX[id] = sxx + 2 * localSlopeX * sxy + localSlopeX * localSlopeX * syy;
    shadowXZ[id] = sxz + localSlopeX * syz + localSlopeZ * sxy + localSlopeX * localSlopeZ * syy;
    shadowZZ[id] = szz + 2 * localSlopeZ * syz + localSlopeZ * localSlopeZ * syy;
    const meanVariance = (shadowXX[id] + shadowZZ[id]) * 0.5,
      spread = hypot((shadowXX[id] - shadowZZ[id]) * 0.5, shadowXZ[id]);
    shadowMinRadius[id] = sqrt(
      max(0, part >= PART_LEFT_EAR ? meanVariance + spread : meanVariance - spread),
    );
    return id;
  }
  function appendOrientedEllipsoid(
    part,
    center,
    axisX,
    axisY,
    axisZ,
    radiusX,
    radiusY,
    radiusZ,
    groundY = null,
  ) {
    const radiusXSquared = radiusX * radiusX,
      radiusYSquared = radiusY * radiusY,
      radiusZSquared = radiusZ * radiusZ;
    return appendProjectedEllipsoid(
      part,
      center,
      axisX.x * axisX.x * radiusXSquared +
        axisY.x * axisY.x * radiusYSquared +
        axisZ.x * axisZ.x * radiusZSquared,
      axisX.x * axisX.y * radiusXSquared +
        axisY.x * axisY.y * radiusYSquared +
        axisZ.x * axisZ.y * radiusZSquared,
      axisX.x * axisX.z * radiusXSquared +
        axisY.x * axisY.z * radiusYSquared +
        axisZ.x * axisZ.z * radiusZSquared,
      axisX.y * axisX.y * radiusXSquared +
        axisY.y * axisY.y * radiusYSquared +
        axisZ.y * axisZ.y * radiusZSquared,
      axisX.y * axisX.z * radiusXSquared +
        axisY.y * axisY.z * radiusYSquared +
        axisZ.y * axisZ.z * radiusZSquared,
      axisX.z * axisX.z * radiusXSquared +
        axisY.z * axisY.z * radiusYSquared +
        axisZ.z * axisZ.z * radiusZSquared,
      groundY,
    );
  }

  // 下巴绕 hingeY、hingeZ 旋转。增大 open 前的系数会增加最大张口角度，鼻子不随下巴转动。
  function computeJawShape(pose, breed) {
    const open = clamp(pose.mouth.open || 0, 0, 1.1);
    const angle = 0.92 * open,
      cosAngle = cos(angle),
      sinAngle = sin(angle),
      jawShape = breed.jaw;
    return {
      x: 0,
      y: jawShape.hingeY + jawShape.y * cosAngle - jawShape.z * sinAngle,
      z: jawShape.hingeZ + jawShape.y * sinAngle + jawShape.z * cosAngle,
      radii: [jawShape.halfWidth, 3.6, 5.2],
    };
  }

  // 舌头相对下巴定位。pant 控制伸出和左右摆幅，timeSec 以秒计，乘数控制摆动角速度。
  function computeTongueShapes(pose, breed, jawSpec, timeSec) {
    const open = clamp(pose.mouth.open || 0, 0, 1.1),
      pant = clamp(pose.mouth.pant || 0, 0, 1);
    const wag = pant * sin(timeSec * 14) * 1.0;
    const drop = mix(1.0, 5.0, pant) * smoothStep(open, 0.15, 0.5);
    return [
      {
        x: wag * 0.3,
        y: jawSpec.y + 1.8,
        z: jawSpec.z - 2.4,
        radii: [4.2, 2.0, 3.6],
      },
      {
        x: wag * 0.7,
        y: jawSpec.y + 0.8 - drop * 0.2,
        z: jawSpec.z + 3.2,
        radii: [4.3, 1.9, 2.6],
      },
      {
        x: wag,
        y: jawSpec.y - 1.2 - drop,
        z: jawSpec.z + 3.8 + drop * 0.25,
        radii: [3.9, 2.4, 1.8],
      },
    ];
  }

  // 把关节连接成连续的椭球链。链的首尾编号都包含在内，阴影、轮廓和遮挡共用这份分组。
  function buildBodyEllipsoids(rig, pose, breed, timeSec) {
    ellipsoidCount = 0;
    partChains = [];
    const groundY = pose.root.y,
      rootFrame = rig.rootFrame;
    const bodyAxisX = rootFrame.transformVector(vector3(1, 0, 0)),
      bodyAxisY = rootFrame.transformVector(vector3(0, 1, 0)),
      bodyAxisZ = rootFrame.transformVector(vector3(0, 0, 1));
    const addSphere = (part, center, radius, floorHeight = groundY) =>
      appendOrientedEllipsoid(
        part,
        center,
        bodyAxisX,
        bodyAxisY,
        bodyAxisZ,
        radius,
        radius,
        radius,
        floorHeight,
      );
    const addChain = (part, start, rim) =>
      partChains.push({
        part,
        firstIndex: start,
        lastIndex: ellipsoidCount - 1,
        rim,
      });
    const up = rig.up,
      stretchFix = clamp(Math.pow(28 / max(rig.spineLength, 8), 0.25), 0.93, 1.12),
      bodyShape = breed.body;
    const pelvisRadius = mix(bodyShape.pelvis[0], bodyShape.pelvis[1], up) * stretchFix;
    const waistRadius = mix(bodyShape.mid[0], bodyShape.mid[1], up) * stretchFix;
    const chestRadius = mix(bodyShape.chest[0], bodyShape.chest[1], up) * stretchFix;
    const neckRadius = mix(bodyShape.neck[0], bodyShape.neck[1], up);
    let start = ellipsoidCount;
    for (let i = 0; i <= 6; i++) {
      const u = i / 6,
        radius =
          (1 - u) * (1 - u) * pelvisRadius + 2 * u * (1 - u) * waistRadius + u * u * chestRadius;
      addSphere(PART_BODY, quadraticBezier(rig.pelvis, rig.mid, rig.chest, u), radius);
    }
    for (let i = 1; i <= 3; i++) {
      const u = i / 3;
      addSphere(
        PART_BODY,
        quadraticBezier(rig.chest, rig.neckControl, rig.head, u),
        mix(chestRadius, neckRadius, sqrt(u)),
      );
    }
    addChain(PART_BODY, start, 0);
    ["legFL", "legFR", "legBL", "legBR"].forEach((name, index) => {
      const leg = rig.legs[name],
        anchor = interpolateVector(leg.hip, leg.front ? rig.chest : rig.pelvis, 0.22);
      const curveControl = vector3(
        leg.knee.x * 1.7 - (leg.hip.x + leg.paw.x) * 0.35,
        leg.knee.y * 1.7 - (leg.hip.y + leg.paw.y) * 0.35,
        leg.knee.z * 1.7 - (leg.hip.z + leg.paw.z) * 0.35,
      );
      const upperRadius = leg.front
        ? bodyShape.front[0]
        : mix(bodyShape.back[0][0], bodyShape.back[0][1], up);
      const lowerRadius = leg.front
        ? bodyShape.front[1]
        : mix(bodyShape.back[1][0], bodyShape.back[1][1], up);
      start = ellipsoidCount;
      for (let i = 0; i <= 4; i++) {
        const u = i / 4;
        addSphere(
          1 + index,
          quadraticBezier(anchor, curveControl, leg.paw, u),
          (1 - u) * (1 - u) * upperRadius + 2 * u * (1 - u) * lowerRadius + u * u * bodyShape.paw,
        );
      }
      const footForward = rootFrame.transformVector(leg.transformDirection),
        sideNormal = normalize(cross(vector3(0, 1, 0), leg.transformDirection), vector3(1, 0, 0));
      appendOrientedEllipsoid(
        1 + index,
        leg.foot,
        rootFrame.transformVector(sideNormal),
        rootFrame.transformVector(cross(leg.transformDirection, sideNormal)),
        footForward,
        bodyShape.foot[2],
        bodyShape.foot[0],
        bodyShape.foot[1],
        groundY,
      );
      addChain(1 + index, start, 1);
    });
    start = ellipsoidCount;
    for (let i = 0; i < rig.tail.length; i++)
      addSphere(PART_TAIL, rig.tail[i], rig.tailRadiusAt(i), null);
    addChain(PART_TAIL, start, 1);
    const headAxes = rig.headAxes,
      skullRadii = breed.skull;
    start = ellipsoidCount;
    appendOrientedEllipsoid(
      PART_SKULL,
      rig.head,
      headAxes.x,
      headAxes.y,
      headAxes.z,
      skullRadii[0],
      skullRadii[1],
      skullRadii[2],
    );
    addChain(PART_SKULL, start, 2);
    start = ellipsoidCount;
    for (const muzzleSection of breed.muzzle)
      appendOrientedEllipsoid(
        PART_SKULL,
        rig.headToWorld(muzzleSection.x, muzzleSection.y, muzzleSection.z),
        headAxes.x,
        headAxes.y,
        headAxes.z,
        muzzleSection.radii[0],
        muzzleSection.radii[1],
        muzzleSection.radii[2],
      );
    addChain(PART_SKULL, start, 0);
    start = ellipsoidCount;
    const muzzleTip = breed.muzzle[breed.muzzle.length - 1],
      noseShape = breed.nose;
    appendOrientedEllipsoid(
      PART_SKULL,
      rig.headToWorld(muzzleTip.x, muzzleTip.y, muzzleTip.z),
      headAxes.x,
      headAxes.y,
      headAxes.z,
      muzzleTip.radii[0],
      muzzleTip.radii[1],
      muzzleTip.radii[2],
    );
    appendOrientedEllipsoid(
      PART_SKULL,
      rig.headToWorld(noseShape.x, noseShape.y, noseShape.z),
      headAxes.x,
      headAxes.y,
      headAxes.z,
      noseShape.radii[0],
      noseShape.radii[1],
      noseShape.radii[2],
    );
    addChain(PART_SKULL, start, 0);
    if ((pose.mouth.open || 0) > 0.04) {
      const jaw = computeJawShape(pose, breed),
        middleMuzzle = breed.muzzle[1];
      start = ellipsoidCount;
      appendOrientedEllipsoid(
        PART_SKULL,
        rig.headToWorld(middleMuzzle.x, middleMuzzle.y, middleMuzzle.z),
        headAxes.x,
        headAxes.y,
        headAxes.z,
        middleMuzzle.radii[0] * 0.9,
        middleMuzzle.radii[1] * 0.85,
        middleMuzzle.radii[2] * 0.85,
      );
      appendOrientedEllipsoid(
        PART_SKULL,
        rig.headToWorld(jaw.x, jaw.y, jaw.z),
        headAxes.x,
        headAxes.y,
        headAxes.z,
        jaw.radii[0],
        jaw.radii[1],
        jaw.radii[2],
      );
      addChain(PART_SKULL, start, 0);
      if ((pose.mouth.open || 0) > 0.15) {
        const tongueShapes = computeTongueShapes(pose, breed, jaw, timeSec).slice(1);
        start = ellipsoidCount;
        for (const section of tongueShapes)
          appendOrientedEllipsoid(
            PART_SKULL,
            rig.headToWorld(section.x, section.y, section.z),
            headAxes.x,
            headAxes.y,
            headAxes.z,
            section.radii[0],
            section.radii[1],
            section.radii[2],
          );
        addChain(PART_SKULL, start, 0);
      }
    }
    [
      [PART_LEFT_EAR, rig.leftEarSections],
      [PART_RIGHT_EAR, rig.rightEarSections],
    ].forEach(([part, sections]) => {
      start = ellipsoidCount;
      for (const section of sections) {
        const cosAngle = cos(section.pitchAngle),
          sinAngle = sin(section.pitchAngle),
          cosTilt = cos(section.rollAngle),
          sinTilt = sin(section.rollAngle);
        const rotateEar = (x, y, z) => {
          const localY = y * cosAngle - z * sinAngle,
            localZ = y * sinAngle + z * cosAngle;
          const tiltedX = x * cosTilt - localY * sinTilt,
            tiltedY = x * sinTilt + localY * cosTilt;
          return vector3(
            headAxes.x.x * tiltedX + headAxes.y.x * tiltedY + headAxes.z.x * localZ,
            headAxes.x.y * tiltedX + headAxes.y.y * tiltedY + headAxes.z.y * localZ,
            headAxes.x.z * tiltedX + headAxes.y.z * tiltedY + headAxes.z.z * localZ,
          );
        };
        appendOrientedEllipsoid(
          part,
          rig.headToWorld(section.x, section.y, section.z),
          rotateEar(1, 0, 0),
          rotateEar(0, 1, 0),
          rotateEar(0, 0, 1),
          section.halfWidth,
          section.halfHeight,
          section.halfDepth,
        );
      }
      addChain(part, start, 3);
      if (breed.earType !== "floppy") {
        start = ellipsoidCount - 1;
        appendOrientedEllipsoid(
          PART_SKULL,
          rig.head,
          headAxes.x,
          headAxes.y,
          headAxes.z,
          skullRadii[0] * 0.99,
          skullRadii[1] * 0.99,
          skullRadii[2] * 0.99,
        );
        addChain(part, start, 0);
      }
    });
    for (let i = 0; i < ellipsoidCount; i++) {
      const shapeXX = ellipseXX[i],
        shapeXY = ellipseXY[i],
        shapeYY = ellipseYY[i],
        centerX = screenCenterX[i],
        centerY = screenCenterY[i],
        base = i * directionCount;
      for (let directionIndex = 0; directionIndex < directionCount; directionIndex++) {
        const unitX = directionX[directionIndex],
          unitY = directionY[directionIndex],
          px = shapeXX * unitX + shapeXY * unitY,
          py = shapeXY * unitX + shapeYY * unitY;
        const radius = sqrt(max(1e-8, px * unitX + py * unitY));
        supportX[base + directionIndex] = centerX + px / radius;
        supportY[base + directionIndex] = centerY + py / radius;
        supportDistance[base + directionIndex] = centerX * unitX + centerY * unitY + radius;
      }
    }
  }

  // 求屏幕点处最靠前的表面深度。excludeMask 每一位对应一个部位，可排除自身以免挡住自己的花纹。
  function depthAt(u, v, excludeMask = 0) {
    let best = -1e9;
    for (let i = 0; i < ellipsoidCount; i++) {
      if ((excludeMask >> partByEllipsoid[i]) & 1) continue;
      const du = u - screenCenterX[i],
        dv = v - screenCenterY[i];
      if (du * du + dv * dv > boundRadiusSquared[i]) continue;
      const inside =
        1 - (du * du * inverseXX[i] + 2 * du * dv * inverseXY[i] + dv * dv * inverseYY[i]);
      if (inside <= 0) continue;
      const surfaceDepth =
        centerDepth[i] +
        depthSlopeX[i] * du +
        depthSlopeY[i] * dv +
        sqrt(inside * depthRadiusSquared[i]);
      if (surfaceDepth > best) best = surfaceDepth;
    }
    return best;
  }
  const SDF_PAD = 8,
    SDF_FAR = 30;
  let gridWidth = 0,
    gridHeight = 0,
    gridOriginX = 0,
    gridOriginY = 0,
    gridSpacing = 1.25,
    gridCapacity = 0;
  let partFields = [],
    silhouetteField = null,
    unblurredField = null,
    blurBuffer = null,
    nextContourEdge = null;

  // 按本帧投影范围准备网格，容量足够时复用数组。步长越小轮廓越细，运算量也随之增加。
  function prepareDistanceGrid(step) {
    let minX = 1e9,
      minY = 1e9,
      maxX = -1e9,
      maxY = -1e9;
    for (let i = 0; i < ellipsoidCount; i++) {
      const radiusX = sqrt(ellipseXX[i]),
        radiusY = sqrt(ellipseYY[i]);
      minX = min(minX, screenCenterX[i] - radiusX);
      maxX = max(maxX, screenCenterX[i] + radiusX);
      minY = min(minY, screenCenterY[i] - radiusY);
      maxY = max(maxY, screenCenterY[i] + radiusY);
    }
    gridSpacing = step;
    gridOriginX = Math.floor((minX - SDF_PAD) / step) * step;
    gridOriginY = Math.floor((minY - SDF_PAD) / step) * step;
    gridWidth = Math.ceil((maxX + SDF_PAD - gridOriginX) / step) + 1;
    gridHeight = Math.ceil((maxY + SDF_PAD - gridOriginY) / step) + 1;
    const cellCount = gridWidth * gridHeight;
    if (cellCount > gridCapacity) {
      gridCapacity = Math.ceil(cellCount * 1.35);
      partFields = Array.from(
        {
          length: 9,
        },
        () => new Float32Array(gridCapacity),
      );
      silhouetteField = new Float32Array(gridCapacity);
      unblurredField = new Float32Array(gridCapacity);
      blurBuffer = new Float32Array(gridCapacity);
      nextContourEdge = new Int32Array(gridCapacity * 2);
    }
  }

  // 取两个相邻椭圆在各方向上的最远投影，填入连接它们的有符号距离。内部为负，外部为正。
  function writeCapsuleDistances(grid, idA, idB, blendRadius = 0) {
    const startOffset = idA * directionCount,
      endOffset = idB * directionCount;
    for (let directionIndex = 0; directionIndex < directionCount; directionIndex++)
      capsuleSupport[directionIndex] = max(
        supportDistance[startOffset + directionIndex],
        supportDistance[endOffset + directionIndex],
      );
    const firstColumn = max(
      0,
      Math.floor((-capsuleSupport[directionCount >> 1] - SDF_PAD - gridOriginX) / gridSpacing),
    );
    const lastColumn = min(
      gridWidth - 1,
      Math.ceil((capsuleSupport[0] + SDF_PAD - gridOriginX) / gridSpacing),
    );
    const firstRow = max(
      0,
      Math.floor(
        (-capsuleSupport[(directionCount * 3) >> 2] - SDF_PAD - gridOriginY) / gridSpacing,
      ),
    );
    const lastRow = min(
      gridHeight - 1,
      Math.ceil((capsuleSupport[directionCount >> 2] + SDF_PAD - gridOriginY) / gridSpacing),
    );
    const midX = (screenCenterX[idA] + screenCenterX[idB]) * 0.5,
      midY = (screenCenterY[idA] + screenCenterY[idB]) * 0.5;
    const boundRadius =
      max(
        sqrt(max(ellipseXX[idA], ellipseYY[idA]) + abs(ellipseXY[idA])),
        sqrt(max(ellipseXX[idB], ellipseYY[idB]) + abs(ellipseXY[idB])),
      ) +
      hypot(screenCenterX[idA] - screenCenterX[idB], screenCenterY[idA] - screenCenterY[idB]) * 0.5;
    for (let row = firstRow; row <= lastRow; row++) {
      const py = gridOriginY + row * gridSpacing,
        dy2 = (py - midY) * (py - midY);
      for (let column = firstColumn; column <= lastColumn; column++) {
        const px = gridOriginX + column * gridSpacing,
          index = row * gridWidth + column,
          currentDistance = grid[index];
        if (currentDistance < -7) continue;
        const distanceLimit = boundRadius + min(currentDistance + blendRadius, SDF_PAD);
        if (distanceLimit < 0 || (px - midX) * (px - midX) + dy2 > distanceLimit * distanceLimit)
          continue;
        let bestDistance = -1e9,
          bestDirection = 0;
        for (let directionIndex = 0; directionIndex < directionCount; directionIndex += 6) {
          const sampleDistance =
            px * directionX[directionIndex] +
            py * directionY[directionIndex] -
            capsuleSupport[directionIndex];
          if (sampleDistance > bestDistance) {
            bestDistance = sampleDistance;
            bestDirection = directionIndex;
          }
        }
        if (bestDistance > currentDistance + blendRadius + 4 || bestDistance > SDF_PAD + 4)
          continue;
        let nextDirectionIndex = (bestDirection + 1) % directionCount,
          previousDirectionIndex = (bestDirection + directionCount - 1) % directionCount;
        let nextDistance =
          px * directionX[nextDirectionIndex] +
          py * directionY[nextDirectionIndex] -
          capsuleSupport[nextDirectionIndex];
        let previousDistance =
          px * directionX[previousDirectionIndex] +
          py * directionY[previousDirectionIndex] -
          capsuleSupport[previousDirectionIndex];
        if (nextDistance > bestDistance) {
          while (nextDistance > bestDistance) {
            previousDistance = bestDistance;
            bestDistance = nextDistance;
            bestDirection = nextDirectionIndex;
            nextDirectionIndex = (bestDirection + 1) % directionCount;
            nextDistance =
              px * directionX[nextDirectionIndex] +
              py * directionY[nextDirectionIndex] -
              capsuleSupport[nextDirectionIndex];
          }
        } else {
          while (previousDistance > bestDistance) {
            nextDistance = bestDistance;
            bestDistance = previousDistance;
            bestDirection = previousDirectionIndex;
            previousDirectionIndex = (bestDirection + directionCount - 1) % directionCount;
            previousDistance =
              px * directionX[previousDirectionIndex] +
              py * directionY[previousDirectionIndex] -
              capsuleSupport[previousDirectionIndex];
          }
        }
        const denominator = 2 * bestDistance - previousDistance - nextDistance;
        if (denominator > 1e-6)
          bestDistance +=
            ((nextDistance - previousDistance) * (nextDistance - previousDistance)) /
            (8 * denominator);
        if (blendRadius > 0) {
          const h = max(blendRadius - abs(bestDistance - currentDistance), 0) / blendRadius;
          grid[index] = min(bestDistance, currentDistance) - h * h * blendRadius * 0.25;
        } else if (bestDistance < currentDistance) grid[index] = bestDistance;
      }
    }
  }
  function blurGrid(grid, iterations, box) {
    const [firstColumn, firstRow, lastColumn, lastRow] = box || [
      0,
      0,
      gridWidth - 1,
      gridHeight - 1,
    ];
    for (let iteration = 0; iteration < iterations; iteration++) {
      for (let y = firstRow; y <= lastRow; y++) {
        const row = y * gridWidth;
        blurBuffer[row + firstColumn] = grid[row + firstColumn];
        blurBuffer[row + lastColumn] = grid[row + lastColumn];
        for (let x = firstColumn + 1; x < lastColumn; x++)
          blurBuffer[row + x] = (grid[row + x - 1] + 2 * grid[row + x] + grid[row + x + 1]) * 0.25;
      }
      for (let y = firstRow + 1; y < lastRow; y++) {
        const row = y * gridWidth;
        for (let x = firstColumn; x <= lastColumn; x++)
          grid[row + x] =
            (blurBuffer[row - gridWidth + x] +
              2 * blurBuffer[row + x] +
              blurBuffer[row + gridWidth + x]) *
            0.25;
      }
    }
  }
  function getPartBounds(part) {
    let minX = 1e9,
      minY = 1e9,
      maxX = -1e9,
      maxY = -1e9;
    for (let i = 0; i < ellipsoidCount; i++) {
      if (
        partByEllipsoid[i] === part ||
        (part >= PART_LEFT_EAR && partByEllipsoid[i] === PART_SKULL)
      ) {
        const pad = averageRadius[i] * 1.5 + 4;
        minX = min(minX, screenCenterX[i] - pad);
        maxX = max(maxX, screenCenterX[i] + pad);
        minY = min(minY, screenCenterY[i] - pad);
        maxY = max(maxY, screenCenterY[i] + pad);
      }
    }
    return [
      max(0, Math.floor((minX - gridOriginX) / gridSpacing)),
      max(0, Math.floor((minY - gridOriginY) / gridSpacing)),
      min(gridWidth - 1, Math.ceil((maxX - gridOriginX) / gridSpacing)),
      min(gridHeight - 1, Math.ceil((maxY - gridOriginY) / gridSpacing)),
    ];
  }

  // 按部位融合距离场，再平滑接缝。保护立耳尖端，避免全局平滑把尖耳磨圆。
  function buildSilhouetteField(rig, breed) {
    prepareDistanceGrid(1.25);
    const cellCount = gridWidth * gridHeight,
      used = new Uint8Array(9);
    for (const chain of partChains) {
      const field = partFields[chain.part];
      if (!used[chain.part]) {
        used[chain.part] = 1;
        field.fill(SDF_FAR, 0, cellCount);
      }
      const end = max(chain.lastIndex, chain.firstIndex + 1),
        isLeg = chain.rim === 1 && chain.part !== PART_TAIL;
      for (let i = chain.firstIndex; i < end; i++)
        writeCapsuleDistances(
          field,
          i,
          min(i + 1, chain.lastIndex),
          isLeg && i === end - 1 ? 2.4 : 0,
        );
    }
    for (let p = 1; p <= 4; p++) if (used[p]) blurGrid(partFields[p], 1, getPartBounds(p));
    const smoothMinimum = (a, b, k) => {
      const h = max(k - abs(a - b), 0);
      return min(a, b) - (h * h) / (4 * k);
    };
    const bodyField = partFields[PART_BODY],
      skullField = partFields[PART_SKULL],
      leftEarField = partFields[PART_LEFT_EAR],
      rightEarField = partFields[PART_RIGHT_EAR],
      tailField = partFields[PART_TAIL];
    const earBlendRadius = breed.earType === "upright" ? 2.2 : 2.8;
    for (let i = 0; i < cellCount; i++) {
      const body = bodyField[i];
      let surfaceDistance = smoothMinimum(body, skullField[i], 4.0);
      for (let leg = 1; leg <= 4; leg++) {
        const legDistance = smoothMinimum(body, partFields[leg][i], 4.2);
        if (legDistance < surfaceDistance) surfaceDistance = legDistance;
      }
      silhouetteField[i] = min(
        surfaceDistance,
        smoothMinimum(skullField[i], min(leftEarField[i], rightEarField[i]), earBlendRadius),
      );
    }
    unblurredField.set(silhouetteField.subarray(0, cellCount));
    blurGrid(silhouetteField, 2);
    const leftTip = project(rig.leftEarTip),
      rightTip = project(rig.rightEarTip);
    const protectTip = breed.earType !== "floppy";
    for (let y = 0, index = 0; y < gridHeight; y++) {
      const py = gridOriginY + y * gridSpacing;
      for (let x = 0; x < gridWidth; x++, index++) {
        if (protectTip) {
          const px = gridOriginX + x * gridSpacing;
          const distanceSquared = min(
            (px - leftTip.x) ** 2 + (py - leftTip.y) ** 2,
            (px - rightTip.x) ** 2 + (py - rightTip.y) ** 2,
          );
          if (distanceSquared < 144)
            silhouetteField[index] = mix(
              unblurredField[index],
              silhouetteField[index],
              smoothStep(sqrt(distanceSquared), 4, 12),
            );
        }
        silhouetteField[index] = smoothMinimum(silhouetteField[index], tailField[index], 4.5);
      }
    }
    blurGrid(silhouetteField, 1);
  }

  // 逐格判断四个角是否在等值线内，再连接相交的边。零等值线对应毛色边缘，正值向外扩展。
  function extractContours(grid, isoLevel, smoothingPasses, box) {
    const cellCount = gridWidth * gridHeight;
    nextContourEdge.fill(-1, 0, cellCount * 2);
    const [firstColumn, firstRow, lastColumn, lastRow] = box || [
      0,
      0,
      gridWidth - 1,
      gridHeight - 1,
    ];
    for (let y = firstRow; y < lastRow; y++) {
      for (
        let cellIndex = y * gridWidth + firstColumn, end = y * gridWidth + lastColumn;
        cellIndex < end;
        cellIndex++
      ) {
        const mask =
          (grid[cellIndex] < isoLevel ? 1 : 0) |
          (grid[cellIndex + 1] < isoLevel ? 2 : 0) |
          (grid[cellIndex + gridWidth + 1] < isoLevel ? 4 : 0) |
          (grid[cellIndex + gridWidth] < isoLevel ? 8 : 0);
        if (mask === 0 || mask === 15) continue;
        const top = cellIndex * 2,
          right = (cellIndex + 1) * 2 + 1,
          bottom = (cellIndex + gridWidth) * 2,
          left = cellIndex * 2 + 1;
        switch (mask) {
          case 1:
            nextContourEdge[left] = top;
            break;
          case 2:
            nextContourEdge[top] = right;
            break;
          case 3:
            nextContourEdge[left] = right;
            break;
          case 4:
            nextContourEdge[right] = bottom;
            break;
          case 5:
            nextContourEdge[left] = top;
            nextContourEdge[right] = bottom;
            break;
          case 6:
            nextContourEdge[top] = bottom;
            break;
          case 7:
            nextContourEdge[left] = bottom;
            break;
          case 8:
            nextContourEdge[bottom] = left;
            break;
          case 9:
            nextContourEdge[bottom] = top;
            break;
          case 10:
            nextContourEdge[top] = right;
            nextContourEdge[bottom] = left;
            break;
          case 11:
            nextContourEdge[bottom] = right;
            break;
          case 12:
            nextContourEdge[right] = left;
            break;
          case 13:
            nextContourEdge[right] = top;
            break;
          case 14:
            nextContourEdge[top] = left;
            break;
        }
      }
    }
    const loops = [],
      firstEdge = firstRow * gridWidth * 2,
      lastEdge = min(cellCount, (lastRow + 1) * gridWidth) * 2;
    for (let edge = firstEdge; edge < lastEdge; edge++) {
      if (nextContourEdge[edge] < 0) continue;
      let contour = [];
      for (let currentEdge = edge; currentEdge >= 0 && nextContourEdge[currentEdge] >= 0;) {
        const cellIndex = currentEdge >> 1,
          isVertical = currentEdge & 1,
          v0 = grid[cellIndex],
          v1 = grid[isVertical ? cellIndex + gridWidth : cellIndex + 1];
        const fraction = clamp((isoLevel - v0) / (v1 - v0), 0, 1),
          ix = cellIndex % gridWidth,
          iy = (cellIndex - ix) / gridWidth;
        contour.push(
          gridOriginX + (ix + (isVertical ? 0 : fraction)) * gridSpacing,
          gridOriginY + (iy + (isVertical ? fraction : 0)) * gridSpacing,
        );
        const nextPoint = nextContourEdge[currentEdge];
        nextContourEdge[currentEdge] = -1;
        currentEdge = nextPoint;
      }
      if (contour.length < 12) continue;
      for (let iteration = 0; iteration < smoothingPasses; iteration++) {
        const pointCount = contour.length,
          smoothedPoints = new Array(pointCount);
        for (let i = 0; i < pointCount; i++)
          smoothedPoints[i] =
            (contour[(i - 2 + pointCount) % pointCount] +
              2 * contour[i] +
              contour[(i + 2) % pointCount]) *
            0.25;
        contour = smoothedPoints;
      }
      loops.push(contour);
    }
    return loops;
  }
  function traceSmoothLoops(ctx, loops) {
    ctx.beginPath();
    for (const contour of loops) {
      const pointCount = contour.length;
      ctx.moveTo(
        (contour[pointCount - 2] + contour[0]) * 0.5,
        (contour[pointCount - 1] + contour[1]) * 0.5,
      );
      for (let i = 0; i < pointCount; i += 2) {
        const j = (i + 2) % pointCount;
        ctx.quadraticCurveTo(
          contour[i],
          contour[i + 1],
          (contour[i] + contour[j]) * 0.5,
          (contour[i + 1] + contour[j + 1]) * 0.5,
        );
      }
      ctx.closePath();
    }
  }

  /* ============================================================================
   * 5. 品种专属 3D 表面涂装、遮挡回盖、冰蓝/暖棕眼睛、自遮挡内轮廓与特效
   * ============================================================================ */
  const ellipseSamples = 24;
  const ellipseCos = Array.from(
    {
      length: ellipseSamples,
    },
    (_, i) => cos((i / ellipseSamples) * fullTurn),
  );
  const ellipseSin = Array.from(
    {
      length: ellipseSamples,
    },
    (_, i) => sin((i / ellipseSamples) * fullTurn),
  );
  const LEG_NAMES = ["legFL", "legFR", "legBL", "legBR"];
  function projectHeadEllipsoid(rig, spec, inflate = 0, scale = 1) {
    const headAxes = rig.headAxes,
      projectedCenter = project(rig.headToWorld(spec.x, spec.y, spec.z));
    const radii = spec.radii || [spec.halfWidth, spec.halfHeight, spec.halfDepth];
    const cosAngle = cos(spec.pitchAngle || 0),
      sinAngle = sin(spec.pitchAngle || 0),
      cosTilt = cos(spec.rollAngle || 0),
      sinTilt = sin(spec.rollAngle || 0);
    const axes = [
      [cosTilt, sinTilt, 0, radii[0]],
      [-cosAngle * sinTilt, cosAngle * cosTilt, sinAngle, radii[1]],
      [sinAngle * sinTilt, -sinAngle * cosTilt, cosAngle, radii[2]],
    ];
    let sxx = 0,
      sxy = 0,
      syy = 0;
    for (const [lx, ly, lz, radius] of axes) {
      const wx = headAxes.x.x * lx + headAxes.y.x * ly + headAxes.z.x * lz;
      const wy = headAxes.x.y * lx + headAxes.y.y * ly + headAxes.z.y * lz;
      const wz = headAxes.x.z * lx + headAxes.y.z * ly + headAxes.z.z * lz;
      const px = wx * radius * scale,
        py = (wz * sinElevation - wy * cosElevation) * radius * scale;
      sxx += px * px;
      sxy += px * py;
      syy += py * py;
    }
    const outlineX = [],
      outlineY = [],
      hullDistances = [];
    for (let i = 0; i < ellipseSamples; i++) {
      const unitX = ellipseCos[i],
        unitY = ellipseSin[i],
        qx = sxx * unitX + sxy * unitY,
        qy = sxy * unitX + syy * unitY;
      const supportRadius = sqrt(qx * unitX + qy * unitY) || 1e-6;
      const x = projectedCenter.x + qx / supportRadius + inflate * unitX,
        y = projectedCenter.y + qy / supportRadius + inflate * unitY;
      outlineX.push(x);
      outlineY.push(y);
      hullDistances.push(x * unitX + y * unitY);
    }
    return {
      outlineX: outlineX,
      outlineY: outlineY,
      hullDistances: hullDistances,
    };
  }
  function projectWorldCircle(center, radius) {
    const projected = project(center),
      outlineX = [],
      outlineY = [],
      hullDistances = [];
    for (let i = 0; i < ellipseSamples; i++) {
      const x = projected.x + radius * ellipseCos[i],
        y = projected.y + radius * ellipseSin[i];
      outlineX.push(x);
      outlineY.push(y);
      hullDistances.push(x * ellipseCos[i] + y * ellipseSin[i]);
    }
    return {
      outlineX: outlineX,
      outlineY: outlineY,
      hullDistances: hullDistances,
    };
  }
  function fillHullChain(ctx, color, ...chainsList) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const list of chainsList) {
      for (let i = 0; i < max(1, list.length - 1); i++) {
        const firstHull = list[i],
          secondHull = list[i + 1] || firstHull;
        let pick =
          firstHull.hullDistances[ellipseSamples - 1] >=
          secondHull.hullDistances[ellipseSamples - 1]
            ? firstHull
            : secondHull;
        let gx = pick.outlineX[ellipseSamples - 1],
          gy = pick.outlineY[ellipseSamples - 1];
        for (let k = 0; k <= ellipseSamples; k++) {
          const j = k % ellipseSamples,
            outerHull =
              firstHull.hullDistances[j] >= secondHull.hullDistances[j] ? firstHull : secondHull,
            nx = outerHull.outlineX[j],
            ny = outerHull.outlineY[j];
          if (k === 0) ctx.moveTo((gx + nx) * 0.5, (gy + ny) * 0.5);
          else ctx.quadraticCurveTo(gx, gy, (gx + nx) * 0.5, (gy + ny) * 0.5);
          gx = nx;
          gy = ny;
        }
        ctx.closePath();
      }
    }
    ctx.fill();
  }
  function drawEllipsoidPatch(
    ctx,
    center,
    axisX,
    axisY,
    axisZ,
    localDirection,
    angularRadius,
    color,
  ) {
    const viewDirection = vector3(0, sinElevation, cosElevation);
    const localView = [axisX, axisY, axisZ].map(
      (a) => dot(a, viewDirection) / max(1e-6, dot(a, a)),
    );
    const viewLength = hypot(...localView) || 1,
      normalizedView = localView.map((v) => v / viewLength);
    const directionLength = hypot(...localDirection) || 1,
      patchDirection = localDirection.map((v) => v / directionLength);
    const referenceAxis = abs(patchDirection[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const crossArray = (u, v) => [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    let tangentAxis = crossArray(patchDirection, referenceAxis);
    const axisLength = hypot(...tangentAxis) || 1;
    tangentAxis = tangentAxis.map((v) => v / axisLength);
    const bitangentAxis = crossArray(patchDirection, tangentAxis),
      cosRadius = cos(angularRadius),
      sinRadius = sin(angularRadius);
    const points = [];
    let visible =
      patchDirection[0] * normalizedView[0] +
        patchDirection[1] * normalizedView[1] +
        patchDirection[2] * normalizedView[2] >
      0;
    const sampleCount = 26;
    for (let i = 0; i < sampleCount; i++) {
      const a = (i / sampleCount) * fullTurn;
      let point = [0, 1, 2].map(
        (k) =>
          patchDirection[k] * cosRadius +
          tangentAxis[k] * cos(a) * sinRadius +
          bitangentAxis[k] * sin(a) * sinRadius,
      );
      const facing =
        point[0] * normalizedView[0] + point[1] * normalizedView[1] + point[2] * normalizedView[2];
      if (facing > 0) visible = true;
      else {
        point = point.map((v, k) => v - facing * normalizedView[k]);
        const pl = hypot(...point) || 1;
        point = point.map((v) => (v / pl) * 1.03);
      }
      points.push(
        project(
          vector3(
            center.x + axisX.x * point[0] + axisY.x * point[1] + axisZ.x * point[2],
            center.y + axisX.y * point[0] + axisY.y * point[1] + axisZ.y * point[2],
            center.z + axisX.z * point[0] + axisY.z * point[1] + axisZ.z * point[2],
          ),
        ),
      );
    }
    if (!visible) return;
    ctx.fillStyle = color;
    ctx.beginPath();
    const last = points[sampleCount - 1];
    ctx.moveTo((last.x + points[0].x) * 0.5, (last.y + points[0].y) * 0.5);
    for (let i = 0; i < sampleCount; i++) {
      const nextPoint = points[(i + 1) % sampleCount];
      ctx.quadraticCurveTo(
        points[i].x,
        points[i].y,
        (points[i].x + nextPoint.x) * 0.5,
        (points[i].y + nextPoint.y) * 0.5,
      );
    }
    ctx.closePath();
    ctx.fill();
  }

  // 按经纬角定位眼睛中心，把眼睛平面上的采样点投回头骨，侧脸时自然缩窄并逐渐隐藏。
  function makeSkullDecal(rig, breed, azimuth, elevation, tolerance = 0.4) {
    const skullRadii = breed.skull,
      headAxes = rig.headAxes;
    const dx = sin(azimuth) * cos(elevation),
      dy = sin(elevation),
      dz = cos(azimuth) * cos(elevation);
    const inverseLength =
      1 / sqrt((dx / skullRadii[0]) ** 2 + (dy / skullRadii[1]) ** 2 + (dz / skullRadii[2]) ** 2);
    const centerX = dx * inverseLength,
      centerY = dy * inverseLength,
      centerZ = dz * inverseLength;
    const normal = normalize(
      vector3(
        centerX / (skullRadii[0] * skullRadii[0]),
        centerY / (skullRadii[1] * skullRadii[1]),
        centerZ / (skullRadii[2] * skullRadii[2]),
      ),
    );
    const right = normalize(vector3(normal.z, 0, -normal.x), vector3(1, 0, 0)),
      up = cross(normal, right);
    return (u, v) => {
      let x = centerX + right.x * u + up.x * v,
        y = centerY + right.y * u + up.y * v,
        z = centerZ + right.z * u + up.z * v;
      const surfaceScale =
        1 / sqrt((x / skullRadii[0]) ** 2 + (y / skullRadii[1]) ** 2 + (z / skullRadii[2]) ** 2);
      x *= surfaceScale;
      y *= surfaceScale;
      z *= surfaceScale;
      const nx = x / (skullRadii[0] * skullRadii[0]),
        ny = y / (skullRadii[1] * skullRadii[1]),
        nz = z / (skullRadii[2] * skullRadii[2]),
        normalLength = hypot(nx, ny, nz);
      const wy = headAxes.x.y * nx + headAxes.y.y * ny + headAxes.z.y * nz,
        wz = headAxes.x.z * nx + headAxes.y.z * ny + headAxes.z.z * nz;
      const facing = (wy * sinElevation + wz * cosElevation) / normalLength / breed.headScale;
      const screenPoint = project(rig.headToWorld(x, y, z));
      return {
        u: screenPoint.x,
        v: screenPoint.y,
        facing: facing,
        ok:
          facing > 0.05 &&
          depthAt(screenPoint.x, screenPoint.y, 1 << PART_SKULL) < screenPoint.depth + tolerance,
      };
    };
  }
  function partHullSpecs(rig, breed, part) {
    if (part === PART_TAIL)
      return rig.tail.map((pt, index) => projectWorldCircle(pt, rig.tailRadiusAt(index)));
    if (part === PART_BODY) {
      const bodyShape = breed.body,
        up = rig.up;
      return [0, 0.25, 0.5, 0.75, 1].map((u) => {
        const radius =
          (1 - u) * (1 - u) * mix(bodyShape.pelvis[0], bodyShape.pelvis[1], up) +
          2 * u * (1 - u) * mix(bodyShape.mid[0], bodyShape.mid[1], up) +
          u * u * mix(bodyShape.chest[0], bodyShape.chest[1], up);
        return projectWorldCircle(
          quadraticBezier(rig.pelvis, rig.mid, rig.chest, u),
          radius * 0.96,
        );
      });
    }
    if (part === PART_SKULL)
      return [
        projectHeadEllipsoid(
          rig,
          {
            x: 0,
            y: 0,
            z: 0,
            radii: breed.skull,
          },
          0.8,
        ),
      ];
    const leg = rig.legs[LEG_NAMES[part - 1]],
      anchor = interpolateVector(leg.hip, leg.front ? rig.chest : rig.pelvis, 0.22);
    const curveControl = vector3(
      leg.knee.x * 1.7 - (leg.hip.x + leg.paw.x) * 0.35,
      leg.knee.y * 1.7 - (leg.hip.y + leg.paw.y) * 0.35,
      leg.knee.z * 1.7 - (leg.hip.z + leg.paw.z) * 0.35,
    );
    const bodyShape = breed.body,
      up = rig.up;
    const upperRadius = leg.front
      ? bodyShape.front[0]
      : mix(bodyShape.back[0][0], bodyShape.back[0][1], up);
    const lowerRadius = leg.front
      ? bodyShape.front[1]
      : mix(bodyShape.back[1][0], bodyShape.back[1][1], up);
    return [0, 0.25, 0.5, 0.75, 1]
      .map((u) =>
        projectWorldCircle(
          quadraticBezier(anchor, curveControl, leg.paw, u),
          (1 - u) * (1 - u) * upperRadius + 2 * u * (1 - u) * lowerRadius + u * u * bodyShape.paw,
        ),
      )
      .concat([projectWorldCircle(leg.foot, 5.0)]);
  }

  // 花纹画完后检查采样点的前方是否有其他部位，有遮挡时重画前景，防止色块穿过身体。
  function restoreFrontParts(ctx, rig, breed, samplePoints, candidateParts) {
    const allPartsMask = 511,
      onlyMask = (...parts) => parts.reduce((m, p) => m & ~(1 << p), allPartsMask);
    const unionMask = onlyMask(...candidateParts);
    let remaining = candidateParts.slice(),
      blockers = [];
    for (const pt of samplePoints) {
      if (!remaining.length) break;
      if (depthAt(pt.x, pt.y, unionMask) > pt.depth + 1.0) {
        for (const p of remaining.slice()) {
          if (depthAt(pt.x, pt.y, onlyMask(p)) > pt.depth + 1.0) {
            blockers.push(p);
            remaining = remaining.filter((x) => x !== p);
          }
        }
      }
    }
    if (blockers.length)
      fillHullChain(ctx, breed.fur, ...blockers.map((p) => partHullSpecs(rig, breed, p)));
  }
  function drawShadow(ctx, pose) {
    const alpha = clamp(pose.shadow.alpha ?? 1, 0, 1) * 0.16;
    if (alpha <= 0.002) return;
    const shadowScale = pose.shadow.scale ?? 1,
      layers = 8,
      radiusX = pose.root.x,
      radiusZ = pose.root.z,
      step = 3;
    ctx.save();
    ctx.transform(1, 0, 0, sinElevation, 0, 0);
    for (let i = 0; i < ellipsoidCount; i++) {
      const base = i * directionCount,
        centerX = radiusX + (shadowCenterX[i] - radiusX) * shadowScale,
        centerZ = radiusZ + (shadowCenterZ[i] - radiusZ) * shadowScale;
      const shapeXX = shadowXX[i] * shadowScale * shadowScale,
        shapeXZ = shadowXZ[i] * shadowScale * shadowScale,
        shapeZZ = shadowZZ[i] * shadowScale * shadowScale;
      for (let directionIndex = 0; directionIndex < directionCount; directionIndex += step) {
        const unitX = directionX[directionIndex],
          unitY = directionY[directionIndex],
          px = shapeXX * unitX + shapeXZ * unitY,
          py = shapeXZ * unitX + shapeZZ * unitY;
        const radius = sqrt(max(1e-8, px * unitX + py * unitY));
        supportX[base + directionIndex] = centerX + px / radius;
        supportY[base + directionIndex] = centerZ + py / radius;
        supportDistance[base + directionIndex] = centerX * unitX + centerZ * unitY + radius;
        shadowInsetLimit[base + directionIndex] = radius * 0.95;
      }
    }
    ctx.fillStyle = `rgba(0,0,0,${(1 - Math.pow(1 - alpha, 1 / layers)).toFixed(5)})`;
    for (let layer = 0; layer < layers; layer++) {
      const offset = mix(-4.5, 4.5, layer / (layers - 1));
      ctx.beginPath();
      for (const chain of partChains) {
        const increment =
          chain.part >= PART_LEFT_EAR && chain.lastIndex > chain.firstIndex
            ? chain.lastIndex - chain.firstIndex
            : chain.part === PART_TAIL
              ? 2
              : 1;
        const end = max(chain.lastIndex, chain.firstIndex + 1);
        for (let i = chain.firstIndex; i < end; i += increment) {
          const j = min(i + increment, chain.lastIndex),
            baseA = i * directionCount,
            baseB = j * directionCount;
          const firstInset = offset * (0.55 + max(0, worldHeight[i]) / 38),
            secondInset = offset * (0.55 + max(0, worldHeight[j]) / 38);
          if (firstInset < -shadowMinRadius[i] && secondInset < -shadowMinRadius[j]) continue;
          for (let directionIndex = 0; directionIndex < directionCount; directionIndex += step) {
            const unitX = directionX[directionIndex],
              unitY = directionY[directionIndex],
              offsetA = max(firstInset, -shadowInsetLimit[baseA + directionIndex]),
              offsetB = max(secondInset, -shadowInsetLimit[baseB + directionIndex]);
            const pickA =
                supportDistance[baseA + directionIndex] + offsetA >=
                supportDistance[baseB + directionIndex] + offsetB,
              index = (pickA ? baseA : baseB) + directionIndex,
              o = pickA ? offsetA : offsetB;
            directionIndex === 0
              ? ctx.moveTo(supportX[index] + unitX * o, supportY[index] + unitY * o)
              : ctx.lineTo(supportX[index] + unitX * o, supportY[index] + unitY * o);
          }
          ctx.closePath();
        }
      }
      ctx.fill();
    }
    ctx.restore();
  }
  function paintDogMarkings(ctx, rig, pose, breed, timeSec) {
    const pattern = breed.pattern;
    const viewDirection = vector3(0, sinElevation, cosElevation),
      headAxes = rig.headAxes,
      skullRadii = breed.skull;
    const headFacing = dot(headAxes.z, viewDirection) / breed.headScale;
    const open = clamp(pose.mouth.open || 0, 0, 1.1);
    const bodyAndLegs = [PART_BODY, 1, 2, 3, 4];
    const allBlockers = [PART_BODY, 1, 2, 3, 4, PART_TAIL];
    const scaleAxis = (axis, scale) => vector3(axis.x * scale, axis.y * scale, axis.z * scale);
    const drawTailTip = () => {
      if (!breed.tail.tipCream) return;
      const tailPoints = rig.tail,
        tip = project(tailPoints[tailPoints.length - 1]);
      if (depthAt(tip.x, tip.y, 1 << PART_TAIL) > tip.depth + 12) return;
      const tailPointCount = tailPoints.length,
        slice = tailPoints.slice(
          max(0, tailPointCount - (breed.label === "柯基" ? tailPointCount : 4)),
        );
      fillHullChain(
        ctx,
        breed.cream,
        slice.map((pt, index) =>
          projectWorldCircle(
            pt,
            rig.tailRadiusAt(max(0, tailPointCount - slice.length) + index) + 0.5,
          ),
        ),
      );
      restoreFrontParts(ctx, rig, breed, slice.map(project), bodyAndLegs);
      if (
        slice.some((pt) => {
          const projectedPoint = project(pt);
          return (
            depthAt(projectedPoint.x, projectedPoint.y, 511 & ~(1 << PART_SKULL)) >
            projectedPoint.depth
          );
        })
      ) {
        fillHullChain(ctx, breed.fur, [
          projectHeadEllipsoid(
            rig,
            {
              x: 0,
              y: 0,
              z: 0,
              radii: skullRadii,
            },
            1.0,
          ),
        ]);
      }
    };
    const tailInFrontOfHead =
      project(rig.tail[rig.tail.length - 1]).depth > project(rig.head).depth;
    if (!tailInFrontOfHead) drawTailTip();

    // 1. 躯干花纹：白胸腹、柯基吐司白屁屁、边牧环绕大白围脖
    const spineDirection = normalize(subtract(rig.chest, rig.pelvis), vector3(0, 1, 0));
    const side = cross(rig.back, spineDirection);
    const halfLength = vectorLength(subtract(rig.chest, rig.pelvis)) * 0.5;
    const bodyRadius = 16.8;
    const torsoCenter = interpolateVector(rig.pelvis, rig.chest, 0.56);
    const torsoAxisX = scaleAxis(side, bodyRadius),
      torsoAxisY = scaleAxis(rig.back, bodyRadius),
      torsoAxisZ = scaleAxis(spineDirection, halfLength + bodyRadius);
    if (pattern.chestBib) {
      drawEllipsoidPatch(
        ctx,
        torsoCenter,
        torsoAxisX,
        torsoAxisY,
        torsoAxisZ,
        [0, -0.58, 0.82],
        0.94,
        breed.cream,
      );
    }
    if (pattern.whiteRump) {
      // 柯基招牌圆润奶油白屁股
      drawEllipsoidPatch(
        ctx,
        torsoCenter,
        torsoAxisX,
        torsoAxisY,
        torsoAxisZ,
        [0, -0.18, -0.98],
        0.64,
        breed.cream,
      );
    }
    if (pattern.neckCollar) {
      // 边牧标志性360°环绕雪白大围脖
      const neckPoints = [0.05, 0.35, 0.62].map((u) =>
        quadraticBezier(rig.chest, rig.neckControl, rig.head, u),
      );
      const neckRadius = [15.0, 13.6, 12.2];
      fillHullChain(
        ctx,
        breed.cream,
        neckPoints.map((pt, i) => projectWorldCircle(pt, neckRadius[i])),
      );
      // 若头部在围脖前方，先回盖头骨基底避免白围脖串进脸颊
      if (project(rig.head).depth > project(neckPoints[1]).depth - 4) {
        fillHullChain(ctx, breed.fur, [
          projectHeadEllipsoid(
            rig,
            {
              x: 0,
              y: 0,
              z: 0,
              radii: skullRadii,
            },
            0.6,
          ),
        ]);
      }
    }

    // 2. 四只小白袜（按深度排序 + 前景遮挡回盖）
    if (pattern.socks) {
      const legList = LEG_NAMES.map((name, index) => {
        const leg = rig.legs[name],
          projectedPoint = project(leg.paw);
        projectedPoint.depth += 8;
        return {
          index: index,
          leg: leg,
          projectedPoint: projectedPoint,
        };
      }).sort((a, b) => a.projectedPoint.depth - b.projectedPoint.depth);
      const sockHeight = pattern.sockHeight || 0.36;
      for (const { index: index, leg: leg, projectedPoint: projectedPoint } of legList) {
        const sockChain = [
          projectWorldCircle(interpolateVector(leg.paw, leg.knee, sockHeight), 5.8),
          projectWorldCircle(leg.paw, 6.2),
          projectWorldCircle(leg.foot, 6.0),
        ];
        if (sockHeight > 0.6)
          sockChain.unshift(projectWorldCircle(interpolateVector(leg.knee, leg.hip, 0.2), 6.4));
        fillHullChain(ctx, breed.cream, sockChain);
        restoreFrontParts(
          ctx,
          rig,
          breed,
          [projectedPoint],
          bodyAndLegs.filter((p) => p !== index + 1),
        );
      }
    }

    // 3. 头部专属花纹（柯基里白+通鼻线 / 哈士奇雪白面罩+三把火 / 边牧通鼻线）

    // 额头白纹、眉斑和脸颊色块贴在头骨上。调位置用角度，调覆盖范围用角半径。
    const drawFaceMarks = () => {
      if (pattern.cheekMask) {
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0] * 1.04),
          scaleAxis(headAxes.y, skullRadii[1] * 1.03),
          scaleAxis(headAxes.z, skullRadii[2] * 1.04),
          [0.56, -0.46, 0.69],
          0.62,
          breed.cream,
        );
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0] * 1.04),
          scaleAxis(headAxes.y, skullRadii[1] * 1.03),
          scaleAxis(headAxes.z, skullRadii[2] * 1.04),
          [-0.56, -0.46, 0.69],
          0.62,
          breed.cream,
        );
      }
      if (pattern.huskyMask) {
        // 哈士奇经典全脸白色大面罩（覆盖双眼周围与下半脸，留出深灰头顶美人尖）
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0] * 1.04),
          scaleAxis(headAxes.y, skullRadii[1] * 1.03),
          scaleAxis(headAxes.z, skullRadii[2] * 1.04),
          [0.52, -0.18, 0.83],
          0.66,
          breed.cream,
        );
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0] * 1.04),
          scaleAxis(headAxes.y, skullRadii[1] * 1.03),
          scaleAxis(headAxes.z, skullRadii[2] * 1.04),
          [-0.52, -0.18, 0.83],
          0.66,
          breed.cream,
        );
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0] * 1.04),
          scaleAxis(headAxes.y, skullRadii[1] * 1.03),
          scaleAxis(headAxes.z, skullRadii[2] * 1.04),
          [0, -0.42, 0.91],
          0.62,
          breed.cream,
        );
        // 额心深灰 V 字美人尖盖回前额，勾勒出经典“三把火”轮廓
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0] * 1.02),
          scaleAxis(headAxes.y, skullRadii[1] * 1.02),
          scaleAxis(headAxes.z, skullRadii[2] * 1.02),
          [0, 0.44, 0.9],
          0.24,
          breed.fur,
        );
      }
      if (pattern.brows) {
        // 哈士奇额头左右两把眉火
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0]),
          scaleAxis(headAxes.y, skullRadii[1]),
          scaleAxis(headAxes.z, skullRadii[2]),
          [0.27, 0.56, 0.78],
          0.13,
          breed.cream,
        );
        drawEllipsoidPatch(
          ctx,
          rig.head,
          scaleAxis(headAxes.x, skullRadii[0]),
          scaleAxis(headAxes.y, skullRadii[1]),
          scaleAxis(headAxes.z, skullRadii[2]),
          [-0.27, 0.56, 0.78],
          0.13,
          breed.cream,
        );
      }
      if (pattern.blaze) {
        // 窄长白通鼻线（柯基 / 哈士奇中间火苗 / 边牧额头白线）
        const sections = pattern.huskyMask
          ? [
              [0.04, 0.13],
              [0.24, 0.11],
              [0.54, 0.1],
              [0.68, 0.08],
            ]
          : [
              [0.02, 0.14],
              [0.22, 0.13],
              [0.42, 0.11],
              [0.58, 0.09],
            ];
        for (const [elevation, angularRadius] of sections) {
          drawEllipsoidPatch(
            ctx,
            rig.head,
            scaleAxis(headAxes.x, skullRadii[0]),
            scaleAxis(headAxes.y, skullRadii[1]),
            scaleAxis(headAxes.z, skullRadii[2]),
            [0, sin(elevation), cos(elevation)],
            angularRadius,
            breed.cream,
          );
        }
      }
    };

    // 4. 吻部 + 下颌 + 口腔 + 晃动吐舌 + 立体黑鼻头
    const muzzleColor = pattern.softMuzzle ? "#F4D594" : breed.cream;

    // 嘴根、嘴尖和鼻头共用头部局部坐标。修改吻部形状后要检查张嘴和侧脸时的重叠顺序。
    const drawMuzzleGroup = () => {
      const muzzleShapes = breed.muzzle
        .slice(1)
        .map((muzzleSection) => projectHeadEllipsoid(rig, muzzleSection, 0.7));
      const noseHull = [projectHeadEllipsoid(rig, breed.nose, 0.2)];
      const jawSpec = open > 0.04 ? computeJawShape(pose, breed) : null;
      const drawMouthAndTongue = () => {
        if (!jawSpec) return;
        fillHullChain(ctx, muzzleColor, [
          projectHeadEllipsoid(rig, breed.muzzle[1], 0.5),
          projectHeadEllipsoid(rig, jawSpec, 0.6),
        ]);
        const mouthSpec = [
          {
            x: 0,
            y: -9.0,
            z: 17.5,
            radii: [5.4, 1.8, 2.8],
          },
          {
            x: 0,
            y: -9.2,
            z: 25.2,
            radii: [6.4, 2.6, 4.6],
          },
          {
            x: 0,
            y: jawSpec.y + 2.5,
            z: jawSpec.z + 0.2,
            radii: [5.4, 1.8, 3.6],
          },
        ];
        fillHullChain(
          ctx,
          COLORS.mouth,
          mouthSpec.map((section) => projectHeadEllipsoid(rig, section, 0.2)),
        );
        if (open > 0.15) {
          const tongue = computeTongueShapes(pose, breed, jawSpec, timeSec);
          fillHullChain(
            ctx,
            COLORS.tongue,
            tongue.map((section) => projectHeadEllipsoid(rig, section, 0.2)),
          );
        }
      };
      if (headFacing < -0.1) {
        fillHullChain(ctx, COLORS.nose, noseHull);
        drawMouthAndTongue();
        fillHullChain(ctx, muzzleColor, muzzleShapes);
      } else {
        drawMouthAndTongue();
        fillHullChain(ctx, muzzleColor, muzzleShapes);
        fillHullChain(ctx, COLORS.nose, noseHull);
        if (headFacing > 0.25) {
          const nosePoint = project(
            rig.headToWorld(breed.nose.x - 1.0, breed.nose.y + 1.2, breed.nose.z + 2.0),
          );
          ctx.fillStyle = "rgba(255,255,255,0.28)";
          ctx.beginPath();
          ctx.ellipse(nosePoint.x, nosePoint.y, 1.7, 1.0, -0.3, 0, fullTurn);
          ctx.fill();
        }
      }
    };
    const fixMuzzleOcclusion = () => {
      const points = breed.muzzle
        .slice(1)
        .concat(breed.nose)
        .map((muzzleSection) => {
          const projectedPoint = project(
            rig.headToWorld(muzzleSection.x, muzzleSection.y, muzzleSection.z),
          );
          projectedPoint.depth += muzzleSection.radii[2] * 0.55;
          return projectedPoint;
        });
      restoreFrontParts(ctx, rig, breed, points, allBlockers);
    };

    // 5. 双耳分层涂装（垂耳 / 立耳内耳 / 边牧折耳）
    const ears = [
      {
        side: 1,
        sections: rig.leftEarSections,
      },
      {
        side: -1,
        sections: rig.rightEarSections,
      },
    ]
      .map((ear) => {
        const mid = ear.sections[ear.sections.length >> 1];
        return {
          ...ear,
          depth: project(rig.headToWorld(mid.x, mid.y, mid.z)).depth,
        };
      })
      .sort((a, b) => a.depth - b.depth);
    const headDepth = project(rig.head).depth;
    const paintEar = (ear) => {
      if (breed.earType === "floppy") {
        fillHullChain(
          ctx,
          breed.earColor,
          ear.sections.map((section) => projectHeadEllipsoid(rig, section, 0.55)),
        );
        const points = ear.sections
          .filter((_, i) => i % 2 === 0)
          .map((section) => {
            const projectedPoint = project(rig.headToWorld(section.x, section.y, section.z));
            projectedPoint.depth += 2;
            return projectedPoint;
          });
        restoreFrontParts(ctx, rig, breed, points, allBlockers);
      } else if (breed.earType === "upright" && breed.innerEar) {
        const earFacing = headAxes.z.y * sinElevation + headAxes.z.z * cosElevation;
        const innerAlpha = smoothStep(earFacing / breed.headScale, 0.12, 0.45);
        if (innerAlpha > 0.02) {
          const inner = ear.sections.slice(1, ear.sections.length - 1).map((section) => ({
            ...section,
            z: section.z + section.halfDepth * 0.55,
            halfWidth: section.halfWidth * 0.54,
            halfHeight: section.halfHeight * 0.75,
            halfDepth: section.halfDepth * 0.4,
          }));
          ctx.save();
          ctx.globalAlpha *= innerAlpha;
          fillHullChain(
            ctx,
            breed.innerEar,
            inner.map((section) => projectHeadEllipsoid(rig, section, 0.1)),
          );
          ctx.restore();
        }
      } else if (breed.earType === "tipped") {
        // 边牧折耳：下半段直立耳内侧微露浅灰，上半段折下来的黑耳尖覆盖在前方
        const earFacing = headAxes.z.y * sinElevation + headAxes.z.z * cosElevation;
        const innerAlpha = smoothStep(earFacing / breed.headScale, 0.15, 0.5);
        if (innerAlpha > 0.02 && breed.innerEar) {
          const lower = ear.sections.slice(4, ear.sections.length - 1).map((section) => ({
            ...section,
            z: section.z + section.halfDepth * 0.45,
            halfWidth: section.halfWidth * 0.5,
            halfHeight: section.halfHeight * 0.7,
            halfDepth: section.halfDepth * 0.4,
          }));
          ctx.save();
          ctx.globalAlpha *= innerAlpha * 0.75;
          fillHullChain(
            ctx,
            breed.innerEar,
            lower.map((section) => projectHeadEllipsoid(rig, section, 0.1)),
          );
          ctx.restore();
        }
        // 折耳上半截盖回深黑，立体折叠感更清晰
        fillHullChain(
          ctx,
          breed.earColor,
          ear.sections.slice(0, 4).map((section) => projectHeadEllipsoid(rig, section, 0.35)),
        );
      }
    };
    if (headFacing < 0) drawMuzzleGroup();
    for (const ear of ears) if (ear.depth < headDepth) paintEar(ear);
    if (headFacing < 0) {
      fillHullChain(ctx, breed.fur, [
        projectHeadEllipsoid(
          rig,
          {
            x: 0,
            y: 0,
            z: 0,
            radii: skullRadii,
          },
          0,
          0.99,
        ),
      ]);
    } else {
      drawFaceMarks();
      drawMuzzleGroup();
    }
    fixMuzzleOcclusion();
    for (const ear of ears) if (ear.depth >= headDepth) paintEar(ear);
    if (tailInFrontOfHead) drawTailTip();
  }

  // 第 6 层：3D 球面贴花眼睛（支持哈士奇冰蓝虹膜 / 边牧琥珀眼 / 柯基金毛温柔黑瞳）

  // lookX 和 lookY 偏移眼睛位置，open 控制眼睑开合，happy 将上下眼睑收拢成笑眼。
  function drawEyes(ctx, rig, pose, breed, viewScale) {
    const eyes = pose.eyes,
      open = clamp(eyes.open, 0, 1.2),
      happy = clamp(eyes.happy || 0, 0, 1);
    const minWidth = 0.95 / max(1, viewScale);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const baseAlpha = ctx.globalAlpha;
    for (const side of [1, -1]) {
      const decal = makeSkullDecal(
        rig,
        breed,
        side * breed.eyeAzimuth + clamp(eyes.lookX || 0, -1, 1) * 0.09,
        breed.eyeElevation + clamp(eyes.lookY || 0, -1, 1) * 0.08,
      );
      const visibility = smoothStep(decal(0, 0).facing, 0.08, 0.26);
      if (visibility <= 0) continue;
      ctx.globalAlpha = baseAlpha * visibility;
      const closed = max(happy, 1 - smoothStep(open, 0.3, 0.55));
      const points = [],
        sampleCount = 28,
        openness = min(open, 1);
      let upperLidCurve =
        openness > 0.12 ? mix(0.3, 1, (openness - 0.12) / 0.88) : mix(-0.5, 0.3, openness / 0.12);
      let lowerLidCurve = mix(-0.5, -1, min(1, openness / 0.3));
      upperLidCurve = mix(upperLidCurve, 0.62, happy);
      lowerLidCurve = mix(lowerLidCurve, 0.62, happy);
      const verticalOffset = mix(mix(1.2, 0, openness), -2.0, happy),
        eyeRadius = breed.eyeRadius;
      for (let i = 0; i < sampleCount; i++) {
        const angle = (i / sampleCount) * fullTurn,
          sinAngle = sin(angle);
        points.push(
          decal(
            cos(angle) * eyeRadius * mix(1, 1.05, max(happy, 1 - openness)),
            verticalOffset +
              eyeRadius * (sinAngle > 0 ? upperLidCurve * sinAngle : -lowerLidCurve * sinAngle),
          ),
        );
      }
      const visiblePoints = points.filter((point) => point.ok);
      if (visiblePoints.length < 2) continue;
      if (closed <= 0.5 && visiblePoints.length > 5) {
        if (breed.iris) {
          // 哈士奇冰蓝虹膜 / 边牧琥珀虹膜 + 内圈乌黑瞳孔
          ctx.fillStyle = breed.iris;
          ctx.beginPath();
          visiblePoints.forEach((point, i) =>
            i ? ctx.lineTo(point.u, point.v) : ctx.moveTo(point.u, point.v),
          );
          ctx.closePath();
          ctx.fill();
          const pupilPoints = [];
          const pupilRadius = eyeRadius * 0.56;
          for (let i = 0; i < 20; i++) {
            const angle = (i / 20) * fullTurn,
              sinAngle = sin(angle);
            const samplePoint = decal(
              cos(angle) * pupilRadius,
              verticalOffset +
                pupilRadius * (sinAngle > 0 ? upperLidCurve * sinAngle : -lowerLidCurve * sinAngle),
            );
            if (samplePoint.ok) pupilPoints.push(samplePoint);
          }
          if (pupilPoints.length > 4) {
            ctx.fillStyle = breed.pupil;
            ctx.beginPath();
            pupilPoints.forEach((point, i) =>
              i ? ctx.lineTo(point.u, point.v) : ctx.moveTo(point.u, point.v),
            );
            ctx.closePath();
            ctx.fill();
          }
        } else {
          ctx.fillStyle = breed.pupil;
          ctx.beginPath();
          visiblePoints.forEach((point, i) =>
            i ? ctx.lineTo(point.u, point.v) : ctx.moveTo(point.u, point.v),
          );
          ctx.closePath();
          ctx.fill();
        }
        const shine = decal(side * 1.4, 1.6);
        if (shine.ok) {
          ctx.fillStyle = "#FFFFFF";
          ctx.beginPath();
          ctx.arc(shine.u, shine.v, 1.4, 0, fullTurn);
          ctx.fill();
        }
      }
      const averageFacing =
        visiblePoints.reduce((s, point) => s + point.facing, 0) / visiblePoints.length;
      ctx.strokeStyle = closed > 0.5 ? breed.lid : breed.eye;
      ctx.lineWidth = max(
        minWidth,
        (breed.iris ? 1.55 : 1.45) *
          mix(1, 1.15, happy) *
          (0.45 + 0.55 * clamp(averageFacing * 1.15, 0, 1)),
      );
      ctx.beginPath();
      if (visiblePoints.length === sampleCount) {
        points.forEach((point, i) =>
          i ? ctx.lineTo(point.u, point.v) : ctx.moveTo(point.u, point.v),
        );
        ctx.closePath();
      } else {
        let on = false;
        for (const point of points) {
          if (point.ok) {
            on ? ctx.lineTo(point.u, point.v) : ctx.moveTo(point.u, point.v);
            on = true;
          } else on = false;
        }
      }
      ctx.stroke();
    }
    ctx.globalAlpha = baseAlpha;
  }

  // 比较部位边缘与后方表面的深度差，只在有重叠的位置画内描线。沿轮廓平滑权重，减少转身时的断线。
  function drawSelfOcclusionRim(ctx, rig, breed, viewScale) {
    const strokeWidth = max(0.85, 1.1 / max(1, viewScale));
    ctx.fillStyle = breed.rim;
    ctx.beginPath();
    for (const chain of partChains) {
      if (!chain.rim) continue;
      const rimType = chain.rim,
        selfBit = 1 << chain.part;
      const mask =
        rimType === 1
          ? selfBit
          : rimType === 2
            ? selfBit | (1 << PART_LEFT_EAR) | (1 << PART_RIGHT_EAR)
            : selfBit | (1 << PART_SKULL);
      const depthLow = rimType === 3 ? 3.5 : rimType === 2 ? 0.8 : 0.6;
      const depthHigh = rimType === 3 ? 12.0 : rimType === 2 ? 5.0 : 3.6;
      const earTip =
        rimType === 3 && breed.earType === "upright"
          ? project(chain.part === PART_LEFT_EAR ? rig.leftEarTip : rig.rightEarTip)
          : null;
      for (const contour of extractContours(
        partFields[chain.part],
        0,
        2,
        getPartBounds(chain.part),
      )) {
        const pointCount = contour.length / 2;
        let rimWeights = new Float32Array(pointCount),
          nx = new Float32Array(pointCount),
          ny = new Float32Array(pointCount),
          any = false;
        for (let i = 0; i < pointCount; i++) {
          const i0 = (i - 2 + pointCount) % pointCount,
            i1 = (i + 2) % pointCount;
          const dx = contour[i1 * 2] - contour[i0 * 2],
            dy = contour[i1 * 2 + 1] - contour[i0 * 2 + 1],
            directionLength = hypot(dx, dy) || 1;
          nx[i] = dy / directionLength;
          ny[i] = -dx / directionLength;
          const unitX = contour[i * 2],
            unitY = contour[i * 2 + 1];
          let localDepth = 0,
            weightSum = 0;
          for (let k = chain.firstIndex; k <= chain.lastIndex; k++) {
            const ox = unitX - screenCenterX[k],
              oy = unitY - screenCenterY[k],
              distance = sqrt(ox * ox + oy * oy) - averageRadius[k];
            if (distance > 12) continue;
            const kernelWeight = distance > 0 ? Math.exp(-distance / 1.5) : 1;
            localDepth +=
              kernelWeight * (centerDepth[k] + depthSlopeX[k] * ox + depthSlopeY[k] * oy);
            weightSum += kernelWeight;
          }
          if (weightSum < 1e-8) continue;
          localDepth /= weightSum;
          const backgroundDepth = depthAt(unitX + nx[i] * 0.6, unitY + ny[i] * 0.6, mask);
          const gx = clamp(Math.round((unitX - gridOriginX) / gridSpacing), 0, gridWidth - 1),
            gy = clamp(Math.round((unitY - gridOriginY) / gridSpacing), 0, gridHeight - 1);
          const insideBody = -silhouetteField[gy * gridWidth + gx];
          if (backgroundDepth > -1e8 && backgroundDepth < localDepth + 0.4) {
            const tipFade = earTip
              ? 1 - smoothStep(hypot(unitX - earTip.x, unitY - earTip.y), 7, 15)
              : 1;
            rimWeights[i] =
              smoothStep(localDepth - backgroundDepth, depthLow, depthHigh) *
              smoothStep(insideBody, 0.8, 2.6) *
              tipFade;
            if (rimWeights[i] > 0) any = true;
          }
        }
        if (!any) continue;
        const filterRadius = max(1, Math.round(2.4 / gridSpacing));
        const morph = (filterWeights) => {
          const filteredWeights = new Float32Array(pointCount);
          for (let i = 0; i < pointCount; i++) {
            let v = rimWeights[i];
            for (let k = -filterRadius; k <= filterRadius; k++)
              v = filterWeights(v, rimWeights[(i + k + pointCount) % pointCount]);
            filteredWeights[i] = v;
          }
          rimWeights = filteredWeights;
        };
        morph(max);
        morph(min);
        morph(min);
        morph(max);
        for (let pass = 0; pass < 2; pass++) {
          const filteredWeights = new Float32Array(pointCount);
          for (let i = 0; i < pointCount; i++) {
            let sum = 0;
            for (let k = -filterRadius; k <= filterRadius; k++)
              sum += rimWeights[(i + k + pointCount) % pointCount];
            filteredWeights[i] = sum / (2 * filterRadius + 1);
          }
          rimWeights = filteredWeights;
        }
        let offset = 0;
        while (offset < pointCount && rimWeights[offset] > 0.04) offset++;
        if (offset === pointCount) offset = 0;
        for (let i = 0; i < pointCount;) {
          if (rimWeights[(offset + i) % pointCount] <= 0.04) {
            i++;
            continue;
          }
          let j = i,
            arcLength = 0,
            peak = 0;
          while (j < pointCount && rimWeights[(offset + j) % pointCount] > 0.04) {
            const a = (offset + j) % pointCount,
              b = (a + 1) % pointCount;
            arcLength += hypot(
              contour[b * 2] - contour[a * 2],
              contour[b * 2 + 1] - contour[a * 2 + 1],
            );
            peak = max(peak, rimWeights[a]);
            j++;
          }
          if (arcLength > 8 && peak > 0.42) {
            for (let k = i; k < j; k++) {
              const id = (offset + k) % pointCount;
              k === i
                ? ctx.moveTo(contour[id * 2], contour[id * 2 + 1])
                : ctx.lineTo(contour[id * 2], contour[id * 2 + 1]);
            }
            for (let k = j - 1; k >= i; k--) {
              const id = (offset + k) % pointCount,
                lineThickness = rimWeights[id] * strokeWidth;
              ctx.lineTo(
                contour[id * 2] - nx[id] * lineThickness,
                contour[id * 2 + 1] - ny[id] * lineThickness,
              );
            }
            ctx.closePath();
          }
          i = j;
        }
      }
    }
    ctx.fill();
  }

  // 叫声字形按字符查找。每项先写字宽，再写笔画折线。修改 breed.word 时要补齐对应字符。
  const GLYPHS = {
    W: [
      11.5,
      [
        [0, 0],
        [2.6, 10],
        [5.8, 2.8],
        [8.8, 9.8],
        [11.6, -0.3],
      ],
    ],
    O: [
      9.0,
      [
        [5.0, 0],
        [1.4, 1.0],
        [0, 5.0],
        [1.6, 9.2],
        [5.0, 10.0],
        [8.4, 8.2],
        [9.0, 4.2],
        [7.2, 0.7],
        [4.2, 0.1],
      ],
    ],
    F: [
      6.4,
      [
        [6.4, 0],
        [0.4, 0.2],
        [0.1, 10.2],
      ],
      [
        [0, 5.1],
        [5.0, 4.7],
      ],
    ],
    A: [
      8.4,
      [
        [0, 10.2],
        [4.3, -0.2],
        [8.5, 10.0],
      ],
      [
        [1.8, 6.7],
        [6.8, 6.3],
      ],
    ],
    R: [
      7.0,
      [
        [0.3, 10.2],
        [0.2, 0.1],
      ],
      [
        [0, 0.3],
        [4.4, -0.1],
        [6.3, 2.3],
        [4.2, 5.0],
        [0.4, 5.4],
      ],
      [
        [2.8, 5.3],
        [6.9, 10.1],
      ],
    ],
    "!": [
      1.6,
      [
        [0.9, -0.6],
        [0.5, 6.4],
      ],
      [
        [0.3, 9.6],
        [0.6, 10.0],
      ],
    ],
  };
  function drawStickerPath(ctx, drawPath, fillColor, strokeColor, lineWidth) {
    ctx.lineJoin = ctx.lineCap = "round";
    ctx.strokeStyle = COLORS.sticker;
    ctx.lineWidth = (strokeColor ? lineWidth : 0) + 2.8;
    drawPath();
    ctx.stroke();
    if (fillColor) {
      ctx.fillStyle = fillColor;
      drawPath();
      ctx.fill();
    }
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      drawPath();
      ctx.stroke();
    }
  }

  // 睡眠、爱心、拍爪和叫声共用动作相位。特效跟随已投影的头部或前爪，不参与身体轮廓裁剪。
  function drawPoseEffects(ctx, rig, pose, breed) {
    const fx = pose.fx,
      head2d = project(rig.head),
      phase = (((fx.phase || 0) % 1) + 1) % 1;
    ctx.save();
    if (fx.zzz > 0.01) {
      for (let i = 0; i < 3; i++) {
        const u = (phase + i / 3) % 1,
          opacity = smoothStep(u, 0, 0.18) * (1 - smoothStep(u, 0.72, 1)) * fx.zzz;
        if (opacity < 0.02) continue;
        const size = mix(2.6, 5.6, u);
        ctx.globalAlpha = opacity;
        ctx.save();
        ctx.translate(head2d.x + 18 + u * 18 + sin(u * 7) * 2.2, head2d.y - 20 - u * 30);
        ctx.rotate(-0.14 + 0.1 * sin(u * 6));
        drawStickerPath(
          ctx,
          () => {
            ctx.beginPath();
            ctx.moveTo(-size * 0.8, -size);
            ctx.lineTo(size * 0.8, -size);
            ctx.lineTo(-size * 0.8, size);
            ctx.lineTo(size * 0.8, size);
          },
          null,
          "#3a3a3a",
          mix(1.5, 2.2, u),
        );
        ctx.restore();
      }
    }
    if (fx.hearts > 0.01) {
      for (let i = 0; i < 3; i++) {
        const u = (phase + i / 3) % 1,
          opacity = smoothStep(u, 0, 0.15) * (1 - smoothStep(u, 0.7, 1)) * fx.hearts;
        if (opacity < 0.02) continue;
        const side = i === 1 ? -1 : 1,
          size = mix(2.6, 4.6, smoothStep(u, 0, 0.5));
        ctx.globalAlpha = opacity;
        ctx.save();
        ctx.translate(
          head2d.x + side * (24 + 9 * u + 2.5 * sin(u * 9 + i)),
          head2d.y - 16 - u * 30,
        );
        ctx.rotate(0.15 * sin(u * 8 + i));
        ctx.scale(size, size);
        const path = () => {
          ctx.beginPath();
          ctx.moveTo(0, 1);
          ctx.bezierCurveTo(-1.5, -0.05, -1.15, -1.15, -0.5, -1.05);
          ctx.bezierCurveTo(-0.2, -1, 0, -0.75, 0, -0.5);
          ctx.bezierCurveTo(0, -0.75, 0.2, -1, 0.5, -1.05);
          ctx.bezierCurveTo(1.15, -1.15, 1.5, -0.05, 0, 1);
          ctx.closePath();
        };
        ctx.lineJoin = "round";
        ctx.strokeStyle = COLORS.sticker;
        ctx.lineWidth = 2.6 / size;
        path();
        ctx.stroke();
        ctx.fillStyle = COLORS.amber;
        path();
        ctx.fill();
        ctx.restore();
      }
    }
    if (fx.impactL > 0.01) {
      const frontFoot = rig.legs.legFL.foot,
        forward = rig.rootFrame.transformDirection(vector3(0, 0, 1)),
        startAngle = atan2(forward.x, forward.z);
      const innerRadius = 11 + (1 - fx.impactL) * 7,
        rayLength = 3 + 5 * fx.impactL;
      ctx.globalAlpha = clamp(fx.impactL * 1.8, 0, 1);
      ctx.lineCap = "round";
      for (const pass of [0, 1]) {
        ctx.beginPath();
        for (let d = -2; d <= 2; d++) {
          const angle = startAngle + d * 0.62,
            k = d & 1 ? 0.62 : 1;
          ctx.moveTo(
            frontFoot.x + sin(angle) * innerRadius,
            (frontFoot.z + cos(angle) * innerRadius) * sinElevation - pose.root.y * cosElevation,
          );
          ctx.lineTo(
            frontFoot.x + sin(angle) * (innerRadius + rayLength * k),
            (frontFoot.z + cos(angle) * (innerRadius + rayLength * k)) * sinElevation -
              pose.root.y * cosElevation,
          );
        }
        ctx.strokeStyle = pass ? "#2b2b2b" : COLORS.sticker;
        ctx.lineWidth = pass ? 2.0 : 4.4;
        ctx.stroke();
      }
    }
    if (fx.bark > 0.04) {
      const text = breed.word + "!",
        bubbleScale = mix(0.42, 1.0, smoothStep(fx.bark, 0.04, 0.45)),
        boil = (fx.boil || 0) * 19,
        gap = 2.6;
      const totalWidth = [...text].reduce(
        (acc, character) => acc + GLYPHS[character][0] + gap,
        -gap,
      );
      const radiusX = (totalWidth * 0.5 + 10) * bubbleScale,
        radiusY = 13 * bubbleScale;
      const faceSide = clamp((rig.headAxes.z.x / breed.headScale) * 1.4, -1, 1);
      const bubbleX = head2d.x + faceSide * 24,
        bubbleY = head2d.y - 54;
      const drawCloud = (centerX, centerY, halfWidth, halfHeight, seed, lineWidth) => {
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const angle = (i / 40) * fullTurn,
            wobble = 1 + 0.045 * (sin(2 * angle + seed) * 0.5 + sin(3 * angle + seed * 1.7) * 0.35);
          const cosAngle = cos(angle),
            sinAngle = sin(angle);
          const px =
            centerX + Math.sign(cosAngle) * Math.pow(abs(cosAngle), 0.88) * halfWidth * wobble;
          const py =
            centerY + Math.sign(sinAngle) * Math.pow(abs(sinAngle), 0.88) * halfHeight * wobble;
          i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      };
      ctx.globalAlpha = smoothStep(fx.bark, 0.04, 0.35);
      ctx.lineJoin = ctx.lineCap = "round";
      drawCloud(
        bubbleX - faceSide * 6 * bubbleScale,
        bubbleY + radiusY + 10 * bubbleScale,
        2.6 * bubbleScale,
        2.2 * bubbleScale,
        4.1 + boil,
        1.5 * bubbleScale,
      );
      drawCloud(
        bubbleX - faceSide * 2.5 * bubbleScale,
        bubbleY + radiusY + 4.4 * bubbleScale,
        4.2 * bubbleScale,
        3.2 * bubbleScale,
        1.3 + boil,
        1.8 * bubbleScale,
      );
      drawCloud(bubbleX, bubbleY, radiusX, radiusY, 0.6 + boil, 2.5 * bubbleScale);
      let cursor = bubbleX - totalWidth * 0.5 * bubbleScale;
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 2.2 * bubbleScale;
      for (let characterIndex = 0; characterIndex < text.length; characterIndex++) {
        const [glyphWidth, ...strokes] = GLYPHS[text[characterIndex]];
        const tilt =
            ((characterIndex % 2 ? 4 : -4) + sin(characterIndex * 7 + boil) * 2) * radiansPerDegree,
          cosTilt = cos(tilt),
          sinTilt = sin(tilt);
        for (const strokePoints of strokes) {
          ctx.beginPath();
          strokePoints.forEach(([x, y], pointIndex) => {
            const lx = (x - glyphWidth * 0.5) * bubbleScale,
              ly = (y - 5) * bubbleScale;
            const px = cursor + glyphWidth * 0.5 * bubbleScale + lx * cosTilt - ly * sinTilt,
              py = bubbleY + lx * sinTilt + ly * cosTilt;
            pointIndex === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
          });
          ctx.stroke();
        }
        cursor += (glyphWidth + gap) * bubbleScale;
      }
    }
    ctx.restore();
  }

  // 绘制顺序为阴影、白边、底色、裁剪后的花纹、眼睛、内描线和特效。调整白边宽度可改第一条等值线的 3.2。
  function renderDog(ctx, pose, breed, options) {
    const rig = solveDogSkeleton(pose, breed);
    buildBodyEllipsoids(rig, pose, breed, options.timeSec);
    buildSilhouetteField(rig, breed);
    ctx.save();
    ctx.translate(options.x, options.y);
    ctx.scale(options.scale, options.scale);
    drawShadow(ctx, pose);
    const outlineLoops = extractContours(silhouetteField, 3.2, 5);
    ctx.fillStyle = COLORS.sticker;
    traceSmoothLoops(ctx, outlineLoops);
    ctx.fill();
    const bodyLoops = extractContours(silhouetteField, 0, 1);
    ctx.fillStyle = breed.fur;
    traceSmoothLoops(ctx, bodyLoops);
    ctx.fill();
    ctx.save();
    ctx.clip();
    paintDogMarkings(ctx, rig, pose, breed, options.timeSec);
    ctx.restore();
    drawEyes(ctx, rig, pose, breed, options.scale);
    drawSelfOcclusionRim(ctx, rig, breed, options.scale);
    drawPoseEffects(ctx, rig, pose, breed);
    ctx.restore();
  }

  // 将桌面动作相对站姿的位移映射到 four_dogs 的骨架。趴下时淡出站高修正，
  // 保持四爪着地。只复制需要调整的关节，避免修改控制器用于下一帧插值的姿态。
  globalThis.drawFourDogs = function (ctx, source, { x = 0, y = 0, scale = 1, timeSec = 0 } = {}) {
    const breed = BREEDS[CatRig.coat];
    const standingWeight = smoothStep(source.pelvis.y, 12, 22);
    const adaptJoint = (joint, dy, dz) => ({
      ...joint,
      y: joint.y + (dy - breed.legs.standingDrop) * standingWeight,
      z: joint.z + dz * standingWeight,
    });
    const bodyExtension = 1 + breed.legs.bodyExtension;
    const tail = source.tail;

    // 通用站姿抬尾 35°、上卷 40°。只叠加犬种和通用值的差，趴下或垂尾时逐渐撤销修正。
    const raisedWeight = smoothStep(tail.lift, 0, 35 * radiansPerDegree);
    const pose = {
      ...source,
      pelvis: adaptJoint(source.pelvis, 2, -bodyExtension),
      chest: adaptJoint(source.chest, 1.5, bodyExtension),
      head: adaptJoint(source.head, 2, bodyExtension),
      tail: {
        ...tail,
        lift: tail.lift + raisedWeight * (breed.tail.lift - 35 * radiansPerDegree),
        curlUp: tail.curlUp + raisedWeight * (breed.tail.curlUp - 40 * radiansPerDegree),
      },
      fx: {
        ...source.fx,
        bark: source.fx.meow,
        impactL: max(source.fx.impactL, source.fx.impactR),
      },
    };
    renderDog(ctx, pose, breed, {
      x,
      y,
      scale,
      timeSec,
    });
  };
})();
