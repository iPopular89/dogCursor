// CatCursor contributors (MIT) · 详见项目根目录 LICENSE
// 姿态数据。每次 rest 都创建独立的身体、表情和特效参数，角度单位为弧度。左右以动物自身为准。
"use strict";
(function (host) {
  const DEG = Math.PI / 180;
  const rest = () => ({

    // 根节点控制整体朝向、翻滚和压扁。y 表示高度，z 是前后方向。
    root: {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      pitch: 0,
      roll: 0,
      pivotY: 0,
      squash: 1,
    },
    pelvis: {
      x: 0,
      y: 25,
      z: -15,
      roll: 0,
    },
    chest: {
      x: 0,
      y: 27,
      z: 13,
      roll: 0,
    },
    head: {
      x: 0,
      y: 50,
      z: 22,
      yaw: 0,
      pitch: 0,
      roll: 0,
    },
    earL: {
      pitch: 0,
      splay: 0,
    },
    earR: {
      pitch: 0,
      splay: 0,
    },

    // 四足的目标位置。F/B 表示前后，L/R 表示左右，屈膝位置由骨架解算。
    legFL: {
      x: 10,
      y: 0,
      z: 17,
      curl: 0,
    },
    legFR: {
      x: -10,
      y: 0,
      z: 17,
      curl: 0,
    },
    legBL: {
      x: 10,
      y: 0,
      z: -17,
      curl: 0,
    },
    legBR: {
      x: -10,
      y: 0,
      z: -17,
      curl: 0,
    },

    // lift 控制抬高，curlUp 控制上卷，side 和 curlSide 分别影响根部和弯曲方向。
    tail: {
      lift: 35 * DEG,
      side: 0,
      curlUp: 40 * DEG,
      curlSide: 0,
      wave: 0,
      phase: 0,
      ground: 1,
    },
    eyes: {
      open: 1,
      lookX: 0,
      lookY: 0,
      happy: 0,
      dizzy: 0,
      phase: 0,
    },
    mouth: {
      open: 0,
    },
    spinner: {
      alpha: 0,
      phase: 0,
    },
    shadow: {
      alpha: 1,
      scale: 1,
    },
    fx: {
      zzz: 0,
      hearts: 0,
      stars: 0,
      impactL: 0,
      impactR: 0,
      purr: 0,
      meow: 0,
      loud: 1,
      boil: 0,
      phase: 0,
    },
  });

  // 这些角度跨越 ±π 时沿短弧插值，避免转身时反向绕一圈。
  const wrappedAngles = new Set(["root.yaw", "root.roll", "root.pitch", "head.yaw", "tail.phase"]);

  // 原地覆盖指定部位。需要独立副本时用 make 创建新姿态。
  const merge = (target, patch) => {
    for (const part in patch) target[part] && Object.assign(target[part], patch[part]);
    return target;
  };
  const make = (patch) => merge(rest(), patch || {});
  const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
  const lerp = (from, to, amount) => {
    const result = {};
    for (const part in from) {
      result[part] = {};
      for (const field in from[part]) {
        const start = from[part][field];
        const end = to[part][field];
        result[part][field] = wrappedAngles.has(part + "." + field)
          ? start + wrap(end - start) * amount
          : start + (end - start) * amount;
      }
    }
    return result;
  };
  host.CatPose = {
    rest,
    make,
    merge,
    lerp,
    wrap,
    DEG,
  };
  typeof module !== "undefined" && (module.exports = host.CatPose);
})(typeof globalThis !== "undefined" ? globalThis : window);
