// CatCursor contributors (MIT) · 详见项目根目录 LICENSE
// 通用骨架和 Canvas 绘制。根据毛色找到物种，计算关节和轮廓，再投影到屏幕。犬类细节在 canine.js。
"use strict";
(function (host) {

  const defaults = {
    elev: 22,
    head: 0.8,
    headPull: 0.85,
  };
  const elevation = (defaults.elev * Math.PI) / 180;
  const sinElevation = Math.sin(elevation);
  const cosElevation = Math.cos(elevation);
  const { sin, cos, sqrt, abs, min, max, PI, hypot, atan2 } = Math;
  const TAU = PI * 2;
  const colors = {
    ink: "#050505",
    sticker: "#F6F6F3",
    rim: "#414141",
    amber: "#EAB73C",
    grey: "#8d8d8d",
    shadow: "0,0,0",
  };
  const catDimensions = {
    skull: [26, 20, 21.5],
    thigh: 11.5,
    shin: 11,
    upper: 10.5,
    fore: 10.5,
    tailN: 12,
    tailLen: 52,
    tailR0: 4.5,
    tailR1: 1.7,
    outline: 3.1,
    eyeAz: 0.485,
    eyeEl: 0.12,
    eyeR: 5.6,
    eyeW: 1.5,
    spinEl: 0.99,
    spinR: 7.4,
    spokeL: 5.4,
    spokeW: 3.5,
  };
  const coats = {
    black: {
      label: "Black cat",
      fur: colors.ink,
      rim: colors.rim,
      eye: colors.amber,
      lid: colors.amber,
      pupil: null,
      spin: [
        [255, 255, 255],
        [62, 62, 62],
      ],
      stripe: null,
      mouth: "#A32A38",
    },
    orange: {
      label: "Orange striped cat",
      fur: "#EE8E35",
      rim: "#B4520F",
      eye: "#FFF3D6",
      lid: "#4A1F06",
      pupil: "#1D0D04",
      spin: [
        [255, 255, 255],
        [190, 92, 20],
      ],
      stripe: "#C55F14",
      mouth: "#6B1420",
    },
  };
  const catModel = {
    dim: catDimensions,
    head: defaults.head,
    headPull: defaults.headPull,
    scale: 1,
    body: {
      pelvis: [14.8, 19],
      mid: [14.4, 19],
      chest: [14.6, 16.4],
      neck: [10.6, 12.6],
      front: [7.4, 6.4],
      back: [
        [8.6, 12],
        [7.2, 9.5],
      ],
      paw: 5.1,
      foot: [4.5, 7, 5.2],
    },
    earMelt: 2,
    word: "MEOW",
    eyes: true,
    mouth: true,
  };
  const animals = {
    cat: catModel,
  };
  let coatKey = "black";
  let coat = coats.black;
  let model = catModel;
  let dimensions = catDimensions;

  // 根据毛色切换当前模型和尺寸，供本次求解和绘制共用。
  function selectCoat(o) {
    coat = coats[o] || coats[coatKey];
    model = animals[coat.animal || "cat"];
    dimensions = model.dim;
  }

  // 注册物种和配色。犬类扩展在加载时调用此入口。
  function registerAnimal(name, definition) {
    const y = (animals[name] = Object.assign({}, catModel, definition, {
      dim: Object.assign({}, catDimensions, definition.dim),
      body: Object.assign({}, catModel.body, definition.body),
    }));
    for (const F in definition.coats)
      coats[F] = Object.assign(
        {
          animal: name,
          stripe: null,
        },
        definition.coats[F],
      );
    return y;
  }
  const clamp = (o, Q, y) => (o < Q ? Q : o > y ? y : o);
  const smooth = (o, Q, y) => {
    const F = clamp((o - Q) / (y - Q), 0, 1);
    return F * F * (3 - 2 * F);
  };
  const mix = (o, Q, y) => o + (Q - o) * y;
  const vec3 = (o, Q, y) => ({
    x: o,
    y: Q,
    z: y,
  });
  const addScaled = (o, Q, y = 1) => vec3(o.x + Q.x * y, o.y + Q.y * y, o.z + Q.z * y);
  const subtract = (o, Q) => vec3(o.x - Q.x, o.y - Q.y, o.z - Q.z);
  const dot = (o, Q) => o.x * Q.x + o.y * Q.y + o.z * Q.z;
  const magnitude = (o) => hypot(o.x, o.y, o.z);
  const normalize = (o, Q) => {
    const y = magnitude(o);
    return y > 1e-6 ? vec3(o.x / y, o.y / y, o.z / y) : Q || vec3(0, 0, 1);
  };
  const mixVector = (o, Q, y) => vec3(mix(o.x, Q.x, y), mix(o.y, Q.y, y), mix(o.z, Q.z, y));
  const cross = (o, Q) => vec3(o.y * Q.z - o.z * Q.y, o.z * Q.x - o.x * Q.z, o.x * Q.y - o.y * Q.x);
  const bezier = (o, Q, y, F) => {
    const J = 1 - F;
    const G = J * J;
    const X = 2 * J * F;
    const A = F * F;
    return vec3(
      o.x * G + Q.x * X + y.x * A,
      o.y * G + Q.y * X + y.y * A,
      o.z * G + Q.z * X + y.z * A,
    );
  };
  const rotate = (o, Q, y) => {
    const F = cos(y);
    const J = sin(y);
    const G = dot(o, Q) * (1 - F);
    const X = cross(Q, o);
    return vec3(
      o.x * F + X.x * J + Q.x * G,
      o.y * F + X.y * J + Q.y * G,
      o.z * F + X.z * J + Q.z * G,
    );
  };

  // 把三维点投影到画布，同时保留深度用于遮挡判断。
  const project = (o) => ({
    x: o.x,
    y: o.z * sinElevation - o.y * cosElevation,
    depth: o.z * cosElevation + o.y * sinElevation,
  });
  function rootTransform(o) {
    const Q = clamp(o.squash == null ? 1 : o.squash, 0.4, 2);
    const y = 1 / sqrt(Q);
    const F = o.pivotY || 0;
    const J = cos(o.yaw);
    const G = sin(o.yaw);
    const X = cos(o.pitch);
    const A = sin(o.pitch);
    const e = cos(o.roll);
    const a = sin(o.roll);
    const c = (p, T, R) => {
      const iA = p * e - T * a;
      const W = p * a + T * e;
      const b = W * X - R * A;
      const qA = W * A + R * X;
      return vec3(iA * J + qA * G, b, -iA * G + qA * J);
    };
    const h = {
      lift: 0,
      kx: y,
      sq: Q,
      dir: (p) => c(p.x, p.y, p.z),
      vec: (p) => c(p.x * y, p.y * Q, p.z * y),
      pt: (p) => {
        const T = c(p.x * y, p.y * Q - F, p.z * y);
        return vec3(T.x + o.x, T.y + F + o.y + h.lift, T.z + o.z);
      },
    };
    return h;
  }

  // 两段式逆向运动学。由肢体根部、爪子目标及骨长求膝盖位置。
  function solveLimb(o, Q, y, F, J) {
    let G = subtract(Q, o);
    let X = magnitude(G);
    const A = (y + F) * 0.985;
    let e = Q;
    if (X > A) {
      const R = min(X / A, 1.7);
      y *= R;
      F *= R;
      X > A * 1.7 && ((e = addScaled(o, G, (A * 1.7) / X)), (G = subtract(e, o)), (X = A * 1.7));
    }
    const a = normalize(G, vec3(0, -1, 0));
    const c = max(X, abs(y - F) + 0.5);
    let h = addScaled(J, a, -dot(J, a));
    magnitude(h) < 0.05 && (h = addScaled(vec3(0, 1, 0), a, -a.y));
    h = normalize(h, vec3(0, 1, 0));
    const p = clamp((y * y - F * F + c * c) / (2 * c), -y, y);
    const T = sqrt(max(0, y * y - p * p));
    return {
      knee: addScaled(addScaled(o, a, p), h, T),
      paw: e,
    };
  }

  // 把姿态转换成各关节和头部坐标轴，供轮廓和五官共用。
  function solvePose(pose) {
    const Q = pose;
    const y = rootTransform(Q.root);
    const F = vec3(Q.pelvis.x, Q.pelvis.y, Q.pelvis.z);
    const J = vec3(Q.chest.x, Q.chest.y, Q.chest.z);
    const G = subtract(J, F);
    const X = normalize(G);
    const A = magnitude(G);
    const e = smooth(X.y, 0.05, 0.85);
    const a = normalize(vec3(G.x, 0, max(G.z, -6) + 9 + 6 * e));
    const c = vec3(a.z, 0, -a.x);
    const h = (Yq, CA, sq, Vq, Mq, Jq) => {
      const sV = cos(Jq);
      const CV = sin(Jq);
      const cV = CA * sq;
      const UV = -Vq;
      const dV = cV * sV - UV * CV;
      const GV = cV * CV + UV * sV;
      return addScaled(addScaled(vec3(Yq.x, Yq.y + GV, Yq.z), c, dV), a, Mq);
    };
    let p = vec3(-a.x * e, 1 - e, -a.z * e);
    p = normalize(addScaled(p, X, -dot(p, X)), vec3(0, 1, 0));
    const T = clamp(1.5 + (28 - A) * 0.35, -2, 7);
    const R = addScaled(mixVector(F, J, 0.5), p, T);
    const iA = 8 - min(y.pt(F).y - Q.root.y, y.pt(J).y - Q.root.y);
    y.lift = max(0, iA);
    const W = Q.head;
    const b = cos(W.yaw);
    const qA = sin(W.yaw);
    const i = cos(W.pitch);
    const I = sin(W.pitch);
    const E = cos(W.roll);
    const S = sin(W.roll);
    const U = (Yq, CA, sq) => {
      const Vq = Yq * E - CA * S;
      const Mq = Yq * S + CA * E;
      const Jq = Mq * i - sq * I;
      const sV = Mq * I + sq * i;
      return vec3(Vq * b + sV * qA, Jq, -Vq * qA + sV * b);
    };
    const m = model.head;
    const D = y.vec(U(m, 0, 0));
    const u = y.vec(U(0, m, 0));
    const k = y.vec(U(0, 0, m));
    const f = y.pt(mixVector(J, vec3(W.x, W.y, W.z), model.headPull));
    const v = dimensions.skull;
    const BA = hypot(D.y * v[0], u.y * v[1], k.y * v[2]);
    f.y += max(0, BA - (f.y - Q.root.y));
    const uA = (Yq, CA, sq) =>
      vec3(
        f.x + D.x * Yq + u.x * CA + k.x * sq,
        f.y + D.y * Yq + u.y * CA + k.y * sq,
        f.z + D.z * Yq + u.z * CA + k.z * sq,
      );
    const AA = {};
    const N = (Yq, CA, sq, Vq) => {
      const Mq = sq
        ? h(J, CA, 8.6, 5 + 1 * e, 1 + 9.5 * e, Q.chest.roll || 0)
        : h(F, CA, 9.2 + 2 * e, 5 - 4 * e, 2.5 * e, Q.pelvis.roll || 0);
      const Jq = smooth(Vq.y, 4, 16);
      const sV = clamp(Vq.curl || 0, 0, 1);
      const CV = normalize(addScaled(vec3(0.1 * CA, 0, 1), a, 0.6));
      const cV = vec3(Vq.x, Vq.y + 4.6, Vq.z);
      const UV = normalize(subtract(cV, Mq), vec3(0, -1, 0));
      const dV = cross(UV, c);
      const GV = sq ? -1 : 1;
      const FV = addScaled(
        addScaled(
          vec3(dV.x * GV, dV.y * GV, dV.z * GV),
          sq ? vec3(0, 1, 0) : a,
          0.7 * GV * dot(UV, c) ** 2,
        ),
        c,
        0.28 * CA,
      );
      const KV = sq
        ? solveLimb(Mq, cV, dimensions.upper, dimensions.fore, FV)
        : solveLimb(Mq, cV, dimensions.thigh, dimensions.shin, FV);
      const LV = normalize(
        addScaled(normalize(subtract(KV.paw, KV.knee), vec3(0, -1, 0)), a, sq ? 0.9 : 0),
      );
      let fV = normalize(mixVector(CV, LV, Jq * 0.85), CV);
      fV = normalize(mixVector(fV, vec3(0, -1, -0.25), sV * 0.8), CV);
      const TV = addScaled(KV.paw, fV, 1.8);
      TV.y -= 0.2;
      AA[Yq] = {
        hip: y.pt(Mq),
        knee: y.pt(KV.knee),
        paw: y.pt(KV.paw),
        foot: y.pt(TV),
        toe: y.pt(addScaled(TV, fV, 6.5)),
        dir: fV,
        _side: CA,
        _front: sq,
        floor: y.pt(vec3(Vq.x, Vq.y, Vq.z)),
      };
    };
    N("legFL", 1, true, Q.legFL);
    N("legFR", -1, true, Q.legFR);
    N("legBL", 1, false, Q.legBL);
    N("legBR", -1, false, Q.legBR);
    const O = Q.tail;
    const H = dimensions.tailN;
    const aA = dimensions.tailLen / H;
    let MA = vec3(-a.x * cos(O.lift), sin(O.lift), -a.z * cos(O.lift));
    let x = vec3(a.x * sin(O.lift), cos(O.lift), a.z * sin(O.lift));
    MA = rotate(MA, vec3(0, 1, 0), -O.side);
    x = rotate(x, vec3(0, 1, 0), -O.side);
    let gA = addScaled(addScaled(addScaled(F, X, -9 - 1 * e), a, -3 - 7 * e), p, 3 * (1 - e));
    MA = y.dir(MA);
    x = y.dir(x);
    const TA = [y.pt(gA)];
    const NA = Q.root.y;
    const Cq = clamp(O.ground == null ? 1 : O.ground, 0, 1);
    const K = (Yq) => mix(dimensions.tailR0, dimensions.tailR1, Math.pow(Yq / H, 0.9));
    Cq && (TA[0].y = max(TA[0].y, mix(TA[0].y, NA + K(0), Cq)));
    let sA = 0;
    let dA = y.dir(vec3(-a.x, 0, -a.z));
    {
      const Yq = y.dir(rotate(vec3(-a.x, 0, -a.z), vec3(0, 1, 0), -O.side));
      const CA = hypot(Yq.x, Yq.z);
      dA =
        CA > 0.05
          ? {
              x: Yq.x / CA,
              z: Yq.z / CA,
            }
          : {
              x: 0,
              z: 1,
            };
    }
    for (let Yq = 1; Yq <= H; Yq++) {
      const CA = cross(x, MA);
      const sq = Yq / H;
      const Vq = (O.wave || 0) * sin((O.phase || 0) - 3.6 * sq) * (0.15 + 0.85 * sq);
      const Mq = (O.curlSide || 0) / H + (Vq - sA);
      const Jq = (O.curlUp || 0) / H;
      sA = Vq;
      const sV = normalize(addScaled(addScaled(MA, CA, -Math.tan(clamp(Mq, -1.2, 1.2))), x, 0));
      const CV = addScaled(vec3(sV.x * cos(Jq), sV.y * cos(Jq), sV.z * cos(Jq)), x, sin(Jq));
      x = normalize(addScaled(x, sV, -sin(Jq) / max(0.2, cos(Jq))));
      MA = normalize(CV);
      x = normalize(addScaled(x, MA, -dot(x, MA)));
      const cV = TA[Yq - 1];
      let UV = addScaled(cV, MA, aA);
      const dV = NA + K(Yq);
      if (Cq && UV.y < dV) {
        const GV = UV;
        const FV = x;
        const KV = min(1, (dV - UV.y) / aA);
        const LV = mix(UV.y, dV, Cq);
        const fV = clamp(LV - cV.y, -aA, aA);
        const TV = sqrt(max(0.05, aA * aA - fV * fV));
        const ZV = max(0, 0.45 - (MA.x * dA.x + MA.z * dA.z));
        let zV = MA.x + dA.x * ZV;
        let WV = MA.z + dA.z * ZV;
        const jV = hypot(zV, WV);
        zV /= jV;
        WV /= jV;
        UV = vec3(cV.x + zV * TV, LV, cV.z + WV * TV);
        MA = normalize(subtract(UV, cV));
        x = addScaled(x, vec3(0, 1, 0), 3 * KV * Cq);
        x = normalize(addScaled(x, MA, -dot(x, MA)), vec3(0, 1, 0));
        Cq < 1 &&
          ((UV = mixVector(GV, UV, Cq)),
          (MA = normalize(subtract(UV, cV))),
          (x = mixVector(FV, x, Cq)),
          (x = normalize(addScaled(x, MA, -dot(x, MA)), FV)));
      }
      {
        const GV = hypot(MA.x, MA.z);
        const FV = dA.x * (1 - GV) + MA.x;
        const KV = dA.z * (1 - GV) + MA.z;
        const LV = hypot(FV, KV) || 1;
        dA = {
          x: FV / LV,
          z: KV / LV,
        };
      }
      TA.push(UV);
    }
    const $ = {
      pelvis: y.pt(F),
      chest: y.pt(J),
      spine: y.pt(mixVector(mixVector(F, J, 0.5), R, 0.5)),
    };
    const KA = addScaled(J, X, 6);
    const Dq = vec3(KA.x, KA.y, KA.z);
    const bq = mixVector(y.pt(Dq), f, 0.45);
    const QV = (Yq, CA) => {
      if (model.ears) {
        const Mq = model.ears(Yq, CA, false, geometry);
        const Jq = Mq[0];
        const sV = Mq[Mq.length - 1];
        return {
          tip: uA(Jq.x, Jq.y, Jq.z),
          base: uA(sV.x, sV.y, sV.z),
        };
      }
      const sq = ZA(Yq, CA, 0);
      const Vq = ZA(Yq, CA, earConfig.H);
      return {
        base: uA(Vq.x, Vq.y, Vq.z),
        tip: uA(sq.x, sq.y, sq.z),
      };
    };
    const hV = {
      root: vec3(Q.root.x, Q.root.y, Q.root.z),
      pelvis: $.pelvis,
      spine: $.spine,
      chest: $.chest,
      neck: bq,
      head: f,
      earL: QV(1, Q.earL),
      earR: QV(-1, Q.earR),
      legFL: AA.legFL,
      legFR: AA.legFR,
      legBL: AA.legBL,
      legBR: AA.legBR,
      tail: TA,
      headAxes: {
        x: D,
        y: u,
        z: k,
      },
    };
    hV.tail.forEach((Yq, CA) => {
      hV["tail" + CA] = Yq;
    });
    Object.defineProperty(hV, "_", {
      value: {
        F: y,
        mid: y.pt(R),
        neckCtl: y.pt(Dq),
        back: y.dir(p),
        up: e,
        sl: A,
        tr: K,
        hp: uA,
      },
      enumerable: false,
    });
    return hV;
  }
  const earConfig = {
    tipX: 15.5,
    tipY: 41,
    tipZ: -2.5,
    H: 25,
  };
  const _A = (o, Q, y) => Q * Math.pow(1 - Math.pow(1 - min(o / 34, 1), y), 0.86);
  const SA = (o) => ({
    o: 1 + _A(o, 10.4, 1.9),
    i: 1 + _A(o, 12.5, 1.6),
    th: 1 + _A(o, 9.5, 1.5),
  });
  function ZA(o, Q, y) {
    const F = SA(y);
    const J = smooth(-y, -34, -10);
    let G = earConfig.tipX + (F.o - F.i) / 2;
    let X = earConfig.tipY - y;
    let A = earConfig.tipZ + 0.06 * y;
    const e = 15;
    const a = 13;
    const c = -2;
    const h = -(Q.pitch || 0) * J;
    const p = -(Q.splay || 0) * J;
    let T = G - e;
    let R = X - a;
    let iA = A - c;
    let W;
    W = R * cos(h) - iA * sin(h);
    iA = R * sin(h) + iA * cos(h);
    R = W;
    W = T * cos(p) - R * sin(p);
    R = T * sin(p) + R * cos(p);
    T = W;
    return {
      x: o * (e + T),
      y: a + R,
      z: c + iA,
      hw: (F.o + F.i) / 2,
      th: F.th,
      a: h,
      b: o * p,
    };
  }
  const oA = 150;
  const GA = Float64Array;
  const kA = new GA(oA);
  const PA = new GA(oA);
  const Uq = new GA(oA);
  const pq = new GA(oA);
  const Pq = new GA(oA);
  const wq = new GA(oA);
  const Bq = new GA(oA);
  const $q = new GA(oA);
  const xq = new GA(oA);
  const RA = new GA(oA);
  const rV = new GA(oA);
  const lV = new GA(oA);
  const RV = new GA(oA);
  const eV = new GA(oA);
  const MV = new GA(oA);
  const M = new GA(oA);
  const _ = new GA(oA);
  const hA = new GA(oA);
  const d = new GA(oA);
  const DA = new GA(oA);
  const n = new GA(oA);
  const Y = new GA(oA);
  const s = new GA(oA);
  const t = new Uint8Array(oA);
  const l = 48;
  const q = new GA(l);
  const V = new GA(l);
  for (let o = 0; o < l; o++) ((q[o] = cos((o / l) * TAU)), (V[o] = sin((o / l) * TAU)));
  const r = new GA(oA * l);
  const g = new GA(oA * l);
  const C = new GA(oA * l);
  const w = new GA(oA * l);
  const L = 0.34;
  const P = 0.13;
  const EA = 34;
  let Z = 0;
  let IA = [];
  const BODY = 0;
  const TAIL = 5;
  const SKULL = 6;
  const LEFT_EAR = 7;
  const RIGHT_EAR = 8;
  function jq(o, Q, y, F, J, G, X, A, e) {
    const a = Z++;
    if (e != null) {
      const E = sqrt(G);
      const S = Q.y - e;
      if (S < E) {
        const U = max(0.3, S / E);
        const m = Math.pow(U, -0.22);
        F *= U * m;
        X *= U * m;
        G *= U * U;
        y *= m * m;
        J *= m * m;
        A *= m * m;
      }
    }
    t[a] = o;
    pq[a] = Q.y;
    kA[a] = Q.x;
    PA[a] = Q.z * sinElevation - Q.y * cosElevation;
    Uq[a] = Q.z * cosElevation + Q.y * sinElevation;
    const c = y;
    const h = J * sinElevation - F * cosElevation;
    const p =
      A * sinElevation * sinElevation -
      2 * X * sinElevation * cosElevation +
      G * cosElevation * cosElevation;
    const T = J * cosElevation + F * sinElevation;
    const R =
      A * sinElevation * cosElevation +
      X * (sinElevation * sinElevation - cosElevation * cosElevation) -
      G * sinElevation * cosElevation;
    const iA =
      A * cosElevation * cosElevation +
      2 * X * sinElevation * cosElevation +
      G * sinElevation * sinElevation;
    Bq[a] = c;
    $q[a] = h;
    xq[a] = p;
    RA[a] = T;
    rV[a] = R;
    const W = max(c * p - h * h, 1e-6);
    lV[a] = p / W;
    RV[a] = -h / W;
    eV[a] = c / W;
    MV[a] = lV[a] * T + RV[a] * R;
    M[a] = RV[a] * T + eV[a] * R;
    _[a] = max(0, iA - (MV[a] * T + M[a] * R));
    Pq[a] = max(c, p) * 1.001 + 0.001;
    Pq[a] = c + p;
    wq[a] = sqrt((c + p) / 2);
    const b = Math.exp(-max(0, Q.y) / EA);
    const qA = L * b;
    const i = P * b;
    const I = EA * (1 - b);
    hA[a] = Q.x + L * I;
    d[a] = Q.z + P * I;
    DA[a] = y + 2 * qA * F + qA * qA * G;
    n[a] = J + qA * X + i * F + qA * i * G;
    Y[a] = A + 2 * i * X + i * i * G;
    {
      const E = (DA[a] + Y[a]) / 2;
      const S = hypot((DA[a] - Y[a]) / 2, n[a]);
      s[a] = sqrt(max(0, o >= LEFT_EAR ? E + S : E - S));
    }
    return a;
  }
  function YA(o, Q, y) {
    Z = 0;
    IA = [];
    const F = o._;
    const J = F.F;
    const G = F.up;
    const X = Q.root.y;
    const A = J.vec(vec3(1, 0, 0));
    const e = J.vec(vec3(0, 1, 0));
    const a = J.vec(vec3(0, 0, 1));
    const c = [A, e, a];
    const h = (N, O) => c[0][N] * c[0][O] + c[1][N] * c[1][O] + c[2][N] * c[2][O];
    const p = [h("x", "x"), h("x", "y"), h("x", "z"), h("y", "y"), h("y", "z"), h("z", "z")];
    const T = (N, O, H, aA) => {
      const MA = H * H;
      return jq(N, O, p[0] * MA, p[1] * MA, p[2] * MA, p[3] * MA, p[4] * MA, p[5] * MA, aA);
    };
    const R = (N, O, H) =>
      IA.push({
        part: N,
        a: O,
        b: Z - 1,
        rim: H,
      });
    let iA = 0;
    const W = (N) => {
      R(SKULL, N, iA++ ? 0 : 2);
    };
    let b = Z;
    const qA = clamp(Math.pow(28 / max(F.sl, 8), 0.25), 0.93, 1.13);
    const i = model.body;
    const I = mix(...i.pelvis, G) * qA;
    const E = mix(...i.mid, G) * qA;
    const S = mix(...i.chest, G) * qA;
    const U = mix(...i.neck, G);
    const m = y ? 10 : 5;
    const D = y ? 8 : 3;
    for (let N = 0; N <= m; N++) {
      const O = N / m;
      const H = (1 - O) * (1 - O) * I + 2 * O * (1 - O) * E + O * O * S;
      T(BODY, bezier(o.pelvis, F.mid, o.chest, O), H, X);
    }
    for (let N = 1; N <= D; N++) {
      const O = N / D;
      T(BODY, bezier(o.chest, F.neckCtl, o.head, O), mix(S, U, sqrt(O)), X);
    }
    R(BODY, b, 0);
    F.chestAt = b + m;
    ["legFL", "legFR", "legBL", "legBR"].forEach((N, O) => {
      const H = o[N];
      const aA = mixVector(H.hip, H._front ? o.chest : o.pelvis, 0.22);
      b = Z;
      const MA = vec3(
        H.knee.x * 1.7 - (H.hip.x + H.paw.x) * 0.35,
        H.knee.y * 1.7 - (H.hip.y + H.paw.y) * 0.35,
        H.knee.z * 1.7 - (H.hip.z + H.paw.z) * 0.35,
      );
      const x = H._front ? i.front[0] : mix(...i.back[0], G);
      const gA = H._front ? i.front[1] : mix(...i.back[1], G);
      const TA = i.paw;
      const NA = y ? 8 : 4;
      for (let Dq = 0; Dq <= NA; Dq++) {
        const bq = Dq / NA;
        T(
          1 + O,
          bezier(aA, MA, H.paw, bq),
          (1 - bq) * (1 - bq) * x + 2 * bq * (1 - bq) * gA + bq * bq * TA,
          X,
        );
      }
      const Cq = J.vec(H.dir);
      const K = i.foot[0] ** 2;
      const sA = i.foot[1] ** 2 - K;
      const dA = normalize(cross(vec3(0, 1, 0), H.dir), vec3(1, 0, 0));
      const $ = J.vec(dA);
      const KA = i.foot[2] ** 2 - K;
      jq(
        1 + O,
        H.foot,
        p[0] * K + Cq.x * Cq.x * sA + $.x * $.x * KA,
        p[1] * K + Cq.x * Cq.y * sA + $.x * $.y * KA,
        p[2] * K + Cq.x * Cq.z * sA + $.x * $.z * KA,
        p[3] * K + Cq.y * Cq.y * sA + $.y * $.y * KA,
        p[4] * K + Cq.y * Cq.z * sA + $.y * $.z * KA,
        p[5] * K + Cq.z * Cq.z * sA + $.z * $.z * KA,
        X,
      );
      R(1 + O, b, 1);
    });
    b = Z;
    const u = dimensions.tailN;
    for (let N = 0; N <= u; N++)
      if ((T(TAIL, o.tail[N], F.tr(N)), y && N < u)) {
        const O = o.tail[max(0, N - 1)];
        const H = o.tail[N];
        const aA = o.tail[N + 1];
        const MA = o.tail[min(u, N + 2)];
        T(
          TAIL,
          vec3(
            (9 * (H.x + aA.x) - O.x - MA.x) / 16,
            (9 * (H.y + aA.y) - O.y - MA.y) / 16,
            (9 * (H.z + aA.z) - O.z - MA.z) / 16,
          ),
          F.tr(N + 0.5),
        );
      }
    R(TAIL, b, 1);
    const k = o.headAxes;
    const f = dimensions.skull;
    const v = k.x;
    const BA = k.y;
    const uA = k.z;
    const AA = (N, O, H, aA, MA, x, gA, TA) => {
      const NA = x * x;
      const Cq = gA * gA;
      const K = TA * TA;
      return jq(
        N,
        O,
        H.x * H.x * NA + aA.x * aA.x * Cq + MA.x * MA.x * K,
        H.x * H.y * NA + aA.x * aA.y * Cq + MA.x * MA.y * K,
        H.x * H.z * NA + aA.x * aA.z * Cq + MA.x * MA.z * K,
        H.y * H.y * NA + aA.y * aA.y * Cq + MA.y * MA.y * K,
        H.y * H.z * NA + aA.y * aA.z * Cq + MA.y * MA.z * K,
        H.z * H.z * NA + aA.z * aA.z * Cq + MA.z * MA.z * K,
      );
    };
    b = Z;
    AA(SKULL, o.head, v, BA, uA, f[0], f[1], f[2]);
    if (model.skull)
      for (const N of model.skull(Q, geometry)) {
        W(b);
        b = Z;
        for (const O of N) AA(SKULL, F.hp(O.x, O.y, O.z), v, BA, uA, ...O.r);
      }
    W(b);
    if (model.lumps)
      for (const N of model.lumps(o, Q, geometry)) {
        b = Z;
        for (const O of N) T(BODY, O.p, O.r, O.free ? null : X);
        R(BODY, b, 0);
      }
    [
      [LEFT_EAR, 1, Q.earL],
      [RIGHT_EAR, -1, Q.earR],
    ].forEach(([N, O, H]) => {
      b = Z;
      const aA = model.ears && model.ears(O, H, y, geometry);
      const MA = aA ? aA.length : y ? 12 : 6;
      for (let x = 0; x < MA; x++) {
        const gA = x / (MA - 1);
        const TA = earConfig.H * (0.4 * gA + 0.6 * gA * gA);
        const NA = aA ? aA[x] : ZA(O, H, TA);
        const Cq = cos(NA.a);
        const K = sin(NA.a);
        const sA = cos(NA.b);
        const dA = sin(NA.b);
        const $ = (KA, Dq, bq) => {
          const QV = Dq * Cq - bq * K;
          const hV = Dq * K + bq * Cq;
          const Yq = KA * sA - QV * dA;
          const CA = KA * dA + QV * sA;
          return vec3(
            v.x * Yq + BA.x * CA + uA.x * hV,
            v.y * Yq + BA.y * CA + uA.y * hV,
            v.z * Yq + BA.z * CA + uA.z * hV,
          );
        };
        AA(
          N,
          F.hp(NA.x, NA.y, NA.z),
          $(1, 0, 0),
          $(0, 1, 0),
          $(0, 0, 1),
          NA.hw,
          aA ? NA.hh : 1 + 0.03 * TA,
          NA.th,
        );
      }
      R(N, b, 3);
      !(aA && model.earLoose) &&
        ((b = Z - 1),
        AA(SKULL, o.head, v, BA, uA, f[0] * 0.995, f[1] * 0.995, f[2] * 0.995),
        R(N, b, 0));
    });
  }
  function vq(o) {
    for (let Q = 0; Q < Z; Q++) {
      const y = Bq[Q];
      const F = $q[Q];
      const J = xq[Q];
      const G = kA[Q];
      const X = PA[Q];
      const A = Q * l;
      for (let e = 0; e < l; e += o) {
        const a = q[e];
        const c = V[e];
        const h = y * a + F * c;
        const p = F * a + J * c;
        const T = sqrt(h * a + p * c);
        r[A + e] = G + h / T;
        g[A + e] = X + p / T;
        C[A + e] = G * a + X * c + T;
      }
    }
  }
  function depthAt(o, Q, y) {
    let F = -1e9;
    for (let J = 0; J < Z; J++) {
      if ((y >> t[J]) & 1) continue;
      const G = o - kA[J];
      const X = Q - PA[J];
      if (G * G + X * X > Pq[J]) continue;
      const A = 1 - (G * G * lV[J] + 2 * G * X * RV[J] + X * X * eV[J]);
      if (A <= 0) continue;
      const e = Uq[J] + MV[J] * G + M[J] * X + sqrt(A * _[J]);
      e > F && (F = e);
    }
    return F;
  }
  function oq(o, Q, y) {
    const F = clamp(Q.shadow.alpha, 0, 1) * 0.16;
    if (F <= 0.002) return;
    const J = Q.shadow.scale == null ? 1 : Q.shadow.scale;
    const G = y ? 11 : 8;
    const X = Q.root.x;
    const A = Q.root.z;
    const e = 4;
    o.save();
    o.transform(1, 0, 0, sinElevation, 0, 0);
    for (let a = 0; a < Z; a++) {
      const c = a * l;
      const h = X + (hA[a] - X) * J;
      const p = A + (d[a] - A) * J;
      const T = DA[a] * J * J;
      const R = n[a] * J * J;
      const iA = Y[a] * J * J;
      for (let W = 0; W < l; W += e) {
        const b = q[W];
        const qA = V[W];
        const i = T * b + R * qA;
        const I = R * b + iA * qA;
        const E = sqrt(i * b + I * qA);
        r[c + W] = h + i / E;
        g[c + W] = p + I / E;
        C[c + W] = h * b + p * qA + E;
        w[c + W] = E * 0.95;
      }
    }
    o.fillStyle = "rgba(" + colors.shadow + "," + (1 - Math.pow(1 - F, 1 / G)).toFixed(5) + ")";
    for (let a = 0; a < G; a++) {
      const c = mix(-4.5, 4.5, a / (G - 1));
      o.beginPath();
      for (const h of IA) {
        const p =
          h.part >= LEFT_EAR && h.b > h.a ? h.b - h.a : h.a === h.b ? 1 : h.part === TAIL ? 2 : 1;
        const T = max(h.b, h.a + 1);
        for (let R = h.a; R < T; R += p) {
          const iA = min(R + p, h.b);
          const W = R * l;
          const b = iA * l;
          const qA = c * (0.55 + max(0, pq[R]) / 38);
          const i = c * (0.55 + max(0, pq[iA]) / 38);
          if (!(qA < -s[R] && i < -s[iA])) {
            for (let I = 0; I < l; I += e) {
              const E = q[I];
              const S = V[I];
              const U = C[W + I];
              const m = C[b + I];
              const D = max(qA, -w[W + I]);
              const u = max(i, -w[b + I]);
              const k = U + D >= m + u;
              const f = (k ? W : b) + I;
              const v = k ? D : u;
              I ? o.lineTo(r[f] + E * v, g[f] + S * v) : o.moveTo(r[f] + E * v, g[f] + S * v);
            }
            o.closePath();
          }
        }
      }
      o.fill();
    }
    o.restore();
  }
  const XA = 7;
  const Sq = 30;
  let FA = 0;
  let pA = 0;
  let mq = 0;
  let qV = 0;
  let uq = 1;
  let yV = 0;
  let j = [];
  let xA = null;
  let eA = null;
  let yA = null;
  let tq = null;
  function mA(o) {
    let Q = 1e9;
    let y = 1e9;
    let F = -1e9;
    let J = -1e9;
    for (let X = 0; X < Z; X++) {
      const A = sqrt(Bq[X]);
      const e = sqrt(xq[X]);
      Q = min(Q, kA[X] - A);
      F = max(F, kA[X] + A);
      y = min(y, PA[X] - e);
      J = max(J, PA[X] + e);
    }
    uq = o > 3 ? 0.55 : clamp(3.2 / o, 1, 1.25);
    mq = Math.floor((Q - XA) / uq) * uq;
    qV = Math.floor((y - XA) / uq) * uq;
    FA = Math.ceil((F + XA - mq) / uq) + 1;
    pA = Math.ceil((J + XA - qV) / uq) + 1;
    const G = FA * pA;
    G > yV &&
      ((yV = Math.ceil(G * 1.3)),
      (j = Array.from(
        {
          length: 9,
        },
        () => new Float32Array(yV),
      )),
      (xA = new Float32Array(yV)),
      (eA = new Float32Array(yV)),
      (yA = new Float32Array(yV)),
      (tq = new Int32Array(yV * 2)));
  }
  function bA(o, Q, y, F, J, G = 0) {
    const X = Q * l;
    const A = y * l;
    const e = w;
    const a = l / 8;
    for (let D = 0; D < l; D += F) e[D] = max(C[X + D], C[A + D]) - G;
    const c = max(0, Math.floor((-e[l / 2] - XA - mq) / uq));
    const h = min(FA - 1, Math.ceil((e[0] + XA - mq) / uq));
    const p = max(0, Math.floor((-e[(l * 3) / 4] - XA - qV) / uq));
    const T = min(pA - 1, Math.ceil((e[l / 4] + XA - qV) / uq));
    const R = e[0];
    const iA = e[a];
    const W = e[2 * a];
    const b = e[3 * a];
    const qA = e[4 * a];
    const i = e[5 * a];
    const I = e[6 * a];
    const E = e[7 * a];
    const S = (kA[Q] + kA[y]) / 2;
    const U = (PA[Q] + PA[y]) / 2;
    const m =
      max(sqrt(max(Bq[Q], xq[Q]) * 1 + abs($q[Q])), sqrt(max(Bq[y], xq[y]) + abs($q[y]))) +
      hypot(kA[Q] - kA[y], PA[Q] - PA[y]) / 2 -
      G;
    for (let D = p; D <= T; D++) {
      const u = qV + D * uq;
      const k = (u - U) * (u - U);
      for (let f = c; f <= h; f++) {
        const v = mq + f * uq;
        const BA = D * FA + f;
        const uA = o[BA];
        if (uA < -7) continue;
        const AA = m + (uA + J < XA ? uA + J : XA);
        if (AA < 0 || (v - S) * (v - S) + k > AA * AA) continue;
        const N = (v + u) * Math.SQRT1_2;
        const O = (u - v) * Math.SQRT1_2;
        let H = v - R;
        let aA = 0;
        let MA = N - iA;
        MA > H && ((H = MA), (aA = a));
        MA = u - W;
        MA > H && ((H = MA), (aA = 2 * a));
        MA = O - b;
        MA > H && ((H = MA), (aA = 3 * a));
        MA = -v - qA;
        MA > H && ((H = MA), (aA = 4 * a));
        MA = -N - i;
        MA > H && ((H = MA), (aA = 5 * a));
        MA = -u - I;
        MA > H && ((H = MA), (aA = 6 * a));
        MA = -O - E;
        MA > H && ((H = MA), (aA = 7 * a));
        if (H > uA + J || H > XA) continue;
        let x = aA + F;
        x === l && (x = 0);
        let gA = v * q[x] + u * V[x] - e[x];
        let TA;
        x = aA ? aA - F : l - F;
        TA = v * q[x] + u * V[x] - e[x];
        if (gA > H)
          do
            ((TA = H),
              (H = gA),
              (aA = aA + F === l ? 0 : aA + F),
              (x = aA + F === l ? 0 : aA + F),
              (gA = v * q[x] + u * V[x] - e[x]));
          while (gA > H);
        else
          for (; TA > H;)
            ((gA = H),
              (H = TA),
              (aA = aA ? aA - F : l - F),
              (x = aA ? aA - F : l - F),
              (TA = v * q[x] + u * V[x] - e[x]));
        const NA = 2 * H - TA - gA;
        NA > 1e-6 && (H += ((gA - TA) * (gA - TA)) / (8 * NA));
        if (J) {
          const Cq = max(J - abs(H - uA), 0) / J;
          o[BA] = min(H, uA) - (Cq * Cq * J) / 4;
        } else H < uA && (o[BA] = H);
      }
    }
  }
  function Xq(o, Q, y) {
    for (; Q > 0; Q--) {
      const [F, J, G, X] = y || [0, 0, FA - 1, pA - 1];
      for (let A = J; A <= X; A++) {
        const e = A * FA + F;
        const a = A * FA + G;
        yA[e] = o[e];
        yA[a] = o[a];
        for (let c = e + 1; c < a; c++) yA[c] = (o[c - 1] + 2 * o[c] + o[c + 1]) * 0.25;
      }
      for (let A = J + 1; A < X; A++)
        for (let e = A * FA + F, a = A * FA + G; e <= a; e++)
          o[e] = (yA[e - FA] + 2 * yA[e] + yA[e + FA]) * 0.25;
    }
  }
  function zq(o, Q, y, F) {
    const J = FA * pA;
    const G = [];
    tq.fill(-1, 0, J * 2);
    const [X, A, e, a] = F || [0, 0, FA - 1, pA - 1];
    for (let c = A; c < a; c++)
      for (let h = c * FA + X, p = c * FA + e; h < p; h++) {
        const T =
          (o[h] < Q ? 1 : 0) |
          (o[h + 1] < Q ? 2 : 0) |
          (o[h + FA + 1] < Q ? 4 : 0) |
          (o[h + FA] < Q ? 8 : 0);
        if (T === 0 || T === 15) continue;
        const R = h * 2;
        const iA = (h + 1) * 2 + 1;
        const W = (h + FA) * 2;
        const b = h * 2 + 1;
        switch (T) {
          case 1:
            tq[b] = R;
            break;
          case 2:
            tq[R] = iA;
            break;
          case 3:
            tq[b] = iA;
            break;
          case 4:
            tq[iA] = W;
            break;
          case 6:
            tq[R] = W;
            break;
          case 7:
            tq[b] = W;
            break;
          case 8:
            tq[W] = b;
            break;
          case 9:
            tq[W] = R;
            break;
          case 11:
            tq[W] = iA;
            break;
          case 12:
            tq[iA] = b;
            break;
          case 13:
            tq[iA] = R;
            break;
          case 14:
            tq[R] = b;
            break;
          case 5:
            tq[b] = R;
            tq[iA] = W;
            break;
          case 10:
            tq[R] = iA;
            tq[W] = b;
            break;
        }
      }
    for (let c = A * FA * 2, h = min(J, (a + 1) * FA) * 2; c < h; c++) {
      if (tq[c] < 0) continue;
      let p = [];
      for (let T = c; T >= 0 && tq[T] >= 0;) {
        const R = T >> 1;
        const iA = T & 1;
        const W = o[R];
        const b = o[iA ? R + FA : R + 1];
        const qA = clamp((Q - W) / (b - W), 0, 1);
        const i = R % FA;
        const I = (R - i) / FA;
        p.push(mq + (i + (iA ? 0 : qA)) * uq, qV + (I + (iA ? qA : 0)) * uq);
        const E = tq[T];
        tq[T] = -1;
        T = E;
      }
      if (!(p.length < 12)) {
        for (let T = 0; T < y; T++) {
          const R = p.length;
          const iA = new Array(R);
          for (let W = 0; W < R; W++) iA[W] = (p[(W - 2 + R) % R] + 2 * p[W] + p[(W + 2) % R]) / 4;
          p = iA;
        }
        G.push(p);
      }
    }
    return G;
  }
  function Nq(o, Q) {
    o.beginPath();
    for (const y of Q) {
      const F = y.length;
      o.moveTo((y[F - 2] + y[0]) / 2, (y[F - 1] + y[1]) / 2);
      for (let J = 0; J < F; J += 2) {
        const G = (J + 2) % F;
        o.quadraticCurveTo(y[J], y[J + 1], (y[J] + y[G]) / 2, (y[J + 1] + y[G + 1]) / 2);
      }
      o.closePath();
    }
  }
  const Zq = (o) => {
    let Q = 1e9;
    let y = 1e9;
    let F = -1e9;
    let J = -1e9;
    for (let G = 0; G < Z; G++)
      if (t[G] === o || (o >= LEFT_EAR && t[G] === SKULL)) {
        const X = wq[G] * 1.5 + 4;
        Q = min(Q, kA[G] - X);
        F = max(F, kA[G] + X);
        y = min(y, PA[G] - X);
        J = max(J, PA[G] + X);
      }
    return [
      max(0, Math.floor((Q - mq) / uq)),
      max(0, Math.floor((y - qV) / uq)),
      min(FA - 1, Math.ceil((F - mq) / uq)),
      min(pA - 1, Math.ceil((J - qV) / uq)),
    ];
  };
  function Aq(o, Q, y, F) {
    mA(o);
    const J = FA * pA;
    const G = [];
    for (const i of IA) {
      const I = j[i.part];
      G[i.part] || ((G[i.part] = true), I.fill(Sq, 0, J));
      const E = max(i.b, i.a + 1);
      const S = i.rim === 1 && i.part !== TAIL;
      for (let U = i.a; U < E; U++) bA(I, U, min(U + 1, i.b), Q, S && U === E - 1 ? 2.5 : 0);
    }
    const X = F.root.y;
    const A = y._.up;
    const e = (1 - smooth(y.pelvis.y - X, 17, 24)) * (1 - smooth(abs(F.root.roll), 0.2, 0.6));
    if (e > 0.02) {
      const i = IA.filter((I) => I.rim === 1 && I.part !== TAIL).map((I) => ({
        i: I.b,
        up: max(0, pq[I.b] - X - 5),
      }));
      for (let I = 0; I < 4; I++) {
        for (let E = I + 1; E < 4; E++)
          bA(j[BODY], i[I].i, i[E].i, Q, 0, 14 * (1 - e) + 1.2 * max(i[I].up, i[E].up));
        I < 2 &&
          A > 0.05 &&
          bA(j[BODY], y._.chestAt, i[I].i, Q, 0, 14 * (1 - e * A) + 1.2 * i[I].up);
      }
    }
    const a = 0.5 + 4.5 * (1 - e);
    const c = j[BODY];
    const h = (i, I, E) => {
      const S = E - abs(i - I);
      return (i < I ? i : I) - (S > 0 ? (S * S) / E / 4 : 0);
    };
    const p = (i) => Math.round((2 * i * i) / (uq * uq));
    for (let i = 1; i <= 4; i++) G[i] && Xq(j[i], p(1.1), Zq(i));
    const T = j[SKULL];
    const R = j[LEFT_EAR];
    const iA = j[RIGHT_EAR];
    const W = j[TAIL];
    for (let i = 0; i < J; i++) {
      const I = c[i];
      let E = h(I, T[i], 4);
      for (let S = 1; S <= 4; S++) {
        const U = h(I, j[S][i], a);
        U < E && (E = U);
      }
      xA[i] = min(E, h(T[i], min(R[i], iA[i]), model.earMelt));
    }
    eA.set(xA.subarray(0, J));
    Xq(xA, p(1.7));
    const b = project(y.earL.tip);
    const qA = project(y.earR.tip);
    for (let i = 0, I = 0; i < pA; i++)
      for (let E = 0; E < FA; E++, I++) {
        const S = mq + E * uq;
        const U = qV + i * uq;
        const m = (S - b.x) * (S - b.x) + (U - b.y) * (U - b.y);
        const D = (S - qA.x) * (S - qA.x) + (U - qA.y) * (U - qA.y);
        const u = m < D ? m : D;
        u < 144 && (xA[I] = mix(eA[I], xA[I], smooth(sqrt(u), 4, 12)));
        xA[I] = h(xA[I], W[I], 5);
      }
    Xq(xA, 1);
  }
  function dq(o, Q, y) {
    const F = max(0.85, 1 / Q);
    o.fillStyle = coat.rim;
    o.beginPath();
    for (const J of IA) {
      if (!J.rim) continue;
      const G = J.rim;
      const X = 1 << J.part;
      const A = G === 1 ? X : G === 2 ? X | (1 << LEFT_EAR) | (1 << RIGHT_EAR) : X | (1 << SKULL);
      const e = G === 3 ? 5 : G === 2 ? 0.8 : 0.6;
      const a = G === 3 ? 14 : G === 2 ? 5 : 3.6;
      const c = G === 3 ? project((J.part === LEFT_EAR ? y.earL : y.earR).tip) : null;
      for (const h of zq(j[J.part], 0, 3, Zq(J.part))) {
        const p = h.length / 2;
        let T = new Float32Array(p);
        let R = new Float32Array(p);
        let iA = new Float32Array(p);
        let W = false;
        for (let I = 0; I < p; I++) {
          const E = (I - 2 + p) % p;
          const S = (I + 2) % p;
          const U = h[S * 2] - h[E * 2];
          const m = h[S * 2 + 1] - h[E * 2 + 1];
          const D = hypot(U, m) || 1;
          R[I] = m / D;
          iA[I] = -U / D;
          const u = h[I * 2];
          const k = h[I * 2 + 1];
          let f = 0;
          let v = 0;
          for (let AA = J.a; AA <= J.b; AA++) {
            const N = u - kA[AA];
            const O = k - PA[AA];
            const H = sqrt(N * N + O * O) - wq[AA];
            if (H > 12) continue;
            const aA = H > 0 ? Math.exp(-H / 1.5) : 1;
            f += aA * (Uq[AA] + MV[AA] * N + M[AA] * O);
            v += aA;
          }
          if (v < 1e-9) continue;
          f /= v;
          const BA = depthAt(u + R[I] * 0.6, k + iA[I] * 0.6, A);
          const uA =
            -xA[
              clamp(Math.round((k - qV) / uq), 0, pA - 1) * FA +
                clamp(Math.round((u - mq) / uq), 0, FA - 1)
            ];
          BA > -1e8 &&
            BA < f + 0.4 &&
            ((T[I] =
              smooth(f - BA, e, a) *
              smooth(uA, 0.8, 2.6) *
              (c ? 1 - smooth(hypot(u - c.x, k - c.y), 7, 15) : 1)),
            T[I] > 0 && (W = true));
        }
        if (!W) continue;
        const b = max(1, Math.round(2.6 / uq));
        const qA = (I) => {
          const E = new Float32Array(p);
          for (let S = 0; S < p; S++) {
            let U = T[S];
            for (let m = -b; m <= b; m++) U = I(U, T[(S + m + p) % p]);
            E[S] = U;
          }
          T = E;
        };
        qA(max);
        qA(min);
        qA(min);
        qA(max);
        for (let I = 0; I < 2; I++) {
          const E = new Float32Array(p);
          for (let S = 0; S < p; S++) {
            let U = 0;
            for (let m = -b; m <= b; m++) U += T[(S + m + p) % p];
            E[S] = U / (2 * b + 1);
          }
          T = E;
        }
        let i = 0;
        for (; i < p && T[i] > 0.04;) i++;
        i === p && (i = 0);
        for (let I = 0; I < p;) {
          if (T[(i + I) % p] <= 0.04) {
            I++;
            continue;
          }
          let E = I;
          let S = 0;
          let U = 0;
          for (; E < p && T[(i + E) % p] > 0.04;) {
            const m = (i + E) % p;
            const D = (m + 1) % p;
            S += hypot(h[D * 2] - h[m * 2], h[D * 2 + 1] - h[m * 2 + 1]);
            U = max(U, T[m]);
            E++;
          }
          if (S > 9 && U > 0.45) {
            for (let m = I; m < E; m++) {
              const D = (i + m) % p;
              m === I ? o.moveTo(h[D * 2], h[D * 2 + 1]) : o.lineTo(h[D * 2], h[D * 2 + 1]);
            }
            for (let m = E - 1; m >= I; m--) {
              const D = (i + m) % p;
              const u = T[D] * F;
              o.lineTo(h[D * 2] - R[D] * u, h[D * 2 + 1] - iA[D] * u);
            }
            o.closePath();
          }
          I = E;
        }
      }
    }
    o.fill();
  }
  function band(o, Q, y, F, J, G = 1) {
    let X = [];
    let A = false;
    const e = (p) => {
      const T = Q(p);
      const R = project(T.p);
      return {
        k: p,
        s: T,
        q: R,
        no:
          T.n.y * sinElevation + T.n.z * cosElevation < -0.12
            ? 1
            : depthAt(R.x, R.y, 0) > R.depth + J
              ? 2
              : 0,
      };
    };
    const a = (p, T) => {
      let R = p;
      let iA = T;
      for (let W = 0; W < 4; W++) {
        const b = e((R.k + iA.k) / 2);
        b.no ? (iA = b) : (R = b);
      }
      return {
        p: R,
        cut: iA.no === 2,
      };
    };
    const c = (p) => {
      const T = X.length;
      if (T < 2) {
        X = [];
        return;
      }
      const R = [0];
      for (let qA = 1; qA < T; qA++)
        R.push(R[qA - 1] + hypot(X[qA].q.x - X[qA - 1].q.x, X[qA].q.y - X[qA - 1].q.y));
      const iA = R[T - 1];
      const W = smooth(iA, y * 1.4, y * 4);
      const b = y * 4;
      if (W > 0.05) {
        const qA = [];
        const i = [];
        X.forEach((E, S) => {
          let U = y * W * (G ? Math.pow(max(0, 1 - E.k * E.k), 0.6) : 1);
          G && A && (U *= sqrt(min(1, R[S] / b)));
          G && p && (U *= sqrt(min(1, (iA - R[S]) / b)));
          qA.push(project(addScaled(E.s.p, E.s.t, U)));
          i.push(project(addScaled(E.s.p, E.s.t, -U)));
        });
        const I = (E) => {
          for (let S = 1; S < T; S++)
            o.quadraticCurveTo(
              E[S - 1].x,
              E[S - 1].y,
              (E[S - 1].x + E[S].x) / 2,
              (E[S - 1].y + E[S].y) / 2,
            );
          o.lineTo(E[T - 1].x, E[T - 1].y);
        };
        o.moveTo(qA[0].x, qA[0].y);
        I(qA);
        i.reverse();
        o.lineTo(i[0].x, i[0].y);
        I(i);
        o.closePath();
      }
      X = [];
    };
    let h = null;
    for (let p = 0; p <= F; p++) {
      const T = e((p / F) * 2 - 1);
      if (T.no) {
        if (h && !h.no) {
          const R = a(h, T);
          R.p !== h && X.push(R.p);
          c(R.cut);
        }
      } else {
        if (h && h.no) {
          const R = a(T, h);
          A = R.cut;
          R.p !== T && X.push(R.p);
        } else h || (A = false);
        X.push(T);
      }
      h = T;
    }
    c(false);
  }
  function nV(o, Q, y, F) {
    const J = Q._;
    const G = J.F;
    const X = F ? 28 : 16;
    o.fillStyle = coat.stripe;
    o.beginPath();
    const A = (m, D, u, k, f) => {
      const v = normalize(addScaled(u, D, -dot(u, D)), vec3(0, 1, 0));
      const BA = cross(D, v);
      return (uA) => {
        const AA = uA * f;
        const N = addScaled(vec3(v.x * cos(AA), v.y * cos(AA), v.z * cos(AA)), BA, sin(AA));
        return {
          p: addScaled(m, N, k),
          n: N,
          t: D,
        };
      };
    };
    const e = (m, D, u, k) =>
      normalize(
        subtract(bezier(m, D, u, min(1, k + 0.05)), bezier(m, D, u, max(0, k - 0.05))),
        vec3(0, 0, 1),
      );
    const a = J.up;
    const c = clamp(Math.pow(28 / max(J.sl, 8), 0.25), 0.93, 1.13);
    const h = mix(14.8, 19, a) * c;
    const p = mix(14.4, 19, a) * c;
    const T = mix(14.6, 16.4, a) * c;
    [
      [-0.02, 1.5, 1.9],
      [0.24, 1.95, 2.1],
      [0.49, 1.5, 2.1],
      [0.74, 1.95, 2.1],
      [0.98, 1.45, 1.9],
    ].forEach(([m, D, u]) => {
      const k = bezier(Q.pelvis, J.mid, Q.chest, m);
      const f = (1 - m) * (1 - m) * h + 2 * m * (1 - m) * p + m * m * T;
      band(o, A(k, e(Q.pelvis, J.mid, Q.chest, clamp(m, 0, 1)), J.back, f, D), u, X, 4);
    });
    for (const m of ["legFL", "legFR", "legBL", "legBR"]) {
      const D = Q[m];
      const u = mixVector(D.hip, D._front ? Q.chest : Q.pelvis, 0.22);
      const k = G.dir(vec3(D._side, 0, 0.35));
      const f = vec3(
        D.knee.x * 1.7 - (D.hip.x + D.paw.x) * 0.35,
        D.knee.y * 1.7 - (D.hip.y + D.paw.y) * 0.35,
        D.knee.z * 1.7 - (D.hip.z + D.paw.z) * 0.35,
      );
      const v = D._front ? 7.4 : mix(8.6, 12, a);
      const BA = D._front ? 6.4 : mix(7.2, 9.5, a);
      for (const uA of [0.56, 0.86])
        band(
          o,
          A(
            bezier(u, f, D.paw, uA),
            e(u, f, D.paw, uA),
            k,
            (1 - uA) * (1 - uA) * v + 2 * uA * (1 - uA) * BA + uA * uA * 5.1,
            1.35,
          ),
          1.35,
          10,
          2.5,
        );
    }
    const R = Q.tail;
    const iA = dimensions.tailN;
    for (const m of [2.5, 4.7, 6.9, 9.1]) {
      const D = Math.floor(m);
      const u = mixVector(R[D], R[D + 1], m - D);
      const k = normalize(subtract(R[D + 1], R[D]), vec3(0, 1, 0));
      const f = vec3(0, sinElevation, cosElevation);
      band(o, A(u, k, f, J.tr(m), 1.75), 1.25, 10, 2, 0);
    }
    o.fill();
    {
      const m = (u, k) => depthAt(u.x, u.y, 1 << TAIL) < k + 1;
      const D = project(R[iA]);
      if (m(D, D.depth)) {
        o.beginPath();
        for (const u of [10.9, 11.4, 12]) {
          const k = min(iA - 1, Math.floor(u));
          const f = project(mixVector(R[k], R[k + 1], u - k));
          o.moveTo(f.x + 3.2, f.y);
          o.arc(f.x, f.y, J.tr(u) + 0.9, 0, TAU);
        }
        o.fill();
      }
    }
    const W = dimensions.skull;
    const b = J.hp;
    const qA = Q.headAxes;
    const i = [normalize(qA.x), normalize(qA.y), normalize(qA.z)];
    const I = (m, D) => {
      const u = W[0] * sin(m);
      const k = W[1] * cos(m) * sin(D);
      const f = W[2] * cos(m) * cos(D);
      const v = u / W[0] ** 2;
      const BA = k / W[1] ** 2;
      const uA = f / W[2] ** 2;
      return {
        p: b(u, k, f),
        n: normalize(
          addScaled(addScaled(vec3(i[0].x * v, i[0].y * v, i[0].z * v), i[1], BA), i[2], uA),
        ),
      };
    };
    const E = (m, D, u, k, f, v) =>
      band(
        o,
        (BA) => {
          const uA = (BA + 1) / 2;
          const AA = I(mix(m, u, uA), mix(D, k, uA));
          const N = I(mix(m, u, uA + 0.03), mix(D, k, uA + 0.03));
          return {
            p: AA.p,
            n: AA.n,
            t: normalize(cross(subtract(N.p, AA.p), AA.n)),
          };
        },
        f,
        v,
        1.2,
      );
    const S = 1 - clamp(y.spinner.alpha || 0, 0, 1);
    const U = o.globalAlpha;
    o.beginPath();
    for (const m of [1, -1])
      (E(m * 0.98, 0.02, m * 1.5, -0.25, 1.25, 8),
        E(m * 0.94, -0.42, m * 1.42, -0.95, 1.2, 8),
        E(m * 0.36, 1.85, m * 0.42, 2.75, 1.5, 10));
    E(0, 1.75, 0, 2.95, 1.7, 12);
    o.fill();
    if (S > 0.01) {
      o.globalAlpha = U * S;
      o.beginPath();
      E(0, 0.62, 0, 1.6, 1.7, 12);
      for (const m of [1, -1]) E(m * 0.27, 0.68, m * 0.3, 1.5, 1.5, 12);
      o.fill();
      o.globalAlpha = U;
    }
  }
  function decal(o, Q, y, F = 0.3) {
    const J = dimensions.skull;
    const G = o._.hp;
    const X = o.headAxes;
    const A = sin(Q) * cos(y);
    const e = sin(y);
    const a = cos(Q) * cos(y);
    const c = 1 / sqrt((A / J[0]) ** 2 + (e / J[1]) ** 2 + (a / J[2]) ** 2);
    const h = A * c;
    const p = e * c;
    const T = a * c;
    let R = normalize(vec3(h / J[0] ** 2, p / J[1] ** 2, T / J[2] ** 2));
    const iA = normalize(vec3(R.z, 0, -R.x), vec3(1, 0, 0));
    const W = cross(R, iA);
    return (b, qA) => {
      let i = h + iA.x * b + W.x * qA;
      let I = p + iA.y * b + W.y * qA;
      let E = T + iA.z * b + W.z * qA;
      const S = 1 / sqrt((i / J[0]) ** 2 + (I / J[1]) ** 2 + (E / J[2]) ** 2);
      i *= S;
      I *= S;
      E *= S;
      const U = i / J[0] ** 2;
      const m = I / J[1] ** 2;
      const D = E / J[2] ** 2;
      const u = hypot(U, m, D);
      const k = X.x.y * U + X.y.y * m + X.z.y * D;
      const f = X.x.z * U + X.y.z * m + X.z.z * D;
      const v = G(i, I, E);
      const BA = (k * sinElevation + f * cosElevation) / u / model.head;
      const uA = v.x;
      const AA = v.z * sinElevation - v.y * cosElevation;
      const N = v.z * cosElevation + v.y * sinElevation;
      return {
        u: uA,
        v: AA,
        f: BA,
        ok: BA > 0.06 && depthAt(uA, AA, 1 << SKULL) < N + F,
      };
    };
  }
  function strokeDecal(o, Q, y, F, J) {
    const G = Q.length;
    let X = 0;
    let A = 0;
    for (const e of Q) e.ok && ((X += e.f), A++);
    if (!(A < 2)) {
      o.lineWidth = max(J, F * (0.45 + 0.55 * clamp((X / A) * 1.15, 0, 1)));
      o.beginPath();
      if (y && A === G)
        (Q.forEach((e, a) => (a ? o.lineTo(e.u, e.v) : o.moveTo(e.u, e.v))), o.closePath());
      else {
        let e = 0;
        if (y) for (; Q[e].ok;) e++;
        let a = false;
        for (let c = 0; c < G; c++) {
          const h = Q[(e + c) % G];
          h.ok ? (a ? o.lineTo(h.u, h.v) : o.moveTo(h.u, h.v), (a = true)) : (a = false);
        }
      }
      o.stroke();
    }
  }
  function mV(o, Q, y, F, J) {
    const G = y.eyes;
    const X = dimensions.eyeAz;
    const A = 0.95 / F;
    model.faceUnder &&
      (o.save(),
      model.faceUnder(o, Q, y, geometry, {
        hi: J,
        minW: A,
        coat,
      }),
      o.restore());
    o.lineCap = "round";
    o.lineJoin = "round";
    const e = o.globalAlpha;
    const a = clamp(G.open, 0, 1.25);
    const c = clamp(G.happy || 0, 0, 1);
    const h = clamp(G.dizzy || 0, 0, 1);
    if (model.eyes)
      for (const iA of [1, -1]) {
        const W = decal(
          Q,
          iA * X + clamp(G.lookX || 0, -1, 1) * 0.09,
          dimensions.eyeEl + clamp(G.lookY || 0, -1, 1) * 0.09,
        );
        const b = smooth(W(0, 0).f, 0.08, 0.26);
        if (b <= 0) continue;
        o.globalAlpha = e * b;
        const qA = [];
        const i = max(c, 1 - smooth(a, 0.3, 0.55));
        o.strokeStyle = h > 0.5 || i > 0.5 ? coat.lid : coat.eye;
        if (h > 0.5) {
          const k = J ? 44 : 30;
          const f = (G.phase || 0) * iA;
          const v = dimensions.eyeR + 0.5;
          for (let BA = 0; BA <= k; BA++) {
            const uA = BA / k;
            const AA = uA * TAU * 2.15 + f;
            const N = v * (0.06 + 0.94 * uA);
            qA.push(W(cos(AA) * N * iA, sin(AA) * N));
          }
          strokeDecal(o, qA, false, dimensions.eyeW * 0.92, A);
          continue;
        }
        const I = dimensions.eyeR * mix(1, 0.75, h * 2);
        const E = J ? 40 : 26;
        const S = min(a, 1);
        let U = S > 0.12 ? mix(0.3, 1, (S - 0.12) / 0.88) : mix(-0.5, 0.3, S / 0.12);
        let m = mix(-0.5, -1, min(1, S / 0.3));
        const D = 0.16 * smooth(S, 0, 0.3) * (1 - smooth(S, 0.45, 0.95)) * (1 - c) * iA;
        a > 1 && ((U = a), (m = -a));
        U = mix(U, 0.62, c);
        m = mix(m, 0.62, c);
        const u = mix(mix(1.2, 0, S), -2, c);
        for (let k = 0; k < E; k++) {
          const f = (k / E) * TAU;
          const v = sin(f);
          qA.push(
            W(
              cos(f) * I * mix(1, 1.04, max(c, 1 - S)),
              u + I * ((v > 0 ? U * v : -m * v) - (v > 0 ? D * cos(f) * v : 0)),
            ),
          );
        }
        if (coat.pupil && i <= 0.5) {
          const k = qA.filter((f) => f.ok);
          k.length > 5 &&
            ((o.fillStyle = coat.pupil),
            o.beginPath(),
            k.forEach((f, v) => (v ? o.lineTo(f.u, f.v) : o.moveTo(f.u, f.v))),
            o.closePath(),
            o.fill());
        }
        strokeDecal(o, qA, true, dimensions.eyeW * mix(1, 1.12, c), A);
      }
    o.globalAlpha = e;
    const p = clamp((y.mouth && y.mouth.open) || 0, 0, 1.15);
    model.face &&
      (o.save(),
      model.face(o, Q, y, geometry, {
        hi: J,
        minW: A,
        coat,
      }),
      o.restore());
    if (model.mouth && p > 0.03) {
      const iA = decal(Q, 0, -0.3, 0.6);
      const W = smooth(iA(0, 0).f, 0.06, 0.24);
      const b = mix(2.8, 8, Math.sqrt(min(1, p)));
      const qA = 12.5 * p;
      const i = (m, D) => {
        const u = m.map((k) => iA(k[0], k[1])).filter((k) => k.ok);
        u.length < 3 ||
          ((o.fillStyle = D),
          o.beginPath(),
          u.forEach((k, f) => (f ? o.lineTo(k.u, k.v) : o.moveTo(k.u, k.v))),
          o.closePath(),
          o.fill());
      };
      const I = 3.2;
      const E = (m, D) => {
        const u = sin(m);
        return [
          cos(m) * b * D * (u < 0 ? 1 - 0.1 * u * u : 1),
          I - 1.6 * p + u * (u > 0 ? 2.2 * p : qA) * D,
        ];
      };
      const S = J ? 36 : 22;
      const U = Array.from(
        {
          length: S,
        },
        (m, D) => (D / S) * TAU,
      );
      if (W > 0) {
        o.globalAlpha = e * W;
        i(
          U.map((m) => E(m, 1)),
          coat.mouth,
        );
        i(
          U.map((m) => {
            const D = sin(m);
            const u = I - 1.6 * p - qA * 0.72 + D * qA * (D > 0 ? 0.26 : 0.2);
            return [cos(m) * b * 0.62, u];
          }),
          "#F2878C",
        );
        if (p > 0.35)
          for (const m of [1, -1])
            i(
              [
                [m * b * 0.74, I - 0.5 * p],
                [m * b * 0.34, I + 0.3 * p],
                [m * b * 0.52, I - 4.2 * p],
              ],
              "#FFFFFF",
            );
        o.globalAlpha = e;
      }
    }
    const T = y.spinner;
    const R =
      clamp(T.alpha || 0, 0, 1) *
      smooth(Q.headAxes.z.y * sinElevation + Q.headAxes.z.z * cosElevation, -0.5, -0.15);
    if (R > 0.01) {
      const iA = decal(Q, 0, dimensions.spinEl, 5);
      const W = dimensions.spinR;
      const b = (dimensions.spokeL - dimensions.spokeW) / 2;
      const qA = dimensions.spokeW / 2;
      const i = (((T.phase || 0) % 1) + 1) % 1;
      for (let I = 0; I < 8; I++) {
        const E = (I / 8) * TAU;
        const S = sin(E);
        const U = cos(E);
        const m = (BA, uA) => iA(-(S * BA) - U * uA, U * BA - S * uA);
        const D = m(W, 0);
        const u = D.ok ? smooth(D.f, 0.16, 0.42) : 0;
        if (u < 0.02) continue;
        const k = (((i - I / 8) % 1) + 1) % 1;
        const f = smooth(k, 0.12, 0.98);
        const v = [0, 1, 2].map((BA) => Math.round(mix(coat.spin[0][BA], coat.spin[1][BA], f)));
        o.fillStyle = "rgba(" + v + "," + R * u + ")";
        o.beginPath();
        for (let BA = 0; BA < 14; BA++) {
          const uA = BA < 7 ? 1 : -1;
          const AA = ((BA % 7) / 6) * PI - PI / 2 + (uA < 0 ? PI : 0);
          const N = m(W + uA * b + cos(AA) * qA, sin(AA) * qA);
          BA ? o.lineTo(N.u, N.v) : o.moveTo(N.u, N.v);
        }
        o.closePath();
        o.fill();
      }
    }
  }
  function sticker(o, Q, y, F, J, G) {
    o.lineJoin = o.lineCap = "round";
    o.strokeStyle = colors.sticker;
    o.lineWidth = (F ? J : 0) + 2.6;
    Q();
    o.stroke();
    y && ((o.fillStyle = y), Q(), o.fill());
    F && ((o.strokeStyle = F), (o.lineWidth = J), Q(), o.stroke());
  }
  const letters = {
    M: [
      10.6,
      [
        [0.2, 10.3],
        [0.9, 0.1],
        [4.7, 6.6],
        [8.5, -0.3],
        [9.5, 10],
      ],
    ],
    E: [
      6.6,
      [
        [6.3, 0.2],
        [0.5, 0],
        [0, 9.8],
        [6.6, 10.1],
      ],
      [
        [-0.3, 5.1],
        [5.3, 4.6],
      ],
    ],
    O: [
      9.4,
      [
        [5.4, -0.2],
        [1.5, 0.9],
        [-0.1, 5.2],
        [1.8, 9.4],
        [5.2, 10.1],
        [8.8, 8],
        [9.3, 4],
        [7.3, 0.6],
        [4, 0.1],
      ],
    ],
    W: [
      12,
      [
        [0, -0.2],
        [2.8, 10.1],
        [6, 2.6],
        [8.9, 9.8],
        [12.1, -0.6],
      ],
    ],
    "!": [
      1.2,
      [
        [0.9, -0.9],
        [0.4, 6.3],
      ],
      [
        [0.1, 9.7],
        [0.4, 10],
      ],
    ],
  };
  const pV = [
    [-7, 0.7],
    [4, -0.8],
    [-3, 0.5],
    [6, -0.3],
    [9, -0.9],
  ];
  const Rq = (o) => {
    const Q = Math.sin(o * 127.1 + 3.7) * 43758.5453;
    return (Q - Math.floor(Q)) * 2 - 1;
  };
  function inkLine(o, Q, y) {
    const F = Q.length;
    const J = [];
    const G = [];
    Q.forEach((X, A) => {
      const e = Q[max(0, A - 1)];
      const a = Q[min(F - 1, A + 1)];
      const c = hypot(a[0] - e[0], a[1] - e[1]) || 1;
      const h = y(A / (F - 1)) / 2;
      const p = (-(a[1] - e[1]) / c) * h;
      const T = ((a[0] - e[0]) / c) * h;
      J.push([X[0] + p, X[1] + T]);
      G.push([X[0] - p, X[1] - T]);
    });
    o.beginPath();
    J.concat(G.reverse()).forEach((X, A) => (A ? o.lineTo(X[0], X[1]) : o.moveTo(X[0], X[1])));
    o.closePath();
    o.fill();
    for (const [X, A] of [
      [Q[0], 0],
      [Q[F - 1], 1],
    ])
      (o.beginPath(), o.arc(X[0], X[1], y(A) / 2, 0, TAU), o.fill());
  }
  function kV(o, Q, y, F, J) {
    const G = y.loud == null ? 1 : clamp(y.loud, 0, 1);
    const X = clamp(y.meow, 0, 1);
    const A = model.word + (G > 0.5 ? "!" : "");
    const e = 3.1;
    const a = (y.boil || 0) * 31;
    const c = mix(0.72, 1, G) * mix(0.35, 1, X);
    const h = [...A].reduce((D, u) => D + letters[u][0] + e, -e);
    const p = (h / 2 + 10.5) * c;
    const T = 13.6 * c;
    const R = project(Q.head);
    const iA = clamp((Q.headAxes.z.x / model.head) * 1.5, -1, 1);
    let W = R.x + iA * 24;
    let b = R.y - 53.5 - 4 * G - (model.bubble || 0);
    F.view &&
      ((W = clamp(W, F.view[0] + p + 5, F.view[2] - p - 5)),
      (b = clamp(b, F.view[1] + T + 4.5, F.view[3])));
    const qA = (D, u, k, f, v, BA, uA) => {
      const AA = cos(v);
      const N = sin(v);
      const O =
        1 +
        uA * (sin(2 * v + BA) * 0.5 + sin(3 * v + BA * 1.7) * 0.35 + sin(5 * v + BA * 2.3) * 0.18);
      const H = k > 9 * c ? 0.86 : 1;
      return [
        D + Math.sign(AA) * Math.pow(abs(AA), H) * k * O,
        u + Math.sign(N) * Math.pow(abs(N), H) * f * O,
      ];
    };
    const i = (D, u, k, f, v, BA, uA, AA) => {
      const N = (MA) => qA(D, u, k, f, MA, v, BA);
      const O = k > 9 * c ? 64 : 24;
      const H = -2.2;
      o.fillStyle = "#FFFFFF";
      o.beginPath();
      for (let MA = 0; MA < O; MA++) {
        const x = N(H + (MA / O) * TAU);
        MA ? o.lineTo(x[0], x[1]) : o.moveTo(x[0], x[1]);
      }
      o.closePath();
      o.fill();
      const aA = [];
      for (let MA = 0; MA <= O; MA++) {
        const x = MA / O;
        const gA = H + x * (TAU + uA);
        const TA = N(gA);
        const NA = 1 + BA * 1.5 * (smooth(x, 0.8, 1) - smooth(1 - x, 0.86, 1) * 0.5);
        aA.push([D + (TA[0] - D) * NA, u + (TA[1] - u) * NA]);
      }
      k < 9 * c && ((o.strokeStyle = "#FFFFFF"), (o.lineWidth = AA + 3 * c), o.stroke());
      o.fillStyle = colors.ink;
      inkLine(
        o,
        aA,
        (MA) =>
          AA *
          (0.8 + 0.3 * sin(MA * 9 + v) * sin(MA * 4 + 1)) *
          (0.45 + 0.55 * smooth(min(MA, 1 - MA), 0, 0.09)),
      );
    };
    o.globalAlpha = J * smooth(X, 0.05, 0.4);
    o.lineJoin = o.lineCap = "round";
    const I = R.x + iA * 5;
    const E = W + clamp((I - W) * 0.55, -p * 0.62, p * 0.62);
    const S = T * Math.sqrt(1 - Math.pow((E - W) / p, 2)) + 1.2 * c;
    const U = clamp(I - E, -8, 8) * c;
    i(E + U * 0.35, b + S + 4.6 * c, 3.9 * c, 3 * c, 1.3 + a, 0.1, 0.4, 1.7 * c);
    i(E + U, b + S + 11.2 * c, 2.2 * c, 1.8 * c, 4.1 + a, 0.1, 0.4, 1.4 * c);
    i(W, b, p, T, 0.6 + a * 0.4, 0.045, 0.3, 3 * c);
    o.strokeStyle = colors.ink;
    let m = W - (h / 2) * c;
    [...A].forEach((D, u) => {
      const [k, ...f] = letters[D];
      const v = pV[u % pV.length];
      const BA = ((v[0] + 1.6 * Rq(u + a)) * PI) / 180;
      const uA = cos(BA);
      const AA = sin(BA);
      f.forEach((N, O) => {
        const H = N.map(([aA, MA], x) => {
          const gA = u * 40 + O * 9 + x + a;
          const TA = (aA - k / 2 + Rq(gA) * 0.32) * c;
          const NA = (MA - 5 + Rq(gA + 0.5) * 0.32) * c;
          return [m + (k / 2) * c + TA * uA - NA * AA, b + v[1] * c + TA * AA + NA * uA];
        });
        o.lineWidth = (2.45 + 0.35 * Rq(u * 3 + O)) * c;
        o.beginPath();
        o.moveTo(H[0][0], H[0][1]);
        for (let aA = 1; aA < H.length; aA++) {
          const MA = H[aA - 1];
          const x = H[aA];
          if (D === "O") {
            const gA = H[aA + 1];
            gA
              ? o.quadraticCurveTo(x[0], x[1], (x[0] + gA[0]) / 2, (x[1] + gA[1]) / 2)
              : o.lineTo(x[0], x[1]);
          } else {
            const gA = 0.045 * Rq(u * 7 + O * 3 + aA);
            o.quadraticCurveTo(
              (MA[0] + x[0]) / 2 - (x[1] - MA[1]) * gA,
              (MA[1] + x[1]) / 2 + (x[0] - MA[0]) * gA,
              x[0],
              x[1],
            );
          }
        }
        o.stroke();
      });
      m += (k + e) * c;
    });
  }

  // 按前后图层绘制睡眠、爱心、眩晕等效果。
  function drawFx(ctx, pose, options, F) {
    const J = options || {};
    const G = pose.fx || {};
    const X = J.layer;
    if (!(
      (G.zzz || 0) > 0.01 ||
      (G.hearts || 0) > 0.01 ||
      (G.stars || 0) > 0.01 ||
      (G.impactL || 0) > 0.01 ||
      (G.impactR || 0) > 0.01 ||
      (G.purr || 0) > 0.01 ||
      (G.meow || 0) > 0.01
    ))
      return;
    const A = F || solvePose(pose);
    const e = (((G.phase || 0) % 1) + 1) % 1;
    const a = X !== "back";
    const c = X !== "front";
    ctx.save();
    F || (ctx.translate(J.x || 0, J.y || 0), ctx.scale(J.scale || 1, J.scale || 1));
    const h = project(A.head);
    const p = ctx.globalAlpha;
    if (G.stars > 0.01) {
      const qA = 24 * (0.7 + 0.3 * G.stars);
      const i = A.head.y + 40;
      const I = [];
      for (let E = 0; E < 5; E++) {
        const S = (E / 5 + e) * TAU;
        I.push(vec3(A.head.x + cos(S) * qA, i + 1.5 * sin(S * 2), A.head.z + sin(S) * qA));
      }
      I.sort((E, S) => E.z - S.z);
      for (const E of I) {
        if (E.z < A.head.z ? !c : !a) continue;
        const U = project(E);
        const m = 4.1 * (0.85 + (0.15 * (E.z - A.head.z)) / qA) * mix(0.4, 1, G.stars);
        ctx.globalAlpha = p * clamp(G.stars * 1.5, 0, 1);
        sticker(
          ctx,
          () => {
            ctx.beginPath();
            for (let D = 0; D < 10; D++) {
              const u = -PI / 2 + (D * PI) / 5;
              const k = D & 1 ? m * 0.52 : m;
              D
                ? ctx.lineTo(U.x + cos(u) * k, U.y + sin(u) * k)
                : ctx.moveTo(U.x + cos(u) * k, U.y + sin(u) * k);
            }
            ctx.closePath();
          },
          colors.amber,
          null,
          0,
        );
      }
    }
    if (a && G.zzz > 0.01)
      for (let b = 0; b < 3; b++) {
        const qA = (e + b / 3) % 1;
        const i = smooth(qA, 0, 0.18) * (1 - smooth(qA, 0.72, 1)) * G.zzz;
        if (i < 0.02) continue;
        const I = mix(2.4, 5.4, qA);
        const E = h.x + 17 + qA * 17 + sin(qA * 7) * 2.2;
        const S = h.y - 20 - qA * 30;
        const U = -0.14 + 0.1 * sin(qA * 6);
        ctx.globalAlpha = p * i;
        ctx.save();
        ctx.translate(E, S);
        ctx.rotate(U);
        sticker(
          ctx,
          () => {
            ctx.beginPath();
            ctx.moveTo(-I * 0.8, -I);
            ctx.lineTo(I * 0.8, -I);
            ctx.lineTo(-I * 0.8, I);
            ctx.lineTo(I * 0.8, I);
          },
          null,
          "#3a3a3a",
          mix(1.5, 2.2, qA),
        );
        ctx.restore();
      }
    if (a && G.hearts > 0.01)
      for (let b = 0; b < 3; b++) {
        const qA = (e + b / 3) % 1;
        const i = smooth(qA, 0, 0.15) * (1 - smooth(qA, 0.7, 1)) * G.hearts;
        if (i < 0.02) continue;
        const I = b === 1 ? -1 : 1;
        const E = mix(2.6, 4.8, smooth(qA, 0, 0.5));
        const S = h.x + I * (22 + 9 * qA + 2.5 * sin(qA * 9 + b));
        const U = h.y - 14 - qA * 32;
        ctx.globalAlpha = p * i;
        ctx.save();
        ctx.translate(S, U);
        ctx.rotate(0.16 * sin(qA * 8 + b));
        ctx.scale(E, E);
        const m = () => {
          ctx.beginPath();
          ctx.moveTo(0, 1);
          ctx.bezierCurveTo(-1.5, -0.05, -1.15, -1.15, -0.5, -1.05);
          ctx.bezierCurveTo(-0.2, -1, 0, -0.75, 0, -0.5);
          ctx.bezierCurveTo(0, -0.75, 0.2, -1, 0.5, -1.05);
          ctx.bezierCurveTo(1.15, -1.15, 1.5, -0.05, 0, 1);
          ctx.closePath();
        };
        ctx.lineJoin = "round";
        ctx.strokeStyle = colors.sticker;
        ctx.lineWidth = 2.6 / E;
        m();
        ctx.stroke();
        ctx.fillStyle = colors.amber;
        ctx.fill();
        ctx.restore();
      }
    a && G.meow > 0.01 && kV(ctx, A, G, J, p);
    if (c && G.purr > 0.01) {
      const b = project(mixVector(A.chest, A.head, 0.15));
      const qA = A.pelvis.x;
      const i = A.chest.x;
      const I = min(qA - 17, i - 18, h.x - 24);
      const E = max(qA + 17, i + 18, h.x + 24);
      ctx.lineCap = "round";
      for (const S of [-1, 1])
        for (let U = 0; U < 3; U++) {
          const m = (e * 2 + U / 3) % 1;
          const D = 29 + m * 11;
          const u = smooth(m, 0, 0.25) * (1 - smooth(m, 0.55, 1)) * G.purr;
          if (u < 0.02) continue;
          ctx.globalAlpha = p * u;
          ctx.strokeStyle = colors.grey;
          ctx.lineWidth = 1.5;
          const k = 0.3;
          ctx.beginPath();
          ctx.arc(S > 0 ? E - 24 : I + 24, b.y, D, S > 0 ? -k : PI - k, S > 0 ? k : PI + k);
          ctx.stroke();
        }
    }
    const T = A._.F.dir(vec3(0, 0, 1));
    const R = G.impactL || 0;
    const iA = G.impactR || 0;
    const W = R > 0.01 && iA > 0.01;
    if (T.z > 0.1 ? a : c)
      for (const [b, qA] of W
        ? [[max(R, iA), mixVector(A.legFL.foot, A.legFR.foot, 0.5)]]
        : [
            [R, A.legFL.foot],
            [iA, A.legFR.foot],
          ]) {
        if (b < 0.01) continue;
        const i = qA;
        const I = pose.root.y;
        const E = (W ? 17 : 11) + (1 - b) * 7;
        const S = (3 + 5 * b) * (W ? 1.15 : 1);
        const U = atan2(T.x, T.z);
        ctx.globalAlpha = p * clamp(b * 1.8, 0, 1);
        ctx.lineCap = "round";
        for (const m of [0, 1]) {
          ctx.beginPath();
          for (let D = -2; D <= 2; D++) {
            const u = U + D * 0.62;
            const k = D & 1 ? 0.6 : 1;
            const f = sin(u);
            const v = cos(u);
            ctx.moveTo(i.x + f * E, (i.z + v * E) * sinElevation - I * cosElevation);
            ctx.lineTo(
              i.x + f * (E + S * k),
              (i.z + v * (E + S * k)) * sinElevation - I * cosElevation,
            );
          }
          ctx.strokeStyle = m ? "#2b2b2b" : colors.sticker;
          ctx.lineWidth = m ? 2 : 4.4;
          ctx.stroke();
        }
      }
    ctx.restore();
  }
  function xV(o, Q, y) {
    const F = 1 / y;
    const J = (G, X) => {
      o.strokeStyle = X;
      o.lineWidth = max(1.1, 1.4 * F);
      o.beginPath();
      G.forEach((A, e) => {
        const a = project(A);
        e ? o.lineTo(a.x, a.y) : o.moveTo(a.x, a.y);
      });
      o.stroke();
      o.fillStyle = "#fff";
      G.forEach((A) => {
        const e = project(A);
        o.beginPath();
        o.arc(e.x, e.y, max(1.15, 1.5 * F), 0, TAU);
        o.fill();
        o.lineWidth = max(0.5, 0.7 * F);
        o.stroke();
      });
    };
    o.lineCap = o.lineJoin = "round";
    J([Q.chest, Q.legFL.hip, Q.legFL.knee, Q.legFL.paw, Q.legFL.toe], "#33b5e5");
    J([Q.pelvis, Q.legBL.hip, Q.legBL.knee, Q.legBL.paw, Q.legBL.toe], "#33b5e5");
    J([Q.chest, Q.legFR.hip, Q.legFR.knee, Q.legFR.paw, Q.legFR.toe], "#ff5d73");
    J([Q.pelvis, Q.legBR.hip, Q.legBR.knee, Q.legBR.paw, Q.legBR.toe], "#ff5d73");
    J([Q.pelvis].concat(Q.tail), "#b07cff");
    J([Q.head, Q.earL.base, Q.earL.tip], "#5fd38d");
    J([Q.head, Q.earR.base, Q.earR.tip], "#5fd38d");
    J([Q.pelvis, Q.spine, Q.chest, Q.neck, Q.head], "#EAB73C");
  }

  // 每帧入口。先应用物种的姿态修正，再求骨架、绘制阴影和身体。
  function draw(ctx, pose, options) {
    const F = options || {};
    const J = F.scale || 1;
    selectCoat(F.coat);
    model.pose && (pose = model.pose(pose, geometry));
    let G = J;
    if (ctx.getTransform) {
      const a = ctx.getTransform();
      G *= hypot(a.a, a.b) || 1;
    }
    const X = G > 3;
    const A = X ? 1 : 2;
    const e = solvePose(pose);
    YA(e, pose, false);
    ctx.save();
    ctx.translate(F.x || 0, F.y || 0);
    ctx.scale(J, J);
    F.shadow !== false && oq(ctx, pose, X);
    F.fx !== false &&
      drawFx(
        ctx,
        pose,
        {
          layer: "back",
        },
        e,
      );
    if (X) YA(e, pose, true);
    vq(A);
    Aq(G, A, e, pose);
    F.outline !== false &&
      ((ctx.fillStyle = colors.sticker), Nq(ctx, zq(xA, dimensions.outline, 6)), ctx.fill());
    ctx.fillStyle = coat.fur;
    Nq(ctx, zq(xA, 0, 1));
    ctx.fill();
    model.paint &&
      (ctx.save(),
      ctx.clip(),
      model.paint(ctx, e, pose, geometry, {
        hi: X,
        coat,
      }),
      ctx.restore(),
      Nq(ctx, zq(xA, 0, 1)));
    coat.stripe && (ctx.save(), ctx.clip(), nV(ctx, e, pose, X), ctx.restore());
    mV(ctx, e, pose, G / 1, X);
    if (F.rim !== false) dq(ctx, G, e);
    F.fx !== false &&
      drawFx(
        ctx,
        pose,
        {
          layer: "front",
          view: F.view && [
            (F.view[0] - (F.x || 0)) / J,
            (F.view[1] - (F.y || 0)) / J,
            (F.view[2] - (F.x || 0)) / J,
            (F.view[3] - (F.y || 0)) / J,
          ],
        },
        e,
      );
    F.debug && xV(ctx, e, J);
    ctx.restore();
    return e;
  }
  const geometry = {
    V: vec3,
    add: addScaled,
    sub: subtract,
    dot,
    len: magnitude,
    nrm: normalize,
    lerpV: mixVector,
    cross,
    bez: bezier,
    rot: rotate,
    mix,
    clamp,
    smooth,
    project,
    decal,
    strokeDecal,
    band,
    inkLine,
    sticker,
    LETTERS: letters,
    COL: colors,
    SE: sinElevation,
    CE: cosElevation,
    TAU,
    depthAt,
    BODY,
    TAIL,
    SKULL,
    EARL: LEFT_EAR,
    EARR: RIGHT_EAR,
    get DIM() {
      return dimensions;
    },
    hp: (o, Q, y, F) => o._.hp(Q, y, F),
    dir: (o, Q) => o._.F.dir(Q),
    up: (o) => o._.up,
    back: (o) => o._.back,
    spine: (o, Q) => bezier(o.pelvis, o._.mid, o.chest, Q),
    lump: (o, Q, y, F, J, G, X, A) => {
      const e = Q.headAxes;
      const a = project(Q._.hp(y, F, J));
      const c = [project(e.x), project(e.y), project(e.z)];
      const h = [G, X, A];
      for (let p = 0; p < 40; p++) {
        const T = (p / 40) * TAU;
        const R = cos(T);
        const iA = sin(T);
        let W = 0;
        let b = 0;
        let qA = 0;
        const i = c.map((I, E) => {
          const S = (I.x * R + I.y * iA) * h[E];
          qA += S * S;
          return S;
        });
        qA = sqrt(qA) || 1;
        c.forEach((I, E) => {
          W += (I.x * h[E] * i[E]) / qA;
          b += (I.y * h[E] * i[E]) / qA;
        });
        p ? o.lineTo(a.x + W, a.y + b) : o.moveTo(a.x + W, a.y + b);
      }
      o.closePath();
    },
  };
  const api = {
    solve: (
      (o) =>
      (Q, ...y) => (selectCoat(), o(model.pose ? model.pose(Q, geometry) : Q, ...y))
    )(solvePose),
    draw,
    drawFx,
    project,
    addAnimal: registerAnimal,
    ANIMALS: animals,
    get animal() {
      return coats[coatKey].animal || "cat";
    },
    get DIM() {
      return dimensions;
    },
    COLORS: colors,
    COATS: coats,
    ELEVATION: elevation,
    get coat() {
      return coatKey;
    },
    set coat(o) {
      coats[o] && (coatKey = o);
    },
  };
  host.CatRig = api;
  typeof module !== "undefined" && (module.exports = api);
})(typeof globalThis !== "undefined" ? globalThis : window);
