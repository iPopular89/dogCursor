// DogCursor Q 版小狗，移植自 four_dogs.html（3D 椭球 SDF + 解析 Z-Buffer + 严格 3D 深度分层涂装）。
// 桌面应用（desktop.js）与预览页（directions.html）共用 drawFourDogs。
(() => {
  'use strict';

  /* ============================================================================
   * 1. 基础 3D 向量与 22° 俯视正交投影（沿用 CatRig 相机系统）
   * ============================================================================ */
  const { sin, cos, sqrt, abs, min, max, hypot, atan2, asin, PI } = Math;
  const TAU = PI * 2;
  const DEG = PI / 180;
  const ELEV = 22 * DEG;
  const SIN_E = sin(ELEV);
  const COS_E = cos(ELEV);

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (x, e0, e1) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const wrapAngle = a => atan2(sin(a), cos(a));

  const V = (x, y, z) => ({ x, y, z });
  const add = (a, b, s = 1) => V(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
  const sub = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z);
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const len = a => hypot(a.x, a.y, a.z);
  const nrm = (a, fb = V(0, 0, 1)) => {
    const l = len(a);
    return l > 1e-6 ? V(a.x / l, a.y / l, a.z / l) : fb;
  };
  const lerpV = (a, b, t) => V(mix(a.x, b.x, t), mix(a.y, b.y, t), mix(a.z, b.z, t));
  const cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  const bezier = (a, b, c, t) => {
    const u = 1 - t, u2 = u * u, uv = 2 * u * t, t2 = t * t;
    return V(a.x * u2 + b.x * uv + c.x * t2, a.y * u2 + b.y * uv + c.y * t2, a.z * u2 + b.z * uv + c.z * t2);
  };
  const rotAxis = (v, axis, ang) => {
    const c = cos(ang), s = sin(ang), d = dot(v, axis) * (1 - c), cr = cross(axis, v);
    return V(v.x * c + cr.x * s + axis.x * d, v.y * c + cr.y * s + axis.y * d, v.z * c + cr.z * s + axis.z * d);
  };
  const project = p => ({
    x: p.x,
    y: p.z * SIN_E - p.y * COS_E,
    depth: p.z * COS_E + p.y * SIN_E
  });

  /* ============================================================================
   * 2. 四大犬种建模配置：柯基 / 哈士奇 / 金毛 / 边牧（完整沿用 four_dogs.html）
   * ============================================================================ */
  const COLORS = {
    sticker: '#F6F6F3',
    ink: '#1A130F',
    amber: '#F3B63F',
    tongue: '#F28B92',
    mouth: '#721A26',
    nose: '#171110',
    festiveRed: '#D62828',
    festiveRedHi: '#F03E36',
    festiveRedDark: '#961515',
    festiveGold: '#F7C948',
    festiveGoldHi: '#FFEC99',
    festiveGoldRim: '#B5740E'
  };

  const BREEDS = {
    corgi: {
      label: '柯基',
      tag: '短腿大耳 · 白屁屁',
      word: 'ARF',
      fur: '#DF923F',
      rim: '#934B10',
      earCol: '#DF923F',
      cream: '#FFF7EA',
      eye: '#FFF6E8',
      lid: '#331707',
      pupil: '#1A0C04',
      iris: null,
      innerEar: '#F5B2AC',
      earType: 'upright',
      earCfg: { tipX: 20.6, tipY: 45.8, tipZ: -1.4, H: 29.2, wMul: 1.25, thMul: 0.92, baseSplay: 0.25 },
      headScale: 0.87,
      headPull: 0.88,
      skull: [25.0, 20.2, 20.6],
      muzzle: [
        { x: 0, y: -6.0, z: 11.8, r: [12.0, 8.0, 8.5] },
        { x: 0, y: -6.4, z: 20.4, r: [9.4, 6.8, 7.2] },
        { x: 0, y: -6.6, z: 26.2, r: [7.4, 5.5, 5.5] }
      ],
      nose: { x: 0, y: -3.2, z: 30.6, r: [4.1, 3.1, 2.9] },
      jaw: { hy: -8.2, hz: 10.5, y: -1.8, z: 13.0, r: 6.4 },
      body: { pelvis: [16.0, 19.4], mid: [15.4, 19.2], chest: [16.6, 18.6], neck: [12.6, 14.0], front: [7.0, 6.0], back: [[9.2, 11.6], [7.3, 9.2]], paw: 4.8, foot: [4.4, 6.6, 5.0] },
      legs: { upper: 8.2, fore: 8.0, thigh: 8.8, shin: 8.4, low: 7.2, long: 6.2 },
      tail: { n: 6, len: 9.5, r0: 5.8, r1: 4.9, lift: 24 * DEG, curlUp: 24 * DEG, tipCream: true },
      eyeAz: 0.46, eyeEl: 0.21, eyeR: 5.2,
      pattern: { chestBib: true, neckCollar: false, socks: true, sockH: 0.36, cheekMask: true, huskyMask: false, brows: false, blaze: true, whiteRump: true }
    },
    husky: {
      label: '哈士奇',
      tag: '三把火 · 冰蓝眸',
      word: 'AWOO',
      fur: '#4A5360',
      rim: '#222831',
      earCol: '#3D4550',
      cream: '#F7F9FC',
      eye: '#26303B',
      lid: '#222831',
      pupil: '#10161F',
      iris: '#7EE0FF',
      innerEar: '#E2D4D2',
      earType: 'upright',
      earCfg: { tipX: 14.4, tipY: 42.6, tipZ: -2.0, H: 25.0, wMul: 0.94, thMul: 0.98, baseSplay: -0.04 },
      headScale: 0.86,
      headPull: 0.85,
      skull: [24.4, 20.4, 21.4],
      muzzle: [
        { x: 0, y: -6.2, z: 12.2, r: [11.8, 8.0, 8.8] },
        { x: 0, y: -6.6, z: 21.6, r: [9.2, 6.9, 7.6] },
        { x: 0, y: -6.8, z: 28.4, r: [7.4, 5.6, 5.8] }
      ],
      nose: { x: 0, y: -3.4, z: 32.8, r: [4.1, 3.1, 2.9] },
      jaw: { hy: -8.2, hz: 11.2, y: -1.9, z: 14.2, r: 6.5 },
      body: { pelvis: [14.4, 18.2], mid: [14.2, 18.4], chest: [16.0, 18.0], neck: [12.4, 14.0], front: [7.1, 6.1], back: [[8.6, 11.4], [7.0, 9.0]], paw: 4.9, foot: [4.4, 6.8, 5.0] },
      legs: { upper: 11.2, fore: 11.0, thigh: 12.0, shin: 11.4, low: 0, long: 0 },
      tail: { n: 12, len: 43, r0: 6.0, r1: 4.4, lift: 56 * DEG, curlUp: 112 * DEG, tipCream: true },
      eyeAz: 0.45, eyeEl: 0.22, eyeR: 5.3,
      pattern: { chestBib: true, neckCollar: false, socks: true, sockH: 0.52, cheekMask: false, huskyMask: true, brows: true, blaze: true, whiteRump: false }
    },
    golden: {
      label: '金毛',
      tag: '大垂耳 · 蓬松羽尾',
      word: 'WOOF',
      fur: '#E4AE50',
      rim: '#9A651A',
      earCol: '#C78A32',
      cream: '#FFF0C9',
      eye: '#FFF4D8',
      lid: '#3E2209',
      pupil: '#201106',
      iris: null,
      innerEar: null,
      earType: 'floppy',
      earCfg: { x: 18.8, y: 12.4, z: -2.6, len: 27.5, flare: 0.20, thick: [2.8, 3.8, 4.4, 4.1, 3.0], wide: [6.8, 8.8, 9.5, 8.8, 5.8] },
      headScale: 0.89,
      headPull: 0.85,
      skull: [25.6, 21.2, 21.2],
      muzzle: [
        { x: 0, y: -6.6, z: 11.8, r: [13.2, 8.6, 9.0] },
        { x: 0, y: -7.0, z: 21.2, r: [10.6, 7.6, 8.0] },
        { x: 0, y: -7.1, z: 28.0, r: [8.6, 6.4, 6.5] }
      ],
      nose: { x: 0, y: -3.2, z: 32.5, r: [4.5, 3.4, 3.1] },
      jaw: { hy: -8.6, hz: 11.4, y: -2.0, z: 14.4, r: 7.4 },
      body: { pelvis: [15.4, 19.2], mid: [15.2, 19.4], chest: [17.0, 18.8], neck: [13.4, 14.8], front: [7.6, 6.5], back: [[9.0, 12.0], [7.5, 9.6]], paw: 5.2, foot: [4.6, 7.1, 5.3] },
      legs: { upper: 11.0, fore: 10.8, thigh: 11.8, shin: 11.2, low: 0, long: 0 },
      tail: { n: 12, len: 44, r0: 6.2, r1: 4.2, lift: 42 * DEG, curlUp: 54 * DEG, tipCream: true },
      eyeAz: 0.45, eyeEl: 0.23, eyeR: 5.2,
      pattern: { chestBib: true, neckCollar: false, socks: true, sockH: 0.24, cheekMask: false, huskyMask: false, brows: false, blaze: false, whiteRump: false, softMuzzle: true }
    },
    collie: {
      label: '边牧',
      tag: '半立折耳 · 黑白七白',
      word: 'WOOF',
      fur: '#1E2228',
      rim: '#565F6D',
      earCol: '#1E2228',
      cream: '#F8F9FB',
      eye: '#EAB949',
      lid: '#EAB949',
      pupil: '#15100A',
      iris: '#E5AE3E',
      innerEar: '#49454A',
      earType: 'tipped',
      earCfg: { x: 14.8, y: 16.5, z: -1.8, len: 26.5, bendAt: 0.52 },
      headScale: 0.85,
      headPull: 0.86,
      skull: [24.0, 20.0, 21.2],
      muzzle: [
        { x: 0, y: -6.2, z: 12.0, r: [11.6, 7.8, 8.6] },
        { x: 0, y: -6.6, z: 21.2, r: [9.0, 6.6, 7.4] },
        { x: 0, y: -6.8, z: 27.8, r: [7.2, 5.4, 5.6] }
      ],
      nose: { x: 0, y: -3.4, z: 32.2, r: [4.0, 3.0, 2.8] },
      jaw: { hy: -8.2, hz: 11.0, y: -1.9, z: 13.8, r: 6.4 },
      body: { pelvis: [13.8, 17.6], mid: [13.4, 17.6], chest: [15.2, 17.2], neck: [11.8, 13.4], front: [6.9, 5.9], back: [[8.4, 11.2], [6.8, 8.8]], paw: 4.8, foot: [4.3, 6.7, 4.9] },
      legs: { upper: 11.2, fore: 11.0, thigh: 12.2, shin: 11.4, low: 0, long: 0 },
      tail: { n: 12, len: 43, r0: 5.8, r1: 4.0, lift: 36 * DEG, curlUp: 62 * DEG, tipCream: true },
      eyeAz: 0.45, eyeEl: 0.22, eyeR: 5.2,
      pattern: { chestBib: true, socks: true, sockH: 0.46, cheekMask: false, huskyMask: false, brows: false, blaze: true, whiteRump: false, tallBib: true }
    }
  };

  /* ============================================================================
   * 3. 3D 骨架、两连杆 IK 与三种耳朵几何（垂耳 / 立耳 / 边牧半折耳）
   * ============================================================================ */
  function makeRootFrame(root) {
    const sq = clamp(root.squash ?? 1, 0.4, 2);
    const kx = 1 / sqrt(sq);
    const pivotY = root.pivotY || 0;
    const cy = cos(root.yaw), sy = sin(root.yaw);
    const cp = cos(root.pitch), sp = sin(root.pitch);
    const cr = cos(root.roll), sr = sin(root.roll);
    const rot = (x, y, z) => {
      const x1 = x * cr - y * sr, y1 = x * sr + y * cr;
      const y2 = y1 * cp - z * sp, z2 = y1 * sp + z * cp;
      return V(x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy);
    };
    const frame = {
      lift: 0,
      dir: v => rot(v.x, v.y, v.z),
      vec: v => rot(v.x * kx, v.y * sq, v.z * kx),
      pt: v => {
        const r = rot(v.x * kx, v.y * sq - pivotY, v.z * kx);
        return V(r.x + root.x, r.y + pivotY + root.y + frame.lift, r.z + root.z);
      }
    };
    return frame;
  }

  function solveTwoBoneIK(hip, target, l1, l2, pole) {
    let diff = sub(target, hip);
    let dist = len(diff);
    const maxReach = (l1 + l2) * 0.985;
    let paw = target;
    if (dist > maxReach) {
      const stretch = min(dist / maxReach, 1.65);
      l1 *= stretch; l2 *= stretch;
      if (dist > maxReach * 1.65) {
        paw = add(hip, diff, (maxReach * 1.65) / dist);
        diff = sub(paw, hip);
        dist = maxReach * 1.65;
      }
    }
    const dir = nrm(diff, V(0, -1, 0));
    const d = max(dist, abs(l1 - l2) + 0.5);
    let bend = add(pole, dir, -dot(pole, dir));
    if (len(bend) < 0.05) bend = add(V(0, 1, 0), dir, -dir.y);
    bend = nrm(bend, V(0, 1, 0));
    const along = clamp((l1 * l1 - l2 * l2 + d * d) / (2 * d), -l1, l1);
    const perp = sqrt(max(0, l1 * l1 - along * along));
    return { knee: add(add(hip, dir, along), bend, perp), paw };
  }

  function headLocalGravity(pose) {
    let x = 0, y = -1, z = 0;
    const invRot = g => {
      let c = cos(g.yaw), s = sin(g.yaw), t;
      t = x * c - z * s; z = x * s + z * c; x = t;
      c = cos(g.pitch); s = sin(g.pitch);
      t = y * c + z * s; z = -y * s + z * c; y = t;
      c = cos(g.roll); s = sin(g.roll);
      t = x * c + y * s; y = -x * s + y * c; x = t;
    };
    invRot(pose.root); invRot(pose.head);
    return [x, y, z];
  }

  // 1) 金毛：重力垂耳
  function buildFloppyEar(side, earPose, breed, grav, floorLocal) {
    const cfg = breed.earCfg, sk = breed.skull, steps = 16;
    const splay = 1.45 * (earPose.splay || 0), pitch = 1.05 * (earPose.pitch || 0);
    let dx = grav[0] + side * (splay + cfg.flare);
    let dy = grav[1] - 0.22;
    let dz = clamp(grav[2], -0.8, 0.4) - pitch;
    const dl = hypot(dx, dy, dz) || 1;
    dx /= dl; dy /= dl; dz /= dl;

    const pts = [[side * cfg.x, cfg.y, cfg.z]];
    let x = pts[0][0], y = pts[0][1], z = pts[0][2];
    const floorLim = (floorLocal ?? 99) - 2.6;
    for (let i = 1; i <= steps; i++) {
      const blend = smooth(i / steps, 0, 0.45);
      let vx = side * 0.5 * (1 - blend) + dx * blend;
      let vy = -0.78 * (1 - blend) + dy * blend;
      let vz = dz * blend;
      let pen = x * grav[0] + y * grav[1] + z * grav[2] - floorLim;
      if (pen > -3) {
        const w = smooth(pen, -3, 0);
        const vn = max(0, vx * grav[0] + vy * grav[1] + vz * grav[2]) * w;
        vx += side * 0.35 * w - vn * grav[0]; vy -= vn * grav[1]; vz -= vn * grav[2];
      }
      const stepLen = cfg.len / steps / (hypot(vx, vy, vz) || 1);
      x += vx * stepLen; y += vy * stepLen; z += vz * stepLen;
      pen = x * grav[0] + y * grav[1] + z * grav[2] - floorLim;
      if (pen > 0) { x -= pen * grav[0]; y -= pen * grav[1]; z -= pen * grav[2]; }
      const ell = hypot(x / (sk[0] + 1.4), y / (sk[1] + 1.4), z / (sk[2] + 1.4));
      if (ell < 1) { x /= ell; y /= ell; z /= ell; }
      pts.push([x, y, z]);
    }
    for (let it = 0; it < 10; it++) {
      for (let i = 1; i < steps; i++) {
        pts[i] = [
          (pts[i - 1][0] + 2 * pts[i][0] + pts[i + 1][0]) * 0.25,
          (pts[i - 1][1] + 2 * pts[i][1] + pts[i + 1][1]) * 0.25,
          (pts[i - 1][2] + 2 * pts[i][2] + pts[i + 1][2]) * 0.25
        ];
      }
    }
    const out = [], outN = 8;
    for (let i = 0; i < outN; i++) {
      const u = 1 - i / (outN - 1);
      const idx = min(steps - 1, Math.floor(u * steps));
      const frac = u * steps - idx;
      const a = pts[idx], b = pts[idx + 1];
      const prev = pts[max(0, idx - 1)], next = pts[min(steps, idx + 2)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      const k = u * 4, ki = min(3, Math.floor(k));
      const sample = arr => mix(arr[ki], arr[ki + 1], smooth(k - ki, 0, 1));
      out.push({
        x: a[0] + (b[0] - a[0]) * frac, y: a[1] + (b[1] - a[1]) * frac, z: a[2] + (b[2] - a[2]) * frac,
        hw: sample(cfg.thick), hh: 3.6, th: sample(cfg.wide),
        a: asin(clamp(-tz, -0.96, 0.96)), b: atan2(tx, -ty)
      });
    }
    return out;
  }

  // 2) 柯基 & 哈士奇：直立耳
  function buildUprightEar(side, earPose, breed) {
    const cfg = breed.earCfg, out = [], n = 7;
    const profile = (d, s, p) => s * Math.pow(1 - Math.pow(1 - min(d / 34, 1), p), 0.86);
    for (let i = 0; i < n; i++) {
      const g = i / (n - 1);
      const d = cfg.H * (0.4 * g + 0.6 * g * g);
      const oW = (1 + profile(d, 10.6, 1.85)) * cfg.wMul;
      const iW = (1 + profile(d, 12.2, 1.55)) * cfg.wMul;
      const th = (1 + profile(d, 8.8, 1.5)) * cfg.thMul;
      const flex = smooth(-d, -34, -10);
      const gx = cfg.tipX + (oW - iW) * 0.5, gy = cfg.tipY - d, gz = cfg.tipZ + 0.06 * d;
      const px = 15, py = 13, pz = -2;
      const ha = -(earPose.pitch || 0) * flex;
      const hb = -((earPose.splay || 0) + (cfg.baseSplay || 0)) * flex;
      let x = gx - px, y = gy - py, z = gz - pz, t;
      t = y * cos(ha) - z * sin(ha); z = y * sin(ha) + z * cos(ha); y = t;
      t = x * cos(hb) - y * sin(hb); y = x * sin(hb) + y * cos(hb); x = t;
      out.push({
        x: side * (px + x), y: py + y, z: pz + z,
        hw: (oW + iW) * 0.5, hh: 1.2 + 0.03 * d, th,
        a: ha, b: side * hb
      });
    }
    return out;
  }

  // 3) 边牧：标志性半立折耳（下半段直立向上，上半段向前折弯微垂）
  function buildTippedEar(side, earPose, breed) {
    const cfg = breed.earCfg, steps = 12;
    const splay = clamp(earPose.splay || 0, -0.5, 0.8);
    const pitch = clamp(earPose.pitch || 0, -0.4, 1.0);
    const pts = [[side * cfg.x, cfg.y, cfg.z]];
    let x = pts[0][0], y = pts[0][1], z = pts[0][2];
    const segL = cfg.len / steps;

    for (let i = 1; i <= steps; i++) {
      const u = i / steps;
      const bend = smooth(u, cfg.bendAt - 0.14, cfg.bendAt + 0.24);
      // 下半段挺立微外展；上半段向前微下垂（奔跑时往后略收）
      let vx = side * mix(0.36 + splay * 0.35, 0.52 + splay * 0.45, bend);
      let vy = mix(0.92, -0.44, bend);
      let vz = mix(0.08 - pitch * 0.45, 0.78 - pitch * 0.55, bend);
      const vl = hypot(vx, vy, vz) || 1;
      x += (vx / vl) * segL;
      y += (vy / vl) * segL;
      z += (vz / vl) * segL;
      pts.push([x, y, z]);
    }
    const out = [], outN = 8;
    for (let i = 0; i < outN; i++) {
      const u = 1 - i / (outN - 1); // 0 = 耳尖，outN-1 = 耳根（与其余耳朵约定一致）
      const idx = min(steps - 1, Math.floor(u * steps));
      const frac = u * steps - idx;
      const a = pts[idx], b = pts[idx + 1];
      const prev = pts[max(0, idx - 1)], next = pts[min(steps, idx + 2)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tl = hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      const width = mix(10.6, 2.2, Math.pow(u, 1.15));
      const thick = mix(5.2, 1.7, u);
      out.push({
        x: a[0] + (b[0] - a[0]) * frac,
        y: a[1] + (b[1] - a[1]) * frac,
        z: a[2] + (b[2] - a[2]) * frac,
        hw: width, hh: 2.6, th: thick,
        a: asin(clamp(-tz, -0.95, 0.95)),
        b: atan2(tx, ty) * 0.45
      });
    }
    return out;
  }

  function solveRig(pose, breed) {
    const F = makeRootFrame(pose.root);
    const pel = V(pose.pelvis.x, pose.pelvis.y, pose.pelvis.z);
    const ch = V(pose.chest.x, pose.chest.y, pose.chest.z);
    const spineVec = sub(ch, pel);
    const spineDir = nrm(spineVec);
    const spineLen = len(spineVec);
    const upFactor = smooth(spineDir.y, 0.05, 0.85);
    const fwd = nrm(V(spineVec.x, 0, max(spineVec.z, -6) + 9 + 6 * upFactor));
    const sideV = V(fwd.z, 0, -fwd.x);

    const mountHip = (center, side, sx, sy, sz, roll) => {
      const cr = cos(roll), sr = sin(roll), u = side * sx, v = -sy;
      return add(add(V(center.x, center.y + u * sr + v * cr, center.z), sideV, u * cr - v * sr), fwd, sz);
    };

    let back = V(-fwd.x * upFactor, 1 - upFactor, -fwd.z * upFactor);
    back = nrm(add(back, spineDir, -dot(back, spineDir)), V(0, 1, 0));
    const arch = clamp(1.4 + (28 - spineLen) * 0.34, -2, 7);
    const mid = add(lerpV(pel, ch, 0.5), back, arch);
    const minY = min(F.pt(pel).y - pose.root.y, F.pt(ch).y - pose.root.y);
    F.lift = max(0, 7.5 - minY);

    const H = pose.head;
    const cy = cos(H.yaw), sy = sin(H.yaw), cp = cos(H.pitch), sp = sin(H.pitch), cr = cos(H.roll), sr = sin(H.roll);
    const rotH = (x, y, z) => {
      const x1 = x * cr - y * sr, y1 = x * sr + y * cr;
      const y2 = y1 * cp - z * sp, z2 = y1 * sp + z * cp;
      return V(x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy);
    };
    const hs = breed.headScale;
    const hx = F.vec(rotH(hs, 0, 0)), hy = F.vec(rotH(0, hs, 0)), hz = F.vec(rotH(0, 0, hs));
    const headPos = F.pt(lerpV(ch, V(H.x, H.y, H.z), breed.headPull));
    const sk = breed.skull;
    const skullHalfY = hypot(hx.y * sk[0], hy.y * sk[1], hz.y * sk[2]);
    headPos.y += max(0, skullHalfY - (headPos.y - pose.root.y));
    const hp = (x, y, z) => V(
      headPos.x + hx.x * x + hy.x * y + hz.x * z,
      headPos.y + hx.y * x + hy.y * y + hz.y * z,
      headPos.z + hx.z * x + hy.z * y + hz.z * z
    );

    const legs = {};
    const solveLeg = (name, side, isFront, lp) => {
      const hipLocal = isFront
        ? mountHip(ch, side, 8.6, 5 + upFactor, 1 + 9 * upFactor, pose.chest.roll || 0)
        : mountHip(pel, side, 9.0 + 2 * upFactor, 5 - 3.8 * upFactor, 2.5 * upFactor, pose.pelvis.roll || 0);
      const liftW = smooth(lp.y, 4, 16), curl = clamp(lp.curl || 0, 0, 1);
      const footFwd0 = nrm(add(V(0.1 * side, 0, 1), fwd, 0.6));
      const target = V(lp.x, lp.y + 4.5, lp.z);
      const toT = nrm(sub(target, hipLocal), V(0, -1, 0));
      const cVec = cross(toT, sideV);
      const sign = isFront ? -1 : 1;
      const pole = add(add(V(cVec.x * sign, cVec.y * sign, cVec.z * sign), isFront ? V(0, 1, 0) : fwd, 0.65 * sign * Math.pow(dot(toT, sideV), 2)), sideV, 0.25 * side);
      const ik = isFront
        ? solveTwoBoneIK(hipLocal, target, breed.legs.upper, breed.legs.fore, pole)
        : solveTwoBoneIK(hipLocal, target, breed.legs.thigh, breed.legs.shin, pole);
      const shinDir = nrm(add(nrm(sub(ik.paw, ik.knee), V(0, -1, 0)), fwd, isFront ? 0.85 : 0));
      let fDir = nrm(lerpV(footFwd0, shinDir, liftW * 0.8), footFwd0);
      fDir = nrm(lerpV(fDir, V(0, -1, -0.25), curl * 0.75), footFwd0);
      const footLocal = add(ik.paw, fDir, 1.8);
      footLocal.y -= 0.2;
      legs[name] = { hip: F.pt(hipLocal), knee: F.pt(ik.knee), paw: F.pt(ik.paw), foot: F.pt(footLocal), dir: fDir, side, front: isFront };
    };
    solveLeg('legFL', 1, true, pose.legFL);
    solveLeg('legFR', -1, true, pose.legFR);
    solveLeg('legBL', 1, false, pose.legBL);
    solveLeg('legBR', -1, false, pose.legBR);

    const T = pose.tail, tN = breed.tail.n, segLen = breed.tail.len / tN;
    const tailR = i => mix(breed.tail.r0, breed.tail.r1, Math.pow(i / tN, 0.9));
    let tDir = V(-fwd.x * cos(T.lift), sin(T.lift), -fwd.z * cos(T.lift));
    let tUp = V(fwd.x * sin(T.lift), cos(T.lift), fwd.z * sin(T.lift));
    tDir = F.dir(rotAxis(tDir, V(0, 1, 0), -T.side));
    tUp = F.dir(rotAxis(tUp, V(0, 1, 0), -T.side));
    const tBase = add(add(add(pel, spineDir, -8.8 - upFactor), fwd, -3 - 6.5 * upFactor), back, 3 * (1 - upFactor));
    const tail = [F.pt(tBase)];
    const gnd = clamp(T.ground ?? 1, 0, 1);
    if (gnd) tail[0].y = max(tail[0].y, pose.root.y + tailR(0));

    let prevWave = 0;
    for (let i = 1; i <= tN; i++) {
      const u = i / tN, right = cross(tUp, tDir);
      const w = (T.wave || 0) * sin((T.phase || 0) - 3.4 * u) * (0.15 + 0.85 * u);
      const dSide = (T.curlSide || 0) / tN + (w - prevWave);
      const dUp = (T.curlUp || 0) / tN;
      prevWave = w;
      const sDir = nrm(add(tDir, right, -Math.tan(clamp(dSide, -1.1, 1.1))));
      const nextDir = nrm(add(V(sDir.x * cos(dUp), sDir.y * cos(dUp), sDir.z * cos(dUp)), tUp, sin(dUp)));
      tUp = nrm(add(tUp, sDir, -sin(dUp) / max(0.25, cos(dUp))));
      tDir = nextDir;
      tUp = nrm(add(tUp, tDir, -dot(tUp, tDir)));
      const prev = tail[i - 1];
      let nxt = add(prev, tDir, segLen);
      const minH = pose.root.y + tailR(i);
      if (gnd && nxt.y < minH) {
        const dy = clamp(minH - prev.y, -segLen, segLen);
        const horiz = sqrt(max(0.05, segLen * segLen - dy * dy));
        const hl = hypot(tDir.x, tDir.z) || 1;
        nxt = V(prev.x + (tDir.x / hl) * horiz, minH, prev.z + (tDir.z / hl) * horiz);
        tDir = nrm(sub(nxt, prev));
        tUp = nrm(add(tUp, tDir, -dot(tUp, tDir)), V(0, 1, 0));
      }
      tail.push(nxt);
    }

    const grav = headLocalGravity(pose);
    const floorLocal = max((headPos.y - pose.root.y) / hs, 18);
    const makeEar = (side, ep) =>
      breed.earType === 'floppy' ? buildFloppyEar(side, ep, breed, grav, floorLocal)
        : breed.earType === 'tipped' ? buildTippedEar(side, ep, breed)
          : buildUprightEar(side, ep, breed);
    const earLSegs = makeEar(1, pose.earL);
    const earRSegs = makeEar(-1, pose.earR);

    return {
      F, up: upFactor, sl: spineLen, back: F.dir(back),
      pelvis: F.pt(pel), chest: F.pt(ch), mid: F.pt(mid), neckCtl: F.pt(add(ch, spineDir, 6)),
      head: headPos, headAxes: { x: hx, y: hy, z: hz }, hp,
      legs, tail, tailR, earLSegs, earRSegs,
      earLTip: hp(earLSegs[0].x, earLSegs[0].y, earLSegs[0].z),
      earRTip: hp(earRSegs[0].x, earRSegs[0].y, earRSegs[0].z)
    };
  }

  /* ============================================================================
   * 4. 3D 椭球协方差投影 + 解析 Z-Buffer + 2D SDF 融合 + Marching Squares
   * ============================================================================ */
  const MAX_E = 180, N_DIR = 36;
  const DIR_X = new Float64Array(N_DIR), DIR_Y = new Float64Array(N_DIR);
  for (let i = 0; i < N_DIR; i++) { const a = (i / N_DIR) * TAU; DIR_X[i] = cos(a); DIR_Y[i] = sin(a); }

  const PART_BODY = 0, PART_TAIL = 5, PART_SKULL = 6, PART_EARL = 7, PART_EARR = 8;
  const ePart = new Uint8Array(MAX_E), eWorldY = new Float64Array(MAX_E);
  const eX = new Float64Array(MAX_E), eY = new Float64Array(MAX_E), eD = new Float64Array(MAX_E);
  const eA = new Float64Array(MAX_E), eB = new Float64Array(MAX_E), eC = new Float64Array(MAX_E);
  const eInvA = new Float64Array(MAX_E), eInvB = new Float64Array(MAX_E), eInvC = new Float64Array(MAX_E);
  const eKU = new Float64Array(MAX_E), eKV = new Float64Array(MAX_E), eCondD = new Float64Array(MAX_E);
  const eRadSq = new Float64Array(MAX_E), eMeanR = new Float64Array(MAX_E);
  const shX = new Float64Array(MAX_E), shZ = new Float64Array(MAX_E), shA = new Float64Array(MAX_E), shB = new Float64Array(MAX_E), shC = new Float64Array(MAX_E), shMinR = new Float64Array(MAX_E);
  const supX = new Float64Array(MAX_E * N_DIR), supY = new Float64Array(MAX_E * N_DIR), supH = new Float64Array(MAX_E * N_DIR), supE = new Float64Array(MAX_E * N_DIR), capH = new Float64Array(N_DIR);
  let eCount = 0, chains = [];

  function pushEllipsoid(part, center, sxx, sxy, sxz, syy, syz, szz, groundY) {
    const id = eCount++;
    if (groundY != null) {
      const hy = sqrt(max(1e-6, syy)), h = center.y - groundY;
      if (h < hy) {
        const u = max(0.32, h / hy), m = Math.pow(u, -0.22);
        sxy *= u * m; syz *= u * m; syy *= u * u; sxx *= m * m; sxz *= m * m; szz *= m * m;
      }
    }
    ePart[id] = part; eWorldY[id] = center.y;
    eX[id] = center.x; eY[id] = center.z * SIN_E - center.y * COS_E; eD[id] = center.z * COS_E + center.y * SIN_E;
    const a = sxx, b = sxz * SIN_E - sxy * COS_E, c = szz * SIN_E * SIN_E - 2 * syz * SIN_E * COS_E + syy * COS_E * COS_E;
    const t = sxz * COS_E + sxy * SIN_E, r = szz * SIN_E * COS_E + syz * (SIN_E * SIN_E - COS_E * COS_E) - syy * SIN_E * COS_E;
    const dd = szz * COS_E * COS_E + 2 * syz * SIN_E * COS_E + syy * SIN_E * SIN_E;
    eA[id] = a; eB[id] = b; eC[id] = c;
    const det = max(a * c - b * b, 1e-6);
    eInvA[id] = c / det; eInvB[id] = -b / det; eInvC[id] = a / det;
    eKU[id] = eInvA[id] * t + eInvB[id] * r; eKV[id] = eInvB[id] * t + eInvC[id] * r;
    eCondD[id] = max(0, dd - (eKU[id] * t + eKV[id] * r));
    eRadSq[id] = a + c; eMeanR[id] = sqrt((a + c) * 0.5);

    const kL = 0.34, kP = 0.13, damp = 34, att = Math.exp(-max(0, center.y) / damp);
    const lx = kL * att, lz = kP * att, drop = damp * (1 - att);
    shX[id] = center.x + kL * drop; shZ[id] = center.z + kP * drop;
    shA[id] = sxx + 2 * lx * sxy + lx * lx * syy;
    shB[id] = sxz + lx * syz + lz * sxy + lx * lz * syy;
    shC[id] = szz + 2 * lz * syz + lz * lz * syy;
    const avg = (shA[id] + shC[id]) * 0.5, spread = hypot((shA[id] - shC[id]) * 0.5, shB[id]);
    shMinR[id] = sqrt(max(0, part >= PART_EARL ? avg + spread : avg - spread));
    return id;
  }

  function pushAxesEllipsoid(part, center, ax, ay, az, rx, ry, rz, groundY = null) {
    const r0 = rx * rx, r1 = ry * ry, r2 = rz * rz;
    return pushEllipsoid(
      part, center,
      ax.x * ax.x * r0 + ay.x * ay.x * r1 + az.x * az.x * r2,
      ax.x * ax.y * r0 + ay.x * ay.y * r1 + az.x * az.y * r2,
      ax.x * ax.z * r0 + ay.x * ay.z * r1 + az.x * az.z * r2,
      ax.y * ax.y * r0 + ay.y * ay.y * r1 + az.y * az.y * r2,
      ax.y * ax.z * r0 + ay.y * ay.z * r1 + az.y * az.z * r2,
      ax.z * ax.z * r0 + ay.z * ay.z * r1 + az.z * az.z * r2,
      groundY
    );
  }

  function jawEllipsoidSpec(pose, breed) {
    const open = clamp(pose.mouth.open || 0, 0, 1.1);
    const ang = 0.92 * open, ca = cos(ang), sa = sin(ang), j = breed.jaw;
    return { x: 0, y: j.hy + j.y * ca - j.z * sa, z: j.hz + j.y * sa + j.z * ca, r: [j.r, 3.6, 5.2] };
  }

  function tongueEllipsoidSpecs(pose, breed, jawSpec, timeSec) {
    const open = clamp(pose.mouth.open || 0, 0, 1.1), pant = clamp(pose.mouth.pant || 0, 0, 1);
    const wag = pant * sin(timeSec * 14) * 1.0;
    const drop = mix(1.0, 5.0, pant) * smooth(open, 0.15, 0.5);
    return [
      { x: wag * 0.3, y: jawSpec.y + 1.8, z: jawSpec.z - 2.4, r: [4.2, 2.0, 3.6] },
      { x: wag * 0.7, y: jawSpec.y + 0.8 - drop * 0.2, z: jawSpec.z + 3.2, r: [4.3, 1.9, 2.6] },
      { x: wag, y: jawSpec.y - 1.2 - drop, z: jawSpec.z + 3.8 + drop * 0.25, r: [3.9, 2.4, 1.8] }
    ];
  }

  function buildEllipsoids(rig, pose, breed, timeSec) {
    eCount = 0; chains = [];
    const groundY = pose.root.y, F = rig.F;
    const bx = F.vec(V(1, 0, 0)), by = F.vec(V(0, 1, 0)), bz = F.vec(V(0, 0, 1));
    const addSphere = (part, c, r, g = groundY) => pushAxesEllipsoid(part, c, bx, by, bz, r, r, r, g);
    const addChain = (part, start, rim) => chains.push({ part, a: start, b: eCount - 1, rim });

    const up = rig.up, stretchFix = clamp(Math.pow(28 / max(rig.sl, 8), 0.25), 0.93, 1.12), bCfg = breed.body;
    const rPel = mix(bCfg.pelvis[0], bCfg.pelvis[1], up) * stretchFix;
    const rMid = mix(bCfg.mid[0], bCfg.mid[1], up) * stretchFix;
    const rCh = mix(bCfg.chest[0], bCfg.chest[1], up) * stretchFix;
    const rNeck = mix(bCfg.neck[0], bCfg.neck[1], up);
    let start = eCount;
    for (let i = 0; i <= 6; i++) {
      const u = i / 6, r = (1 - u) * (1 - u) * rPel + 2 * u * (1 - u) * rMid + u * u * rCh;
      addSphere(PART_BODY, bezier(rig.pelvis, rig.mid, rig.chest, u), r);
    }
    for (let i = 1; i <= 3; i++) {
      const u = i / 3;
      addSphere(PART_BODY, bezier(rig.chest, rig.neckCtl, rig.head, u), mix(rCh, rNeck, sqrt(u)));
    }
    addChain(PART_BODY, start, 0);

    ['legFL', 'legFR', 'legBL', 'legBR'].forEach((name, idx) => {
      const L = rig.legs[name], anchor = lerpV(L.hip, L.front ? rig.chest : rig.pelvis, 0.22);
      const ctl = V(L.knee.x * 1.7 - (L.hip.x + L.paw.x) * 0.35, L.knee.y * 1.7 - (L.hip.y + L.paw.y) * 0.35, L.knee.z * 1.7 - (L.hip.z + L.paw.z) * 0.35);
      const r0 = L.front ? bCfg.front[0] : mix(bCfg.back[0][0], bCfg.back[0][1], up);
      const r1 = L.front ? bCfg.front[1] : mix(bCfg.back[1][0], bCfg.back[1][1], up);
      start = eCount;
      for (let i = 0; i <= 4; i++) {
        const u = i / 4;
        addSphere(1 + idx, bezier(anchor, ctl, L.paw, u), (1 - u) * (1 - u) * r0 + 2 * u * (1 - u) * r1 + u * u * bCfg.paw);
      }
      const fFwd = F.vec(L.dir), sideN = nrm(cross(V(0, 1, 0), L.dir), V(1, 0, 0));
      pushAxesEllipsoid(1 + idx, L.foot, F.vec(sideN), F.vec(cross(L.dir, sideN)), fFwd, bCfg.foot[2], bCfg.foot[0], bCfg.foot[1], groundY);
      addChain(1 + idx, start, 1);
    });

    start = eCount;
    for (let i = 0; i < rig.tail.length; i++) addSphere(PART_TAIL, rig.tail[i], rig.tailR(i), null);
    addChain(PART_TAIL, start, 1);

    const ha = rig.headAxes, sk = breed.skull;
    start = eCount;
    pushAxesEllipsoid(PART_SKULL, rig.head, ha.x, ha.y, ha.z, sk[0], sk[1], sk[2]);
    addChain(PART_SKULL, start, 2);

    start = eCount;
    for (const m of breed.muzzle) pushAxesEllipsoid(PART_SKULL, rig.hp(m.x, m.y, m.z), ha.x, ha.y, ha.z, m.r[0], m.r[1], m.r[2]);
    addChain(PART_SKULL, start, 0);

    start = eCount;
    const lastM = breed.muzzle[breed.muzzle.length - 1], ns = breed.nose;
    pushAxesEllipsoid(PART_SKULL, rig.hp(lastM.x, lastM.y, lastM.z), ha.x, ha.y, ha.z, lastM.r[0], lastM.r[1], lastM.r[2]);
    pushAxesEllipsoid(PART_SKULL, rig.hp(ns.x, ns.y, ns.z), ha.x, ha.y, ha.z, ns.r[0], ns.r[1], ns.r[2]);
    addChain(PART_SKULL, start, 0);

    if ((pose.mouth.open || 0) > 0.04) {
      const jaw = jawEllipsoidSpec(pose, breed), midM = breed.muzzle[1];
      start = eCount;
      pushAxesEllipsoid(PART_SKULL, rig.hp(midM.x, midM.y, midM.z), ha.x, ha.y, ha.z, midM.r[0] * 0.9, midM.r[1] * 0.85, midM.r[2] * 0.85);
      pushAxesEllipsoid(PART_SKULL, rig.hp(jaw.x, jaw.y, jaw.z), ha.x, ha.y, ha.z, jaw.r[0], jaw.r[1], jaw.r[2]);
      addChain(PART_SKULL, start, 0);
      if ((pose.mouth.open || 0) > 0.15) {
        const tg = tongueEllipsoidSpecs(pose, breed, jaw, timeSec).slice(1);
        start = eCount;
        for (const s of tg) pushAxesEllipsoid(PART_SKULL, rig.hp(s.x, s.y, s.z), ha.x, ha.y, ha.z, s.r[0], s.r[1], s.r[2]);
        addChain(PART_SKULL, start, 0);
      }
    }

    [[PART_EARL, rig.earLSegs], [PART_EARR, rig.earRSegs]].forEach(([part, segs]) => {
      start = eCount;
      for (const s of segs) {
        const ca = cos(s.a), sa = sin(s.a), cb = cos(s.b), sb = sin(s.b);
        const rotE = (x, y, z) => {
          const y1 = y * ca - z * sa, z1 = y * sa + z * ca;
          const x2 = x * cb - y1 * sb, y2 = x * sb + y1 * cb;
          return V(ha.x.x * x2 + ha.y.x * y2 + ha.z.x * z1, ha.x.y * x2 + ha.y.y * y2 + ha.z.y * z1, ha.x.z * x2 + ha.y.z * y2 + ha.z.z * z1);
        };
        pushAxesEllipsoid(part, rig.hp(s.x, s.y, s.z), rotE(1, 0, 0), rotE(0, 1, 0), rotE(0, 0, 1), s.hw, s.hh, s.th);
      }
      addChain(part, start, 3);
      if (breed.earType !== 'floppy') {
        start = eCount - 1;
        pushAxesEllipsoid(PART_SKULL, rig.head, ha.x, ha.y, ha.z, sk[0] * 0.99, sk[1] * 0.99, sk[2] * 0.99);
        addChain(part, start, 0);
      }
    });

    for (let i = 0; i < eCount; i++) {
      const a = eA[i], b = eB[i], c = eC[i], cx = eX[i], cy = eY[i], base = i * N_DIR;
      for (let d = 0; d < N_DIR; d++) {
        const ux = DIR_X[d], uy = DIR_Y[d], px = a * ux + b * uy, py = b * ux + c * uy;
        const r = sqrt(max(1e-8, px * ux + py * uy));
        supX[base + d] = cx + px / r; supY[base + d] = cy + py / r; supH[base + d] = cx * ux + cy * uy + r;
      }
    }
  }

  function depthAt(u, v, excludeMask = 0) {
    let best = -1e9;
    for (let i = 0; i < eCount; i++) {
      if ((excludeMask >> ePart[i]) & 1) continue;
      const du = u - eX[i], dv = v - eY[i];
      if (du * du + dv * dv > eRadSq[i]) continue;
      const inside = 1 - (du * du * eInvA[i] + 2 * du * dv * eInvB[i] + dv * dv * eInvC[i]);
      if (inside <= 0) continue;
      const d = eD[i] + eKU[i] * du + eKV[i] * dv + sqrt(inside * eCondD[i]);
      if (d > best) best = d;
    }
    return best;
  }

  const SDF_PAD = 8, SDF_FAR = 30;
  let gW = 0, gH = 0, gX0 = 0, gY0 = 0, gStep = 1.25, gCap = 0;
  let partGrid = [], totalGrid = null, sharpGrid = null, tmpGrid = null, msNext = null;

  function allocGrid(step) {
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (let i = 0; i < eCount; i++) {
      const rx = sqrt(eA[i]), ry = sqrt(eC[i]);
      minX = min(minX, eX[i] - rx); maxX = max(maxX, eX[i] + rx);
      minY = min(minY, eY[i] - ry); maxY = max(maxY, eY[i] + ry);
    }
    gStep = step;
    gX0 = Math.floor((minX - SDF_PAD) / step) * step;
    gY0 = Math.floor((minY - SDF_PAD) / step) * step;
    gW = Math.ceil((maxX + SDF_PAD - gX0) / step) + 1;
    gH = Math.ceil((maxY + SDF_PAD - gY0) / step) + 1;
    const sz = gW * gH;
    if (sz > gCap) {
      gCap = Math.ceil(sz * 1.35);
      partGrid = Array.from({ length: 9 }, () => new Float32Array(gCap));
      totalGrid = new Float32Array(gCap); sharpGrid = new Float32Array(gCap);
      tmpGrid = new Float32Array(gCap); msNext = new Int32Array(gCap * 2);
    }
  }

  function splatCapsule(grid, idA, idB, sminK = 0) {
    const oA = idA * N_DIR, oB = idB * N_DIR;
    for (let d = 0; d < N_DIR; d++) capH[d] = max(supH[oA + d], supH[oB + d]);
    const c0 = max(0, Math.floor((-capH[N_DIR >> 1] - SDF_PAD - gX0) / gStep));
    const c1 = min(gW - 1, Math.ceil((capH[0] + SDF_PAD - gX0) / gStep));
    const r0 = max(0, Math.floor((-capH[(N_DIR * 3) >> 2] - SDF_PAD - gY0) / gStep));
    const r1 = min(gH - 1, Math.ceil((capH[N_DIR >> 2] + SDF_PAD - gY0) / gStep));
    const mx = (eX[idA] + eX[idB]) * 0.5, my = (eY[idA] + eY[idB]) * 0.5;
    const boundR = max(sqrt(max(eA[idA], eC[idA]) + abs(eB[idA])), sqrt(max(eA[idB], eC[idB]) + abs(eB[idB]))) + hypot(eX[idA] - eX[idB], eY[idA] - eY[idB]) * 0.5;

    for (let r = r0; r <= r1; r++) {
      const py = gY0 + r * gStep, dy2 = (py - my) * (py - my);
      for (let c = c0; c <= c1; c++) {
        const px = gX0 + c * gStep, idx = r * gW + c, cur = grid[idx];
        if (cur < -7) continue;
        const lim = boundR + min(cur + sminK, SDF_PAD);
        if (lim < 0 || (px - mx) * (px - mx) + dy2 > lim * lim) continue;
        let bestH = -1e9, bestD = 0;
        for (let d = 0; d < N_DIR; d += 6) {
          const val = px * DIR_X[d] + py * DIR_Y[d] - capH[d];
          if (val > bestH) { bestH = val; bestD = d; }
        }
        if (bestH > cur + sminK + 4 || bestH > SDF_PAD + 4) continue;
        let dPlus = (bestD + 1) % N_DIR, dMinus = (bestD + N_DIR - 1) % N_DIR;
        let vPlus = px * DIR_X[dPlus] + py * DIR_Y[dPlus] - capH[dPlus];
        let vMinus = px * DIR_X[dMinus] + py * DIR_Y[dMinus] - capH[dMinus];
        if (vPlus > bestH) {
          while (vPlus > bestH) {
            vMinus = bestH; bestH = vPlus; bestD = dPlus; dPlus = (bestD + 1) % N_DIR;
            vPlus = px * DIR_X[dPlus] + py * DIR_Y[dPlus] - capH[dPlus];
          }
        } else {
          while (vMinus > bestH) {
            vPlus = bestH; bestH = vMinus; bestD = dMinus; dMinus = (bestD + N_DIR - 1) % N_DIR;
            vMinus = px * DIR_X[dMinus] + py * DIR_Y[dMinus] - capH[dMinus];
          }
        }
        const denom = 2 * bestH - vMinus - vPlus;
        if (denom > 1e-6) bestH += ((vPlus - vMinus) * (vPlus - vMinus)) / (8 * denom);
        if (sminK > 0) {
          const h = max(sminK - abs(bestH - cur), 0) / sminK;
          grid[idx] = min(bestH, cur) - h * h * sminK * 0.25;
        } else if (bestH < cur) grid[idx] = bestH;
      }
    }
  }

  function blurGrid(grid, iters, box) {
    const [x0, y0, x1, y1] = box || [0, 0, gW - 1, gH - 1];
    for (let it = 0; it < iters; it++) {
      for (let y = y0; y <= y1; y++) {
        const row = y * gW;
        tmpGrid[row + x0] = grid[row + x0]; tmpGrid[row + x1] = grid[row + x1];
        for (let x = x0 + 1; x < x1; x++) tmpGrid[row + x] = (grid[row + x - 1] + 2 * grid[row + x] + grid[row + x + 1]) * 0.25;
      }
      for (let y = y0 + 1; y < y1; y++) {
        const row = y * gW;
        for (let x = x0; x <= x1; x++) grid[row + x] = (tmpGrid[row - gW + x] + 2 * tmpGrid[row + x] + tmpGrid[row + gW + x]) * 0.25;
      }
    }
  }

  function partBox(part) {
    let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (let i = 0; i < eCount; i++) {
      if (ePart[i] === part || (part >= PART_EARL && ePart[i] === PART_SKULL)) {
        const pad = eMeanR[i] * 1.5 + 4;
        minX = min(minX, eX[i] - pad); maxX = max(maxX, eX[i] + pad);
        minY = min(minY, eY[i] - pad); maxY = max(maxY, eY[i] + pad);
      }
    }
    return [max(0, Math.floor((minX - gX0) / gStep)), max(0, Math.floor((minY - gY0) / gStep)), min(gW - 1, Math.ceil((maxX - gX0) / gStep)), min(gH - 1, Math.ceil((maxY - gY0) / gStep))];
  }

  function buildSDF(rig, breed) {
    allocGrid(1.25);
    const sz = gW * gH, used = new Uint8Array(9);
    for (const ch of chains) {
      const g = partGrid[ch.part];
      if (!used[ch.part]) { used[ch.part] = 1; g.fill(SDF_FAR, 0, sz); }
      const end = max(ch.b, ch.a + 1), isLeg = ch.rim === 1 && ch.part !== PART_TAIL;
      for (let i = ch.a; i < end; i++) splatCapsule(g, i, min(i + 1, ch.b), isLeg && i === end - 1 ? 2.4 : 0);
    }
    for (let p = 1; p <= 4; p++) if (used[p]) blurGrid(partGrid[p], 1, partBox(p));

    const smin = (a, b, k) => { const h = max(k - abs(a - b), 0); return min(a, b) - (h * h) / (4 * k); };
    const gBody = partGrid[PART_BODY], gSkull = partGrid[PART_SKULL], gEarL = partGrid[PART_EARL], gEarR = partGrid[PART_EARR], gTail = partGrid[PART_TAIL];
    const earK = breed.earType === 'upright' ? 2.2 : 2.8;
    for (let i = 0; i < sz; i++) {
      const body = gBody[i];
      let d = smin(body, gSkull[i], 4.0);
      for (let leg = 1; leg <= 4; leg++) { const ld = smin(body, partGrid[leg][i], 4.2); if (ld < d) d = ld; }
      totalGrid[i] = min(d, smin(gSkull[i], min(gEarL[i], gEarR[i]), earK));
    }
    sharpGrid.set(totalGrid.subarray(0, sz));
    blurGrid(totalGrid, 2);

    const tipL = project(rig.earLTip), tipR = project(rig.earRTip);
    const protectTip = breed.earType !== 'floppy';
    for (let y = 0, idx = 0; y < gH; y++) {
      const py = gY0 + y * gStep;
      for (let x = 0; x < gW; x++, idx++) {
        if (protectTip) {
          const px = gX0 + x * gStep;
          const d2 = min((px - tipL.x) ** 2 + (py - tipL.y) ** 2, (px - tipR.x) ** 2 + (py - tipR.y) ** 2);
          if (d2 < 144) totalGrid[idx] = mix(sharpGrid[idx], totalGrid[idx], smooth(sqrt(d2), 4, 12));
        }
        totalGrid[idx] = smin(totalGrid[idx], gTail[idx], 4.5);
      }
    }
    blurGrid(totalGrid, 1);
  }

  function extractContours(grid, iso, smoothIters, box) {
    const sz = gW * gH;
    msNext.fill(-1, 0, sz * 2);
    const [x0, y0, x1, y1] = box || [0, 0, gW - 1, gH - 1];
    for (let y = y0; y < y1; y++) {
      for (let h = y * gW + x0, end = y * gW + x1; h < end; h++) {
        const mask = (grid[h] < iso ? 1 : 0) | (grid[h + 1] < iso ? 2 : 0) | (grid[h + gW + 1] < iso ? 4 : 0) | (grid[h + gW] < iso ? 8 : 0);
        if (mask === 0 || mask === 15) continue;
        const top = h * 2, right = (h + 1) * 2 + 1, bottom = (h + gW) * 2, left = h * 2 + 1;
        switch (mask) {
          case 1: msNext[left] = top; break; case 2: msNext[top] = right; break;
          case 3: msNext[left] = right; break; case 4: msNext[right] = bottom; break;
          case 5: msNext[left] = top; msNext[right] = bottom; break; case 6: msNext[top] = bottom; break;
          case 7: msNext[left] = bottom; break; case 8: msNext[bottom] = left; break;
          case 9: msNext[bottom] = top; break; case 10: msNext[top] = right; msNext[bottom] = left; break;
          case 11: msNext[bottom] = right; break; case 12: msNext[right] = left; break;
          case 13: msNext[right] = top; break; case 14: msNext[top] = left; break;
        }
      }
    }
    const loops = [], eStart = y0 * gW * 2, eEnd = min(sz, (y1 + 1) * gW) * 2;
    for (let e = eStart; e < eEnd; e++) {
      if (msNext[e] < 0) continue;
      let poly = [];
      for (let cur = e; cur >= 0 && msNext[cur] >= 0; ) {
        const h = cur >> 1, isV = cur & 1, v0 = grid[h], v1 = grid[isV ? h + gW : h + 1];
        const frac = clamp((iso - v0) / (v1 - v0), 0, 1), ix = h % gW, iy = (h - ix) / gW;
        poly.push(gX0 + (ix + (isV ? 0 : frac)) * gStep, gY0 + (iy + (isV ? frac : 0)) * gStep);
        const nxt = msNext[cur]; msNext[cur] = -1; cur = nxt;
      }
      if (poly.length < 12) continue;
      for (let it = 0; it < smoothIters; it++) {
        const n = poly.length, tmp = new Array(n);
        for (let i = 0; i < n; i++) tmp[i] = (poly[(i - 2 + n) % n] + 2 * poly[i] + poly[(i + 2) % n]) * 0.25;
        poly = tmp;
      }
      loops.push(poly);
    }
    return loops;
  }

  function traceSmoothLoops(ctx, loops) {
    ctx.beginPath();
    for (const p of loops) {
      const n = p.length;
      ctx.moveTo((p[n - 2] + p[0]) * 0.5, (p[n - 1] + p[1]) * 0.5);
      for (let i = 0; i < n; i += 2) {
        const j = (i + 2) % n;
        ctx.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[j]) * 0.5, (p[i + 1] + p[j + 1]) * 0.5);
      }
      ctx.closePath();
    }
  }

  /* ============================================================================
   * 5. 品种专属 3D 表面涂装、严格 3D 深度分层、眼睛、自遮挡内轮廓与特效
   * ============================================================================ */
  const ELL_N = 24;
  const ELL_C = Array.from({ length: ELL_N }, (_, i) => cos((i / ELL_N) * TAU));
  const ELL_S = Array.from({ length: ELL_N }, (_, i) => sin((i / ELL_N) * TAU));
  const LEG_NAMES = ['legFL', 'legFR', 'legBL', 'legBR'];

  function projectHeadEllipsoid(rig, spec, inflate = 0, scale = 1) {
    const ha = rig.headAxes, c2d = project(rig.hp(spec.x, spec.y, spec.z));
    const rad = spec.r || [spec.hw, spec.hh, spec.th];
    const ca = cos(spec.a || 0), sa = sin(spec.a || 0), cb = cos(spec.b || 0), sb = sin(spec.b || 0);
    const axes = [[cb, sb, 0, rad[0]], [-ca * sb, ca * cb, sa, rad[1]], [sa * sb, -sa * cb, ca, rad[2]]];
    let sxx = 0, sxy = 0, syy = 0;
    for (const [lx, ly, lz, r] of axes) {
      const wx = ha.x.x * lx + ha.y.x * ly + ha.z.x * lz;
      const wy = ha.x.y * lx + ha.y.y * ly + ha.z.y * lz;
      const wz = ha.x.z * lx + ha.y.z * ly + ha.z.z * lz;
      const px = wx * r * scale, py = (wz * SIN_E - wy * COS_E) * r * scale;
      sxx += px * px; sxy += px * py; syy += py * py;
    }
    const PX = [], PY = [], H = [];
    for (let i = 0; i < ELL_N; i++) {
      const ux = ELL_C[i], uy = ELL_S[i], qx = sxx * ux + sxy * uy, qy = sxy * ux + syy * uy;
      const d = sqrt(qx * ux + qy * uy) || 1e-6;
      const x = c2d.x + qx / d + inflate * ux, y = c2d.y + qy / d + inflate * uy;
      PX.push(x); PY.push(y); H.push(x * ux + y * uy);
    }
    return { PX, PY, H };
  }

  function projectWorldCircle(pt, r) {
    const q = project(pt), PX = [], PY = [], H = [];
    for (let i = 0; i < ELL_N; i++) {
      const x = q.x + r * ELL_C[i], y = q.y + r * ELL_S[i];
      PX.push(x); PY.push(y); H.push(x * ELL_C[i] + y * ELL_S[i]);
    }
    return { PX, PY, H };
  }

  function fillHullChain(ctx, color, ...chainsList) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const list of chainsList) {
      for (let i = 0; i < max(1, list.length - 1); i++) {
        const A = list[i], B = list[i + 1] || A;
        let pick = A.H[ELL_N - 1] >= B.H[ELL_N - 1] ? A : B;
        let gx = pick.PX[ELL_N - 1], gy = pick.PY[ELL_N - 1];
        for (let k = 0; k <= ELL_N; k++) {
          const j = k % ELL_N, P = A.H[j] >= B.H[j] ? A : B, nx = P.PX[j], ny = P.PY[j];
          if (k === 0) ctx.moveTo((gx + nx) * 0.5, (gy + ny) * 0.5);
          else ctx.quadraticCurveTo(gx, gy, (gx + nx) * 0.5, (gy + ny) * 0.5);
          gx = nx; gy = ny;
        }
        ctx.closePath();
      }
    }
    ctx.fill();
  }

  // 精确 3D 椭球表面球冠解析裁剪（完全消除大球冠转到侧面时的背面折返畸变）
  function makeEllipsoidFrame(center, ax, ay, az) {
    const viewW = V(0, SIN_E, COS_E);
    const qRaw = [ax, ay, az].map(a => dot(a, viewW) / max(1e-6, dot(a, a)));
    const q = nrm(V(qRaw[0], qRaw[1], qRaw[2]));
    const e1 = nrm(cross(abs(q.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0), q));
    const e2 = cross(q, e1);
    const sc = project(center);
    const pax = project(ax), pay = project(ay), paz = project(az);
    return {
      q, e1, e2, depth: sc.depth,
      at: (lx, ly, lz) => [sc.x + pax.x * lx + pay.x * ly + paz.x * lz, sc.y + pax.y * lx + pay.y * ly + paz.y * lz],
      rim(ang) {
        const ca = cos(ang), sa = sin(ang);
        return this.at(e1.x * ca + e2.x * sa, e1.y * ca + e2.y * sa, e1.z * ca + e2.z * sa);
      }
    };
  }

  function traceClosedPoly(ctx, pts) {
    const n = pts.length;
    if (n < 3) return;
    ctx.moveTo((pts[n - 1][0] + pts[0][0]) * 0.5, (pts[n - 1][1] + pts[0][1]) * 0.5);
    for (let i = 0; i < n; i++) {
      const nxt = pts[(i + 1) % n];
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + nxt[0]) * 0.5, (pts[i][1] + nxt[1]) * 0.5);
    }
    ctx.closePath();
  }

  function drawSphericalCap(ctx, ell, localDir, angRadius, color, segs = 28) {
    const d = nrm(V(localDir[0], localDir[1], localDir[2]));
    const cosR = cos(angRadius), sinR = sqrt(max(0, 1 - cosR * cosR));
    const q = ell.q;
    const t = dot(d, q);
    const qPerp = sub(q, V(d.x * t, d.y * t, d.z * t));
    const vLen = len(qPerp);
    const r = nrm(qPerp, abs(d.y) < 0.9 ? nrm(V(d.z, 0, -d.x)) : V(1, 0, 0));
    const g = cross(d, r);
    const C = vLen < 1e-5 ? (t > 0 ? -2 : 2) : (-cosR * t) / max(1e-6, sinR * vLen);
    if (C >= 1 && t < cosR) return; // 整个球冠都在背面，不可见

    const L = C >= 1 ? 0 : C <= -1 ? PI : Math.acos(C);
    const ptOnCircle = a => {
      const ca = sinR * cos(a), sa = sinR * sin(a);
      return V(d.x * cosR + r.x * ca + g.x * sa, d.y * cosR + r.y * ca + g.y * sa, d.z * cosR + r.z * ca + g.z * sa);
    };

    ctx.fillStyle = color;
    ctx.beginPath();
    if (L === 0) {
      const pts = Array.from({ length: 36 }, (_, i) => ell.rim((i / 36) * TAU));
      traceClosedPoly(ctx, pts);
    } else {
      const pts = [];
      const nArc = max(8, Math.ceil((segs * L) / PI));
      for (let i = 0; i <= nArc; i++) {
        const p = ptOnCircle(L * ((2 * i) / nArc - 1));
        pts.push(ell.at(p.x, p.y, p.z));
      }
      if (L < PI) {
        const pEnd = ptOnCircle(L);
        const aEnd = atan2(dot(pEnd, ell.e2), dot(pEnd, ell.e1));
        const aMid = atan2(dot(d, ell.e2), dot(d, ell.e1));
        const halfDelta = wrapAngle(aMid - aEnd);
        const nRim = max(2, Math.ceil(abs(halfDelta) * 8));
        for (let i = 1; i < 2 * nRim; i++) {
          pts.push(ell.rim(aEnd + (halfDelta * i) / nRim));
        }
      }
      traceClosedPoly(ctx, pts);
    }
    ctx.fill();
  }

  function makeSkullDecal(rig, breed, az, el, tol = 0.4) {
    const sk = breed.skull, ha = rig.headAxes;
    const dx = sin(az) * cos(el), dy = sin(el), dz = cos(az) * cos(el);
    const inv = 1 / sqrt((dx / sk[0]) ** 2 + (dy / sk[1]) ** 2 + (dz / sk[2]) ** 2);
    const cx = dx * inv, cy = dy * inv, cz = dz * inv;
    const normal = nrm(V(cx / (sk[0] * sk[0]), cy / (sk[1] * sk[1]), cz / (sk[2] * sk[2])));
    const right = nrm(V(normal.z, 0, -normal.x), V(1, 0, 0)), up = cross(normal, right);
    return (u, v) => {
      let x = cx + right.x * u + up.x * v, y = cy + right.y * u + up.y * v, z = cz + right.z * u + up.z * v;
      const s = 1 / sqrt((x / sk[0]) ** 2 + (y / sk[1]) ** 2 + (z / sk[2]) ** 2);
      x *= s; y *= s; z *= s;
      const nx = x / (sk[0] * sk[0]), ny = y / (sk[1] * sk[1]), nz = z / (sk[2] * sk[2]), nl = hypot(nx, ny, nz);
      const wy = ha.x.y * nx + ha.y.y * ny + ha.z.y * nz, wz = ha.x.z * nx + ha.y.z * ny + ha.z.z * nz;
      const facing = (wy * SIN_E + wz * COS_E) / nl / breed.headScale;
      const sp = project(rig.hp(x, y, z));
      return { u: sp.x, v: sp.y, f: facing, ok: facing > 0.05 && depthAt(sp.x, sp.y, 1 << PART_SKULL) < sp.depth + tol };
    };
  }

  function traceHullChainPath(ctx, ...chainsList) {
    ctx.beginPath();
    for (const list of chainsList) {
      for (let i = 0; i < max(1, list.length - 1); i++) {
        const A = list[i], B = list[i + 1] || A;
        let pick = A.H[ELL_N - 1] >= B.H[ELL_N - 1] ? A : B;
        let gx = pick.PX[ELL_N - 1], gy = pick.PY[ELL_N - 1];
        for (let k = 0; k <= ELL_N; k++) {
          const j = k % ELL_N, P = A.H[j] >= B.H[j] ? A : B, nx = P.PX[j], ny = P.PY[j];
          if (k === 0) ctx.moveTo((gx + nx) * 0.5, (gy + ny) * 0.5);
          else ctx.quadraticCurveTo(gx, gy, (gx + nx) * 0.5, (gy + ny) * 0.5);
          gx = nx; gy = ny;
        }
        ctx.closePath();
      }
    }
  }

  function partHullSpecs(rig, breed, part) {
    if (part === PART_TAIL) return rig.tail.map((pt, idx) => projectWorldCircle(pt, rig.tailR(idx) + 0.4));
    if (part === PART_BODY) {
      const b = breed.body, up = rig.up;
      const stretchFix = clamp(Math.pow(28 / max(rig.sl, 8), 0.25), 0.93, 1.12);
      const rPel = mix(b.pelvis[0], b.pelvis[1], up) * stretchFix;
      const rMid = mix(b.mid[0], b.mid[1], up) * stretchFix;
      const rCh = mix(b.chest[0], b.chest[1], up) * stretchFix;
      return [0, 0.2, 0.4, 0.6, 0.8, 1].map(u => {
        const r = (1 - u) * (1 - u) * rPel + 2 * u * (1 - u) * rMid + u * u * rCh;
        return projectWorldCircle(bezier(rig.pelvis, rig.mid, rig.chest, u), r + 0.3);
      });
    }
    if (part === 'neck') {
      const b = breed.body, up = rig.up;
      const stretchFix = clamp(Math.pow(28 / max(rig.sl, 8), 0.25), 0.93, 1.12);
      const rCh = mix(b.chest[0], b.chest[1], up) * stretchFix;
      const rNeck = mix(b.neck[0], b.neck[1], up);
      // 围脖严格限制在脖子中下段 (u <= 0.62)，绝不伸进 u=1.0 的头骨/后脑勺区域
      return [0.22, 0.42, 0.62].map(u =>
        projectWorldCircle(bezier(rig.chest, rig.neckCtl, rig.head, u), mix(rCh, rNeck, sqrt(u)) * 0.88)
      );
    }
    if (part === 'bodyFull') {
      return partHullSpecs(rig, breed, PART_BODY).concat(partHullSpecs(rig, breed, 'neck'));
    }
    if (part === PART_SKULL) return [projectHeadEllipsoid(rig, { x: 0, y: 0, z: 0, r: breed.skull }, 0.8)];
    const L = rig.legs[LEG_NAMES[part - 1]], anchor = lerpV(L.hip, L.front ? rig.chest : rig.pelvis, 0.22);
    const ctl = V(L.knee.x * 1.7 - (L.hip.x + L.paw.x) * 0.35, L.knee.y * 1.7 - (L.hip.y + L.paw.y) * 0.35, L.knee.z * 1.7 - (L.hip.z + L.paw.z) * 0.35);
    const b = breed.body, up = rig.up;
    const r0 = L.front ? b.front[0] : mix(b.back[0][0], b.back[0][1], up);
    const r1 = L.front ? b.front[1] : mix(b.back[1][0], b.back[1][1], up);
    return [0, 0.25, 0.5, 0.75, 1].map(u => projectWorldCircle(bezier(anchor, ctl, L.paw, u), (1 - u) * (1 - u) * r0 + 2 * u * (1 - u) * r1 + u * u * b.paw + 0.35)).concat([projectWorldCircle(L.foot, b.foot[1] * 0.82)]);
  }

  function drawShadow(ctx, pose) {
    const alpha = clamp(pose.shadow.alpha ?? 1, 0, 1) * 0.16;
    if (alpha <= 0.002) return;
    const sc = pose.shadow.scale ?? 1, layers = 8, rx = pose.root.x, rz = pose.root.z, step = 3;
    ctx.save(); ctx.transform(1, 0, 0, SIN_E, 0, 0);
    for (let i = 0; i < eCount; i++) {
      const base = i * N_DIR, cx = rx + (shX[i] - rx) * sc, cz = rz + (shZ[i] - rz) * sc;
      const a = shA[i] * sc * sc, b = shB[i] * sc * sc, c = shC[i] * sc * sc;
      for (let d = 0; d < N_DIR; d += step) {
        const ux = DIR_X[d], uy = DIR_Y[d], px = a * ux + b * uy, py = b * ux + c * uy;
        const r = sqrt(max(1e-8, px * ux + py * uy));
        supX[base + d] = cx + px / r; supY[base + d] = cz + py / r; supH[base + d] = cx * ux + cz * uy + r; supE[base + d] = r * 0.95;
      }
    }
    ctx.fillStyle = `rgba(0,0,0,${(1 - Math.pow(1 - alpha, 1 / layers)).toFixed(5)})`;
    for (let l = 0; l < layers; l++) {
      const off = mix(-4.5, 4.5, l / (layers - 1));
      ctx.beginPath();
      for (const ch of chains) {
        const inc = ch.part >= PART_EARL && ch.b > ch.a ? ch.b - ch.a : ch.part === PART_TAIL ? 2 : 1;
        const end = max(ch.b, ch.a + 1);
        for (let i = ch.a; i < end; i += inc) {
          const j = min(i + inc, ch.b), bA = i * N_DIR, bB = j * N_DIR;
          const eAOff = off * (0.55 + max(0, eWorldY[i]) / 38), eBOff = off * (0.55 + max(0, eWorldY[j]) / 38);
          if (eAOff < -shMinR[i] && eBOff < -shMinR[j]) continue;
          for (let d = 0; d < N_DIR; d += step) {
            const ux = DIR_X[d], uy = DIR_Y[d], o1 = max(eAOff, -supE[bA + d]), o2 = max(eBOff, -supE[bB + d]);
            const pickA = supH[bA + d] + o1 >= supH[bB + d] + o2, idx = (pickA ? bA : bB) + d, o = pickA ? o1 : o2;
            d === 0 ? ctx.moveTo(supX[idx] + ux * o, supY[idx] + uy * o) : ctx.lineTo(supX[idx] + ux * o, supY[idx] + uy * o);
          }
          ctx.closePath();
        }
      }
      ctx.fill();
    }
    ctx.restore();
  }

  /* ============================================================================
   * 5b. 新年贺岁皮肤 3D 装饰：喜庆小红帽（金边 + 金顶珠 + 金饰）与 3D 红围巾（金流苏）
   * ============================================================================ */
  function buildScarfGeometry(rig, pose, breed, timeSec) {
    const spineDir = nrm(sub(rig.chest, rig.pelvis), V(0, 1, 0));
    const bodySide = nrm(cross(rig.back, spineDir), V(1, 0, 0));
    const neckDir = nrm(sub(rig.head, rig.chest), V(0, 1, 0));
    const neckSide = nrm(add(bodySide, neckDir, -dot(bodySide, neckDir)), V(1, 0, 0));
    const neckFwd = nrm(cross(neckSide, neckDir), V(0, 0, 1));
    const up = rig.up;
    const stretchFix = clamp(Math.pow(28 / max(rig.sl, 8), 0.25), 0.93, 1.12);
    const rCh = mix(breed.body.chest[0], breed.body.chest[1], up) * stretchFix;
    const rNeck = mix(breed.body.neck[0], breed.body.neck[1], up);
    const rLoop = mix(rCh, rNeck, sqrt(0.36)) * 0.96;
    const ringC = bezier(rig.chest, rig.neckCtl, rig.head, 0.36);
    const rTube = 3.7;
    const viewW = V(0, SIN_E, COS_E);

    const N = 16;
    const ring = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      const ca = cos(a), sa = sin(a);
      const pt = add(
        add(add(ringC, neckSide, rLoop * ca), neckFwd, rLoop * 1.04 * sa),
        neckDir, -2.6 * sa
      );
      ring.push({ pt, r: rTube, relD: dot(sub(pt, ringC), viewW) });
    }

    // 围巾结与两条错落垂下的红飘带（带金色滚边与流苏，随时间微微晃动且不穿入地面）
    const knotBase = ring[3].pt; // ~67.5°（胸前偏左）
    const knotPt = add(add(knotBase, neckFwd, 2.5), neckDir, -1.0);
    const knotRelD = dot(sub(knotPt, ringC), viewW);
    const sway = sin(timeSec * 4.2) * 1.5;
    const floorY = pose.root.y + 3.4;

    const makeRibbon = (sideBias, fwdBias, length, r0, r1, phaseBias) => {
      const pts = [];
      const w = sin(timeSec * 4.2 + phaseBias) * 1.6;
      for (let i = 0; i <= 3; i++) {
        const u = i / 3;
        const p = add(
          add(add(knotPt, V(0, -length * u, 0)), neckSide, sideBias * u + w * u * u),
          neckFwd, fwdBias * u
        );
        if (p.y < floorY) p.y = floorY;
        pts.push({ pt: p, r: mix(r0, r1, u) });
      }
      return pts;
    };

    const tailBack = makeRibbon(-2.4, 1.4, 8.2, 2.7, 3.0, 0.8);
    const tailFront = makeRibbon(3.2, 2.6, 11.4, 3.0, 3.5, 0.0);
    return { ring, knotPt, knotRelD, tailBack, tailFront, neckSide, neckFwd, sway };
  }

  function drawScarfLayer(ctx, scarf, mode) {
    // mode: 'sticker' | 'back' | 'front'
    const N = scarf.ring.length;
    const inflate = mode === 'sticker' ? 3.2 : 0;

    const drawRingSegs = (wantFront, color, rDelta = 0) => {
      const segs = [];
      for (let i = 0; i < N; i++) {
        const A = scarf.ring[i], B = scarf.ring[(i + 1) % N];
        const midRelD = (A.relD + B.relD) * 0.5;
        if (mode !== 'sticker' && (wantFront ? midRelD < -0.5 : midRelD >= -0.5)) continue;
        segs.push([
          projectWorldCircle(A.pt, A.r + inflate + rDelta),
          projectWorldCircle(B.pt, B.r + inflate + rDelta)
        ]);
      }
      if (segs.length) fillHullChain(ctx, color, ...segs);
    };

    const drawRibbon = (pts, bodyCol, isSticker) => {
      const hulls = pts.map(s => projectWorldCircle(s.pt, s.r + (isSticker ? 3.2 : 0)));
      fillHullChain(ctx, isSticker ? COLORS.sticker : bodyCol, hulls);
      if (isSticker) return;
      // 飘带底端金色横饰与三颗小金流苏
      const p2 = pts[pts.length - 2], p3 = pts[pts.length - 1];
      const bandPt = lerpV(p2.pt, p3.pt, 0.58);
      ctx.save();
      traceHullChainPath(ctx, hulls);
      ctx.clip();
      fillHullChain(ctx, COLORS.festiveGold, [
        projectWorldCircle(lerpV(p2.pt, p3.pt, 0.45), p3.r * 0.85),
        projectWorldCircle(bandPt, p3.r * 0.92)
      ]);
      ctx.restore();
      const tip2d = project(p3.pt);
      ctx.fillStyle = COLORS.festiveGold;
      for (const off of [-2.0, 0, 2.0]) {
        ctx.beginPath();
        ctx.ellipse(tip2d.x + off, tip2d.y + 3.2, 0.9, 1.8, 0, 0, TAU);
        ctx.fill();
      }
    };

    if (mode === 'sticker') {
      drawRingSegs(true, COLORS.sticker);
      fillHullChain(ctx, COLORS.sticker, [projectWorldCircle(scarf.knotPt, 4.4 + 3.2)]);
      drawRibbon(scarf.tailBack, COLORS.sticker, true);
      drawRibbon(scarf.tailFront, COLORS.sticker, true);
      return;
    }

    const isFront = mode === 'front';
    // 先画底色阴影边，再画主中国红与亮红中线，呈现厚实针织围巾质感
    drawRingSegs(isFront, COLORS.festiveRedDark, 0.35);
    drawRingSegs(isFront, COLORS.festiveRed, -0.15);

    // 围巾环上的几道金色小条纹点缀
    for (let i = 0; i < N; i += 4) {
      const A = scarf.ring[i], B = scarf.ring[(i + 1) % N];
      const midRelD = (A.relD + B.relD) * 0.5;
      if (isFront ? midRelD < -0.5 : midRelD >= -0.5) continue;
      const pA = project(A.pt), pB = project(lerpV(A.pt, B.pt, 0.28));
      ctx.strokeStyle = COLORS.festiveGold;
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y - 1.6);
      ctx.lineTo(pB.x, pB.y + 1.6);
      ctx.stroke();
    }

    // 围巾结与飘带仅在所属前后层绘制
    const knotIsFront = scarf.knotRelD >= -1.5;
    if (isFront === knotIsFront) {
      drawRibbon(scarf.tailBack, COLORS.festiveRedDark, false);
      drawRibbon(scarf.tailFront, COLORS.festiveRed, false);
      fillHullChain(ctx, COLORS.festiveRedDark, [projectWorldCircle(scarf.knotPt, 4.5)]);
      fillHullChain(ctx, COLORS.festiveRedHi, [projectWorldCircle(add(scarf.knotPt, V(0, 0.4, 0)), 3.9)]);
      // 围巾结中心金色小扣点缀
      const k2d = project(scarf.knotPt);
      ctx.fillStyle = COLORS.festiveGold;
      ctx.beginPath();
      ctx.arc(k2d.x, k2d.y, 1.5, 0, TAU);
      ctx.fill();
    }
  }

  function buildHatSpecs(breed) {
    const sk = breed.skull;
    const baseY = sk[1] * 0.84;
    const baseZ = 1.2;
    return {
      baseY,
      baseZ,
      goldBrim: { x: 0, y: baseY + 1.2, z: baseZ, r: [11.2, 2.5, 11.0] },
      redBrim: { x: 0, y: baseY + 2.3, z: baseZ, r: [10.4, 2.8, 10.2] },
      domeLo: { x: 0, y: baseY + 4.0, z: baseZ, r: [9.8, 4.8, 9.6] },
      domeHi: { x: 0, y: baseY + 6.8, z: baseZ - 0.2, r: [7.6, 4.2, 7.6] },
      topBase: { x: 0, y: baseY + 10.4, z: baseZ - 0.2, r: [2.8, 1.4, 2.8] },
      pom: { x: 0, y: baseY + 12.1, z: baseZ - 0.2, r: [3.3, 3.3, 3.3] }
    };
  }

  function drawFestiveHat(ctx, rig, breed, isSticker) {
    const hat = buildHatSpecs(breed);
    const ha = rig.headAxes;
    const viewW = V(0, SIN_E, COS_E);
    const headFacing = dot(ha.z, viewW) / breed.headScale;
    const inf = isSticker ? 3.2 : 0;

    const brimH = projectHeadEllipsoid(rig, hat.goldBrim, inf);
    const domeChain = [
      projectHeadEllipsoid(rig, hat.redBrim, inf),
      projectHeadEllipsoid(rig, hat.domeLo, inf),
      projectHeadEllipsoid(rig, hat.domeHi, inf)
    ];
    const pomH = projectHeadEllipsoid(rig, hat.pom, inf);

    if (isSticker) {
      fillHullChain(ctx, COLORS.sticker, [brimH], domeChain, [pomH]);
      return;
    }

    // 1. 鎏金帽檐底边
    fillHullChain(ctx, COLORS.festiveGoldRim, [projectHeadEllipsoid(rig, hat.goldBrim, 0.45)]);
    fillHullChain(ctx, COLORS.festiveGold, [brimH]);

    // 2. 喜庆中国红瓜皮圆顶帽身
    fillHullChain(ctx, COLORS.festiveRedDark, [projectHeadEllipsoid(rig, hat.redBrim, 0.25)]);
    fillHullChain(ctx, COLORS.festiveRed, domeChain);

    // 顶部柔和亮红高光面
    fillHullChain(ctx, COLORS.festiveRedHi, [projectHeadEllipsoid(rig, {
      x: -1.4, y: hat.baseY + 7.2, z: hat.baseZ + 1.6, r: [4.6, 2.6, 4.6]
    }, 0)]);

    // 3. 正面金色菱形福徽（仅朝向镜头时显现）
    if (headFacing > 0.12) {
      const a = smooth(headFacing, 0.12, 0.42);
      const pts = [
        project(rig.hp(0, hat.baseY + 7.4, hat.baseZ + 9.2)),
        project(rig.hp(2.8, hat.baseY + 4.8, hat.baseZ + 9.3)),
        project(rig.hp(0, hat.baseY + 2.3, hat.baseZ + 9.7)),
        project(rig.hp(-2.8, hat.baseY + 4.8, hat.baseZ + 9.3))
      ];
      ctx.save();
      ctx.globalAlpha *= a;
      ctx.fillStyle = COLORS.festiveGold;
      ctx.strokeStyle = COLORS.festiveGoldRim;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      const mid = project(rig.hp(0, hat.baseY + 4.8, hat.baseZ + 9.6));
      ctx.fillStyle = COLORS.festiveRed;
      ctx.beginPath();
      ctx.arc(mid.x, mid.y, 1.15, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // 4. 帽顶金色圆珠 + 高光
    fillHullChain(ctx, COLORS.festiveRedDark, [projectHeadEllipsoid(rig, hat.topBase, 0.2)]);
    fillHullChain(ctx, COLORS.festiveGoldRim, [projectHeadEllipsoid(rig, hat.pom, 0.4)]);
    fillHullChain(ctx, COLORS.festiveGold, [pomH]);
    const pHi = project(rig.hp(-1.0, hat.baseY + 13.0, hat.baseZ + 1.2));
    ctx.fillStyle = COLORS.festiveGoldHi;
    ctx.beginPath();
    ctx.arc(pHi.x, pHi.y, 1.25, 0, TAU);
    ctx.fill();
  }

  function paintSingleEar(ctx, rig, breed, earSegs) {
    const ha = rig.headAxes;
    if (breed.earType === 'floppy') {
      fillHullChain(ctx, breed.earCol, earSegs.map(s => projectHeadEllipsoid(rig, s, 0.55)));
    } else if (breed.earType === 'upright') {
      fillHullChain(ctx, breed.earCol, earSegs.map(s => projectHeadEllipsoid(rig, s, 0.25)));
      if (breed.innerEar) {
        const earFwd = ha.z.y * SIN_E + ha.z.z * COS_E;
        const innerAlpha = smooth(earFwd / breed.headScale, 0.12, 0.45);
        if (innerAlpha > 0.02) {
          const inner = earSegs.slice(1, earSegs.length - 1).map(s => ({ ...s, z: s.z + s.th * 0.55, hw: s.hw * 0.54, hh: s.hh * 0.75, th: s.th * 0.4 }));
          ctx.save(); ctx.globalAlpha *= innerAlpha;
          fillHullChain(ctx, breed.innerEar, inner.map(s => projectHeadEllipsoid(rig, s, 0.1)));
          ctx.restore();
        }
      }
    } else if (breed.earType === 'tipped') {
      fillHullChain(ctx, breed.earCol, earSegs.map(s => projectHeadEllipsoid(rig, s, 0.25)));
      const earFwd = ha.z.y * SIN_E + ha.z.z * COS_E;
      const innerAlpha = smooth(earFwd / breed.headScale, 0.15, 0.5);
      if (innerAlpha > 0.02 && breed.innerEar) {
        const lower = earSegs.slice(4, earSegs.length - 1).map(s => ({ ...s, z: s.z + s.th * 0.45, hw: s.hw * 0.5, hh: s.hh * 0.7, th: s.th * 0.4 }));
        ctx.save(); ctx.globalAlpha *= innerAlpha * 0.75;
        fillHullChain(ctx, breed.innerEar, lower.map(s => projectHeadEllipsoid(rig, s, 0.1)));
        ctx.restore();
      }
      fillHullChain(ctx, breed.earCol, earSegs.slice(0, 4).map(s => projectHeadEllipsoid(rig, s, 0.35)));
    }
  }

  // 严格按 3D 深度分层绘制全部身体部位与品种花纹：
  // 远侧尾巴 → 远侧腿(含白袜) → [背向头] → 躯干(含胸毛/柯基白屁屁) → 近侧腿(含白袜) → [围巾前层] → [正向头] → 近侧尾巴
  // 彻底消除：1) 从右往左闪出白肚子 2) 四肢与躯干移动穿模 3) 远侧脚白袜穿透肚皮
  function paintDogMarkings(ctx, rig, pose, breed, timeSec, bodyLoops, scarf) {
    const pat = breed.pattern;
    const viewW = V(0, SIN_E, COS_E), ha = rig.headAxes, sk = breed.skull;
    const headFacing = dot(ha.z, viewW) / breed.headScale;
    const open = clamp(pose.mouth.open || 0, 0, 1.1);
    const scA = (v, s) => V(v.x * s, v.y * s, v.z * s);

    // 1. 独立部件绘制：单条腿（完整主毛色 + 贴合该腿轮廓的白袜，互不越界）
    const drawOneLeg = (idx, L) => {
      const legHull = partHullSpecs(rig, breed, 1 + idx);
      fillHullChain(ctx, breed.fur, legHull);
      if (pat.socks) {
        const sockH = pat.sockH || 0.36;
        const b = breed.body;
        const sockChain = [
          projectWorldCircle(lerpV(L.paw, L.knee, sockH), b.paw + 0.65),
          projectWorldCircle(L.paw, b.paw + 0.85),
          projectWorldCircle(L.foot, b.foot[1] * 0.86)
        ];
        // 将白袜严格裁切在这条腿的自身轮廓里，绝不溢出到躯干或另一条腿上
        ctx.save();
        traceHullChainPath(ctx, legHull);
        ctx.clip();
        fillHullChain(ctx, breed.cream, sockChain);
        ctx.restore();
      }
    };

    // 2. 独立部件绘制：完整尾巴（主毛色 + 奶油尾尖）
    const drawTail = () => {
      const tailHull = partHullSpecs(rig, breed, PART_TAIL);
      fillHullChain(ctx, breed.fur, tailHull);
      if (breed.tail.tipCream) {
        const tArr = rig.tail, n = tArr.length;
        const slice = tArr.slice(max(0, n - (breed.label === '柯基' ? n : 4)));
        ctx.save();
        traceHullChainPath(ctx, tailHull);
        ctx.clip();
        fillHullChain(ctx, breed.cream, slice.map((pt, idx) =>
          projectWorldCircle(pt, rig.tailR(max(0, n - slice.length) + idx) + 0.8)
        ));
        ctx.restore();
      }
    };

    // 3. 独立部件绘制：完整躯干+颈部（统一用精确 3D 球冠绘制胸毛/白屁屁，彻底消除 2D 围脖球在侧面穿出肩后）
    const drawTorso = () => {
      const torsoHull = partHullSpecs(rig, breed, 'bodyFull');
      fillHullChain(ctx, breed.fur, torsoHull);

      const spineDir = nrm(sub(rig.chest, rig.pelvis), V(0, 1, 0));
      const side = nrm(cross(rig.back, spineDir), V(1, 0, 0));
      const halfL = len(sub(rig.chest, rig.pelvis)) * 0.5;
      const bCfg = breed.body, up = rig.up;
      const rB = mix(bCfg.mid[0], bCfg.mid[1], up);
      const torsoC = lerpV(rig.pelvis, rig.chest, 0.54);
      const torsoEll = makeEllipsoidFrame(torsoC, scA(side, rB * 1.02), scA(rig.back, rB * 1.02), scA(spineDir, halfL + rB * 1.02));

      ctx.save();
      traceHullChainPath(ctx, torsoHull);
      ctx.clip();

      if (pat.chestBib) {
        // 严格定位在胸前前端（肩关节之前），边牧略向上包裹前喉，纯侧面绝不伸到肩后穿模
        const dir = pat.tallBib ? [0, -0.06, 0.998] : [0, -0.22, 0.975];
        const rad = pat.tallBib ? 0.62 : 0.64;
        drawSphericalCap(ctx, torsoEll, dir, rad, breed.cream, 32);
      }
      if (pat.whiteRump) {
        // 柯基招牌奶油白圆屁屁（精准定位在骨盆正后方，左右对称）
        drawSphericalCap(ctx, torsoEll, [0, -0.14, -0.99], 0.62, breed.cream, 28);
      }
      ctx.restore();
    };

    // 4. 独立部件绘制：头部 + 脸纹 + 吻部/口腔/吐舌/鼻头 + 远近双耳
    const drawHeadGroup = () => {
      const muzzleCol = pat.softMuzzle ? '#F4D594' : breed.cream;
      const headEll = makeEllipsoidFrame(rig.head, scA(ha.x, sk[0] * 1.02), scA(ha.y, sk[1] * 1.02), scA(ha.z, sk[2] * 1.02));
      const skullHull = [projectHeadEllipsoid(rig, { x: 0, y: 0, z: 0, r: sk }, 0.35)];

      const drawFaceMarks = () => {
        ctx.save();
        traceHullChainPath(ctx, skullHull);
        ctx.clip();
        if (pat.cheekMask) {
          drawSphericalCap(ctx, headEll, [0.56, -0.46, 0.69], 0.60, breed.cream);
          drawSphericalCap(ctx, headEll, [-0.56, -0.46, 0.69], 0.60, breed.cream);
        }
        if (pat.huskyMask) {
          drawSphericalCap(ctx, headEll, [0.52, -0.18, 0.83], 0.64, breed.cream);
          drawSphericalCap(ctx, headEll, [-0.52, -0.18, 0.83], 0.64, breed.cream);
          drawSphericalCap(ctx, headEll, [0, -0.42, 0.91], 0.60, breed.cream);
          drawSphericalCap(ctx, headEll, [0, 0.44, 0.90], 0.24, breed.fur);
        }
        if (pat.brows) {
          drawSphericalCap(ctx, headEll, [0.27, 0.56, 0.78], 0.13, breed.cream);
          drawSphericalCap(ctx, headEll, [-0.27, 0.56, 0.78], 0.13, breed.cream);
        }
        if (pat.blaze) {
          const segs = pat.huskyMask
            ? [[0.04, 0.13], [0.24, 0.11], [0.54, 0.10], [0.68, 0.08]]
            : [[0.02, 0.14], [0.22, 0.13], [0.42, 0.11], [0.58, 0.09]];
          for (const [el, rad] of segs) {
            drawSphericalCap(ctx, headEll, [0, sin(el), cos(el)], rad, breed.cream);
          }
        }
        ctx.restore();
      };

      const drawMuzzleGroup = () => {
        const mList = breed.muzzle.slice(1).map(m => projectHeadEllipsoid(rig, m, 0.7));
        const noseH = [projectHeadEllipsoid(rig, breed.nose, 0.2)];
        const jawSpec = open > 0.04 ? jawEllipsoidSpec(pose, breed) : null;

        const drawMouthAndTongue = () => {
          if (!jawSpec) return;
          fillHullChain(ctx, muzzleCol, [projectHeadEllipsoid(rig, breed.muzzle[1], 0.5), projectHeadEllipsoid(rig, jawSpec, 0.6)]);
          const mouthSpec = [
            { x: 0, y: -9.0, z: 17.5, r: [5.4, 1.8, 2.8] },
            { x: 0, y: -9.2, z: 25.2, r: [6.4, 2.6, 4.6] },
            { x: 0, y: jawSpec.y + 2.5, z: jawSpec.z + 0.2, r: [5.4, 1.8, 3.6] }
          ];
          fillHullChain(ctx, COLORS.mouth, mouthSpec.map(s => projectHeadEllipsoid(rig, s, 0.2)));
          if (open > 0.15) {
            const tongue = tongueEllipsoidSpecs(pose, breed, jawSpec, timeSec);
            fillHullChain(ctx, COLORS.tongue, tongue.map(s => projectHeadEllipsoid(rig, s, 0.2)));
          }
        };

        if (headFacing < -0.1) {
          fillHullChain(ctx, COLORS.nose, noseH);
          drawMouthAndTongue();
          fillHullChain(ctx, muzzleCol, mList);
        } else {
          drawMouthAndTongue();
          fillHullChain(ctx, muzzleCol, mList);
          fillHullChain(ctx, COLORS.nose, noseH);
          if (headFacing > 0.25) {
            const np = project(rig.hp(breed.nose.x - 1.0, breed.nose.y + 1.2, breed.nose.z + 2.0));
            ctx.fillStyle = 'rgba(255,255,255,0.28)';
            ctx.beginPath(); ctx.ellipse(np.x, np.y, 1.7, 1.0, -0.3, 0, TAU); ctx.fill();
          }
        }
      };

      const ears = [{ side: 1, segs: rig.earLSegs }, { side: -1, segs: rig.earRSegs }].map(e => {
        const mid = e.segs[e.segs.length >> 1];
        return { ...e, depth: project(rig.hp(mid.x, mid.y, mid.z)).depth };
      }).sort((a, b) => a.depth - b.depth);
      const hDepth = project(rig.head).depth;

      const paintEar = e => paintSingleEar(ctx, rig, breed, e.segs);

      if (headFacing < 0) drawMuzzleGroup();
      for (const e of ears) if (e.depth < hDepth) paintEar(e);
      fillHullChain(ctx, breed.fur, skullHull);
      if (headFacing >= -0.15) drawFaceMarks();
      if (headFacing >= 0) drawMuzzleGroup();
      for (const e of ears) if (e.depth >= hDepth) paintEar(e);
    };

    // 5. 严格 3D 水平深度分层组装：
    //    - 腿部仅用纯肩/髋挂点(L.hip.z + 前后身体方向偏移)判定前后，全步态周期内 100% 稳定绝不跳变穿模
    //    - 尾巴以尾根+中段平均深度对比骨盆，彻底消除卷尾/正下方尾巴前后翻转
    const headZ = rig.head.z;
    const chestZ = rig.chest.z;
    const pelvisZ = rig.pelvis.z;
    const bodyFwdZ = nrm(sub(rig.chest, rig.pelvis), V(0, 0, 1)).z;
    const tailMidZ = rig.tail[0].z * 0.65 + rig.tail[rig.tail.length >> 1].z * 0.35;

    const legItems = LEG_NAMES.map((name, idx) => {
      const L = rig.legs[name];
      const refZ = L.front ? chestZ : pelvisZ;
      const mountZ = L.hip.z + (L.front ? bodyFwdZ * 2.0 : -bodyFwdZ * 2.0);
      const legZ = (L.hip.z + L.knee.z + L.paw.z) / 3;
      return {
        idx, L, legZ,
        near: mountZ >= refZ,
        raisedFront: L.front && pose[name].y > 14 && legZ > headZ
      };
    }).sort((a, b) => a.legZ - b.legZ);

    const tailInFront = tailMidZ > pelvisZ;
    const headBehindBody = headZ < chestZ - 2.0;

    const drawClipped = fn => {
      ctx.save();
      traceSmoothLoops(ctx, bodyLoops);
      ctx.clip();
      fn();
      ctx.restore();
    };

    // 远侧围巾半环（绕颈背侧，在躯干后方）
    if (scarf) drawScarfLayer(ctx, scarf, 'back');

    drawClipped(() => {
      // A) 远侧尾巴（在骨盆后方）
      if (!tailInFront) drawTail();

      // B) 远侧腿（完全绘制在躯干后面，被躯干严实遮挡）
      for (const item of legItems) if (!item.near) drawOneLeg(item.idx, item.L);

      // C) 背对镜头时：先画头骨，再由后背躯干盖住下沿
      if (headBehindBody) drawHeadGroup();

      // D) 躯干主体（含精准 3D 球冠胸毛 / 柯基白屁屁）
      drawTorso();

      // E) 近侧腿（完整画在躯干之前，按前后排序，绝不穿模）
      for (const item of legItems) if (item.near && !item.raisedFront) drawOneLeg(item.idx, item.L);
    });

    // 喜庆红围巾前层与垂坠飘带：位于躯干/近侧腿之前，正向时自然收在头部下巴与垂耳之后
    if (scarf && !headBehindBody) drawScarfLayer(ctx, scarf, 'front');

    drawClipped(() => {
      // F) 正向/侧向头部（稳稳压住胸口上沿、近侧肩部与围巾上缘）
      if (!headBehindBody) drawHeadGroup();

      // G) 高举拍爪且比头部更靠前的前爪
      for (const item of legItems) if (item.near && item.raisedFront) drawOneLeg(item.idx, item.L);

      // H) 近侧尾巴（在骨盆前方，如背对镜头、尾巴在正下方时）
      if (tailInFront) drawTail();
    });

    // 背对镜头时：后颈围巾压在头骨与后背交界处（不遮挡近侧尾巴）
    if (scarf && headBehindBody) {
      drawScarfLayer(ctx, scarf, 'front');
      if (tailInFront) drawClipped(() => drawTail());
    }
  }

  // 第 6 层：3D 球面贴花眼睛（支持哈士奇冰蓝虹膜 / 边牧琥珀眼 / 柯基金毛温柔黑瞳）
  function drawEyes(ctx, rig, pose, breed, viewScale) {
    const eyes = pose.eyes, open = clamp(eyes.open, 0, 1.2), happy = clamp(eyes.happy || 0, 0, 1);
    const minW = 0.95 / max(1, viewScale);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const baseAlpha = ctx.globalAlpha;

    for (const side of [1, -1]) {
      const decal = makeSkullDecal(rig, breed, side * breed.eyeAz + clamp(eyes.lookX || 0, -1, 1) * 0.09, breed.eyeEl + clamp(eyes.lookY || 0, -1, 1) * 0.08);
      const vis = smooth(decal(0, 0).f, 0.08, 0.26);
      if (vis <= 0) continue;
      ctx.globalAlpha = baseAlpha * vis;
      const closed = max(happy, 1 - smooth(open, 0.3, 0.55));
      const pts = [], N = 28, S = min(open, 1);
      let topK = S > 0.12 ? mix(0.3, 1, (S - 0.12) / 0.88) : mix(-0.5, 0.3, S / 0.12);
      let botK = mix(-0.5, -1, min(1, S / 0.3));
      topK = mix(topK, 0.62, happy); botK = mix(botK, 0.62, happy);
      const yOff = mix(mix(1.2, 0, S), -2.0, happy), R = breed.eyeR;

      for (let i = 0; i < N; i++) {
        const a = (i / N) * TAU, sa = sin(a);
        pts.push(decal(cos(a) * R * mix(1, 1.05, max(happy, 1 - S)), yOff + R * (sa > 0 ? topK * sa : -botK * sa)));
      }
      const okPts = pts.filter(p => p.ok);
      if (okPts.length < 2) continue;

      if (closed <= 0.5 && okPts.length > 5) {
        if (breed.iris) {
          // 哈士奇冰蓝虹膜 / 边牧琥珀虹膜 + 内圈乌黑瞳孔
          ctx.fillStyle = breed.iris;
          ctx.beginPath();
          okPts.forEach((p, i) => (i ? ctx.lineTo(p.u, p.v) : ctx.moveTo(p.u, p.v)));
          ctx.closePath(); ctx.fill();

          const pPts = [];
          const pR = R * 0.56;
          for (let i = 0; i < 20; i++) {
            const a = (i / 20) * TAU, sa = sin(a);
            const pt = decal(cos(a) * pR, yOff + pR * (sa > 0 ? topK * sa : -botK * sa));
            if (pt.ok) pPts.push(pt);
          }
          if (pPts.length > 4) {
            ctx.fillStyle = breed.pupil;
            ctx.beginPath();
            pPts.forEach((p, i) => (i ? ctx.lineTo(p.u, p.v) : ctx.moveTo(p.u, p.v)));
            ctx.closePath(); ctx.fill();
          }
        } else {
          ctx.fillStyle = breed.pupil;
          ctx.beginPath();
          okPts.forEach((p, i) => (i ? ctx.lineTo(p.u, p.v) : ctx.moveTo(p.u, p.v)));
          ctx.closePath(); ctx.fill();
        }
        const shine = decal(side * 1.4, 1.6);
        if (shine.ok) {
          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath(); ctx.arc(shine.u, shine.v, 1.4, 0, TAU); ctx.fill();
        }
      }

      const avgF = okPts.reduce((s, p) => s + p.f, 0) / okPts.length;
      ctx.strokeStyle = closed > 0.5 ? breed.lid : breed.eye;
      ctx.lineWidth = max(minW, (breed.iris ? 1.55 : 1.45) * mix(1, 1.15, happy) * (0.45 + 0.55 * clamp(avgF * 1.15, 0, 1)));
      ctx.beginPath();
      if (okPts.length === N) { pts.forEach((p, i) => (i ? ctx.lineTo(p.u, p.v) : ctx.moveTo(p.u, p.v))); ctx.closePath(); }
      else { let on = false; for (const p of pts) { if (p.ok) { on ? ctx.lineTo(p.u, p.v) : ctx.moveTo(p.u, p.v); on = true; } else on = false; } }
      ctx.stroke();
    }
    ctx.globalAlpha = baseAlpha;
  }

  function drawSelfOcclusionRim(ctx, rig, breed, viewScale) {
    const strokeW = max(0.85, 1.1 / max(1, viewScale));
    ctx.fillStyle = breed.rim;
    ctx.beginPath();
    for (const ch of chains) {
      if (!ch.rim) continue;
      const rimType = ch.rim, selfBit = 1 << ch.part;
      const mask = rimType === 1 ? selfBit : rimType === 2 ? selfBit | (1 << PART_EARL) | (1 << PART_EARR) : selfBit | (1 << PART_SKULL);
      const dLo = rimType === 3 ? 3.5 : rimType === 2 ? 0.8 : 0.6;
      const dHi = rimType === 3 ? 12.0 : rimType === 2 ? 5.0 : 3.6;
      const earTip = rimType === 3 && breed.earType === 'upright' ? project(ch.part === PART_EARL ? rig.earLTip : rig.earRTip) : null;

      for (const poly of extractContours(partGrid[ch.part], 0, 2, partBox(ch.part))) {
        const n = poly.length / 2;
        let w = new Float32Array(n), nx = new Float32Array(n), ny = new Float32Array(n), any = false;
        for (let i = 0; i < n; i++) {
          const i0 = (i - 2 + n) % n, i1 = (i + 2) % n;
          const dx = poly[i1 * 2] - poly[i0 * 2], dy = poly[i1 * 2 + 1] - poly[i0 * 2 + 1], dl = hypot(dx, dy) || 1;
          nx[i] = dy / dl; ny[i] = -dx / dl;
          const ux = poly[i * 2], uy = poly[i * 2 + 1];
          let localD = 0, sumW = 0;
          for (let k = 0; k < eCount; k++) {
            if (ePart[k] !== ch.part) continue;
            const ox = ux - eX[k], oy = uy - eY[k], dist = sqrt(ox * ox + oy * oy) - eMeanR[k];
            if (dist > 12) continue;
            const kw = dist > 0 ? Math.exp(-dist / 1.5) : 1;
            localD += kw * (eD[k] + eKU[k] * ox + eKV[k] * oy); sumW += kw;
          }
          if (sumW < 1e-8) continue;
          localD /= sumW;
          const bgD = depthAt(ux + nx[i] * 0.6, uy + ny[i] * 0.6, mask);
          const gx = clamp(Math.round((ux - gX0) / gStep), 0, gW - 1), gy = clamp(Math.round((uy - gY0) / gStep), 0, gH - 1);
          const insideBody = -totalGrid[gy * gW + gx];
          if (bgD > -1e8 && bgD < localD + 0.4) {
            const tipFade = earTip ? 1 - smooth(hypot(ux - earTip.x, uy - earTip.y), 7, 15) : 1;
            w[i] = smooth(localD - bgD, dLo, dHi) * smooth(insideBody, 0.8, 2.6) * tipFade;
            if (w[i] > 0) any = true;
          }
        }
        if (!any) continue;
        const rad = max(1, Math.round(2.4 / gStep));
        const morph = fn => { const out = new Float32Array(n); for (let i = 0; i < n; i++) { let v = w[i]; for (let k = -rad; k <= rad; k++) v = fn(v, w[(i + k + n) % n]); out[i] = v; } w = out; };
        morph(max); morph(min); morph(min); morph(max);
        for (let pass = 0; pass < 2; pass++) { const out = new Float32Array(n); for (let i = 0; i < n; i++) { let sum = 0; for (let k = -rad; k <= rad; k++) sum += w[(i + k + n) % n]; out[i] = sum / (2 * rad + 1); } w = out; }
        let off = 0; while (off < n && w[off] > 0.04) off++; if (off === n) off = 0;
        for (let i = 0; i < n; ) {
          if (w[(off + i) % n] <= 0.04) { i++; continue; }
          let j = i, arcLen = 0, peak = 0;
          while (j < n && w[(off + j) % n] > 0.04) {
            const a = (off + j) % n, b = (a + 1) % n;
            arcLen += hypot(poly[b * 2] - poly[a * 2], poly[b * 2 + 1] - poly[a * 2 + 1]);
            peak = max(peak, w[a]); j++;
          }
          if (arcLen > 8 && peak > 0.42) {
            for (let k = i; k < j; k++) { const id = (off + k) % n; k === i ? ctx.moveTo(poly[id * 2], poly[id * 2 + 1]) : ctx.lineTo(poly[id * 2], poly[id * 2 + 1]); }
            for (let k = j - 1; k >= i; k--) { const id = (off + k) % n, tw = w[id] * strokeW; ctx.lineTo(poly[id * 2] - nx[id] * tw, poly[id * 2 + 1] - ny[id] * tw); }
            ctx.closePath();
          }
          i = j;
        }
      }
    }
    ctx.fill();
  }

  const GLYPHS = {
    W: [11.5, [[0, 0], [2.6, 10], [5.8, 2.8], [8.8, 9.8], [11.6, -0.3]]],
    O: [9.0, [[5.0, 0], [1.4, 1.0], [0, 5.0], [1.6, 9.2], [5.0, 10.0], [8.4, 8.2], [9.0, 4.2], [7.2, 0.7], [4.2, 0.1]]],
    F: [6.4, [[6.4, 0], [0.4, 0.2], [0.1, 10.2]], [[0, 5.1], [5.0, 4.7]]],
    A: [8.4, [[0, 10.2], [4.3, -0.2], [8.5, 10.0]], [[1.8, 6.7], [6.8, 6.3]]],
    R: [7.0, [[0.3, 10.2], [0.2, 0.1]], [[0, 0.3], [4.4, -0.1], [6.3, 2.3], [4.2, 5.0], [0.4, 5.4]], [[2.8, 5.3], [6.9, 10.1]]],
    '!': [1.6, [[0.9, -0.6], [0.5, 6.4]], [[0.3, 9.6], [0.6, 10.0]]]
  };

  function stickerStroke(ctx, drawPath, fillCol, strokeCol, lw) {
    ctx.lineJoin = ctx.lineCap = 'round';
    ctx.strokeStyle = COLORS.sticker; ctx.lineWidth = (strokeCol ? lw : 0) + 2.8; drawPath(); ctx.stroke();
    if (fillCol) { ctx.fillStyle = fillCol; drawPath(); ctx.fill(); }
    if (strokeCol) { ctx.strokeStyle = strokeCol; ctx.lineWidth = lw; drawPath(); ctx.stroke(); }
  }

  function drawFx(ctx, rig, pose, breed) {
    const fx = pose.fx, head2d = project(rig.head), ph = ((fx.phase || 0) % 1 + 1) % 1;
    ctx.save();
    if (fx.zzz > 0.01) {
      for (let i = 0; i < 3; i++) {
        const u = (ph + i / 3) % 1, a = smooth(u, 0, 0.18) * (1 - smooth(u, 0.72, 1)) * fx.zzz;
        if (a < 0.02) continue;
        const sz = mix(2.6, 5.6, u);
        ctx.globalAlpha = a; ctx.save();
        ctx.translate(head2d.x + 18 + u * 18 + sin(u * 7) * 2.2, head2d.y - 20 - u * 30);
        ctx.rotate(-0.14 + 0.1 * sin(u * 6));
        stickerStroke(ctx, () => { ctx.beginPath(); ctx.moveTo(-sz * 0.8, -sz); ctx.lineTo(sz * 0.8, -sz); ctx.lineTo(-sz * 0.8, sz); ctx.lineTo(sz * 0.8, sz); }, null, '#3a3a3a', mix(1.5, 2.2, u));
        ctx.restore();
      }
    }
    if (fx.hearts > 0.01) {
      for (let i = 0; i < 3; i++) {
        const u = (ph + i / 3) % 1, a = smooth(u, 0, 0.15) * (1 - smooth(u, 0.7, 1)) * fx.hearts;
        if (a < 0.02) continue;
        const side = i === 1 ? -1 : 1, sz = mix(2.6, 4.6, smooth(u, 0, 0.5));
        ctx.globalAlpha = a; ctx.save();
        ctx.translate(head2d.x + side * (24 + 9 * u + 2.5 * sin(u * 9 + i)), head2d.y - 16 - u * 30);
        ctx.rotate(0.15 * sin(u * 8 + i)); ctx.scale(sz, sz);
        const path = () => {
          ctx.beginPath(); ctx.moveTo(0, 1);
          ctx.bezierCurveTo(-1.5, -0.05, -1.15, -1.15, -0.5, -1.05); ctx.bezierCurveTo(-0.2, -1, 0, -0.75, 0, -0.5);
          ctx.bezierCurveTo(0, -0.75, 0.2, -1, 0.5, -1.05); ctx.bezierCurveTo(1.15, -1.15, 1.5, -0.05, 0, 1); ctx.closePath();
        };
        ctx.lineJoin = 'round'; ctx.strokeStyle = COLORS.sticker; ctx.lineWidth = 2.6 / sz; path(); ctx.stroke();
        ctx.fillStyle = breed._festive ? (i === 1 ? COLORS.festiveGold : COLORS.festiveRedHi) : COLORS.amber; path(); ctx.fill();
        ctx.restore();
      }
    }
    for (const [legKey, impact] of [['legFL', fx.impactL || 0], ['legFR', fx.impactR || 0]]) {
      if (impact <= 0.01) continue;
      const f = rig.legs[legKey].foot, fwd = rig.F.dir(V(0, 0, 1)), ang0 = atan2(fwd.x, fwd.z);
      const rIn = 11 + (1 - impact) * 7, rLen = 3 + 5 * impact;
      ctx.globalAlpha = clamp(impact * 1.8, 0, 1); ctx.lineCap = 'round';
      for (const pass of [0, 1]) {
        ctx.beginPath();
        for (let d = -2; d <= 2; d++) {
          const a = ang0 + d * 0.62, k = d & 1 ? 0.62 : 1;
          ctx.moveTo(f.x + sin(a) * rIn, (f.z + cos(a) * rIn) * SIN_E - pose.root.y * COS_E);
          ctx.lineTo(f.x + sin(a) * (rIn + rLen * k), (f.z + cos(a) * (rIn + rLen * k)) * SIN_E - pose.root.y * COS_E);
        }
        ctx.strokeStyle = pass ? '#2b2b2b' : COLORS.sticker; ctx.lineWidth = pass ? 2.0 : 4.4; ctx.stroke();
      }
    }
    if (fx.bark > 0.04) {
      const txt = breed.word + '!', s = mix(0.42, 1.0, smooth(fx.bark, 0.04, 0.45)), boil = (fx.boil || 0) * 19, gap = 2.6;
      const totalW = [...txt].reduce((acc, ch) => acc + GLYPHS[ch][0] + gap, -gap);
      const rx = (totalW * 0.5 + 10) * s, ry = 13 * s;
      const faceSide = clamp((rig.headAxes.z.x / breed.headScale) * 1.4, -1, 1);
      const bx = head2d.x + faceSide * 24, by = head2d.y - 54;
      const drawCloud = (cx, cy, w, h, seed, lw) => {
        ctx.beginPath();
        for (let i = 0; i <= 40; i++) {
          const a = (i / 40) * TAU, wobble = 1 + 0.045 * (sin(2 * a + seed) * 0.5 + sin(3 * a + seed * 1.7) * 0.35);
          const ca = cos(a), sa = sin(a);
          const px = cx + Math.sign(ca) * Math.pow(abs(ca), 0.88) * w * wobble;
          const py = cy + Math.sign(sa) * Math.pow(abs(sa), 0.88) * h * wobble;
          i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
        }
        ctx.closePath(); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.strokeStyle = COLORS.ink; ctx.lineWidth = lw; ctx.stroke();
      };
      ctx.globalAlpha = smooth(fx.bark, 0.04, 0.35); ctx.lineJoin = ctx.lineCap = 'round';
      drawCloud(bx - faceSide * 6 * s, by + ry + 10 * s, 2.6 * s, 2.2 * s, 4.1 + boil, 1.5 * s);
      drawCloud(bx - faceSide * 2.5 * s, by + ry + 4.4 * s, 4.2 * s, 3.2 * s, 1.3 + boil, 1.8 * s);
      drawCloud(bx, by, rx, ry, 0.6 + boil, 2.5 * s);
      let cursor = bx - totalW * 0.5 * s;
      ctx.strokeStyle = COLORS.ink; ctx.lineWidth = 2.2 * s;
      for (let ci = 0; ci < txt.length; ci++) {
        const [gw, ...strokes] = GLYPHS[txt[ci]];
        const tilt = ((ci % 2 ? 4 : -4) + sin(ci * 7 + boil) * 2) * DEG, ct = cos(tilt), st = sin(tilt);
        for (const stPts of strokes) {
          ctx.beginPath();
          stPts.forEach(([x, y], pi) => {
            const lx = (x - gw * 0.5) * s, ly = (y - 5) * s;
            const px = cursor + gw * 0.5 * s + lx * ct - ly * st, py = by + lx * st + ly * ct;
            pi === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
          });
          ctx.stroke();
        }
        cursor += (gw + gap) * s;
      }
    }
    ctx.restore();
  }

  function drawXRay(ctx, rig) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)'; ctx.lineWidth = 0.8;
    for (let i = 0; i < eCount; i++) {
      const b = i * N_DIR; ctx.beginPath();
      for (let d = 0; d < N_DIR; d += 2) d === 0 ? ctx.moveTo(supX[b + d], supY[b + d]) : ctx.lineTo(supX[b + d], supY[b + d]);
      ctx.closePath(); ctx.stroke();
    }
    const drawBone = (pts, col) => {
      ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath();
      pts.forEach((p, i) => { const q = project(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.stroke();
      for (const p of pts) { const q = project(p); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(q.x, q.y, 2.0, 0, TAU); ctx.fill(); ctx.lineWidth = 0.9; ctx.stroke(); }
    };
    ctx.lineCap = ctx.lineJoin = 'round';
    drawBone([rig.chest, rig.legs.legFL.hip, rig.legs.legFL.knee, rig.legs.legFL.paw, rig.legs.legFL.foot], '#38bdf8');
    drawBone([rig.pelvis, rig.legs.legBL.hip, rig.legs.legBL.knee, rig.legs.legBL.paw, rig.legs.legBL.foot], '#38bdf8');
    drawBone([rig.chest, rig.legs.legFR.hip, rig.legs.legFR.knee, rig.legs.legFR.paw, rig.legs.legFR.foot], '#fb7185');
    drawBone([rig.pelvis, rig.legs.legBR.hip, rig.legs.legBR.knee, rig.legs.legBR.paw, rig.legs.legBR.foot], '#fb7185');
    drawBone([rig.pelvis, ...rig.tail], '#c084fc');
    drawBone([rig.head, rig.earLTip], '#4ade80');
    drawBone([rig.head, rig.earRTip], '#4ade80');
    drawBone([rig.pelvis, rig.mid, rig.chest, rig.head], '#facc15');
    ctx.restore();
  }

  function renderDog(ctx, pose, breed, opts) {
    const rig = solveRig(pose, breed);
    buildEllipsoids(rig, pose, breed, opts.timeSec);
    buildSDF(rig, breed);
    const festive = !!opts.festive;
    const scarf = festive ? buildScarfGeometry(rig, pose, breed, opts.timeSec) : null;

    ctx.save();
    ctx.translate(opts.x, opts.y);
    ctx.scale(opts.scale, opts.scale);

    drawShadow(ctx, pose);

    const outlineLoops = extractContours(totalGrid, 3.2, 5);
    ctx.fillStyle = COLORS.sticker;
    traceSmoothLoops(ctx, outlineLoops);
    ctx.fill();

    // 新年贺岁皮肤：为红围巾与小红帽补全统一的贴纸白边
    if (festive) {
      drawScarfLayer(ctx, scarf, 'sticker');
      drawFestiveHat(ctx, rig, breed, true);
    }

    const bodyLoops = extractContours(totalGrid, 0, 1);
    ctx.fillStyle = breed.fur;
    traceSmoothLoops(ctx, bodyLoops);
    ctx.fill();

    paintDogMarkings(ctx, rig, pose, breed, opts.timeSec, bodyLoops, scarf);

    drawEyes(ctx, rig, pose, breed, opts.scale);
    drawSelfOcclusionRim(ctx, rig, breed, opts.scale);

    // 新年小红帽：戴在两耳之间的头顶，侧/背视角若近侧立耳靠前则回盖近耳保持真 3D 遮挡
    if (festive) {
      const hat = buildHatSpecs(breed);
      const hatDepth = project(rig.hp(0, hat.baseY + 4.5, hat.baseZ)).depth;
      drawFestiveHat(ctx, rig, breed, false);
      if (breed.earType !== 'floppy') {
        for (const segs of [rig.earLSegs, rig.earRSegs]) {
          const mid = segs[segs.length >> 1];
          const earDepth = project(rig.hp(mid.x, mid.y, mid.z)).depth;
          if (earDepth > hatDepth + 1.2) {
            ctx.save();
            traceSmoothLoops(ctx, bodyLoops);
            ctx.clip();
            paintSingleEar(ctx, rig, breed, segs);
            ctx.restore();
          }
        }
      }
    }

    breed._festive = festive;
    drawFx(ctx, rig, pose, breed);
    breed._festive = false;
    if (opts.xray) drawXRay(ctx, rig);

    ctx.restore();
  }

  // 将桌面控制器的姿态映射到 four_dogs.html 的四大犬种骨架：
  // - 柯基短腿长身（low/long）与四肢前后拉宽（±dz * 0.88）与 four_dogs.html 保持一致；
  // - 尾巴抬起/卷曲按品种配置修正，趴卧和坐下时自动撤销；
  // - 喘气伸舌（pant）与叫声气泡（bark）对齐 four_dogs.html；
  // - 支持 festive: true 开启新年贺岁皮肤（小红帽 + 红围巾）。
  globalThis.drawFourDogs = function (ctx, source, { x = 0, y = 0, scale = 1, timeSec = 0, breed: breedKey, xray = false, festive = false } = {}) {
    const key = breedKey || (typeof CatRig !== 'undefined' && CatRig.coat) || 'corgi';
    const breed = BREEDS[key] || BREEDS.corgi;
    const standFactor = smooth(source.pelvis.y, 12, 22);
    const dy = breed.legs.low ? -breed.legs.low * standFactor : 0;
    const dz = breed.legs.low ? breed.legs.long * standFactor : 0;
    const legDz = dz * 0.88;
    const tail = source.tail;
    const raisedWeight = smooth(tail.lift, 0, 35 * DEG);
    const barkAmt = source.fx.bark ?? source.fx.meow ?? 0;

    const pose = {
      ...source,
      pelvis: { ...source.pelvis, y: source.pelvis.y + dy, z: source.pelvis.z - dz },
      chest: { ...source.chest, y: source.chest.y + dy, z: source.chest.z + dz },
      head: { ...source.head, y: source.head.y + dy, z: source.head.z + dz },
      legFL: { ...source.legFL, z: source.legFL.z + legDz },
      legFR: { ...source.legFR, z: source.legFR.z + legDz },
      legBL: { ...source.legBL, z: source.legBL.z - legDz },
      legBR: { ...source.legBR, z: source.legBR.z - legDz },
      tail: {
        ...tail,
        lift: tail.lift + raisedWeight * (breed.tail.lift - 45 * DEG),
        curlUp: tail.curlUp + raisedWeight * (breed.tail.curlUp - 50 * DEG)
      },
      mouth: {
        ...source.mouth,
        pant: source.mouth.pant ?? (1 - clamp(barkAmt * 2, 0, 1))
      },
      fx: {
        ...source.fx,
        bark: barkAmt
      }
    };
    renderDog(ctx, pose, breed, { x, y, scale, xray, timeSec, festive });
  };
})();
