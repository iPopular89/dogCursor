// CatCursor contributors (MIT) · 详见项目根目录 LICENSE
// 仓鼠扩展。注册独立的毛色、身体比例和动作，保留上游加载顺序。
"use strict";
(function (host) {

  const canRequire = typeof require !== "undefined";
  const Rig = host.CatRig || (canRequire ? require("./rig.js") : null);
  const Clips = host.CatClips || (canRequire ? require("./clips.js") : null);
  const { sin, cos, sqrt, max, min, abs, PI, hypot } = Math;
  const TAU = PI * 2;
  const tools = Clips.tools;
  const { clamp, mix, ss, bump, win, clone, over, add, seq, DEG } = tools;
  const eq = {
    head: 0.92,
    skull: [24.5, 20.5, 21],
    cheek: [12, 10, 11],
    cx: 15,
    cy: -8.5,
    cz: 6,
    bodyR: 18,
    earX: 19,
    earY: 16,
    earR: 7.2,
    bz: 0.55,
    hy: 0.62,
    hz: 0.6,
    hz0: 4,
    by: 10.5,
    tl: -40,
    tlen: 11.5,
    tr: [3, 2.6],
  };
  function iq(M, _, hA) {
    const d = {
      x: 0,
      y: M.SE,
      z: M.CE,
    };
    const DA = M.nrm(M.V(...hA.map((l) => M.dot(l, d) / M.dot(l, l))));
    const n = M.nrm(M.cross(abs(DA.y) < 0.9 ? M.V(0, 1, 0) : M.V(1, 0, 0), DA));
    const Y = M.cross(DA, n);
    const s = M.project(_);
    const t = hA.map(M.project);
    return {
      q: DA,
      e1: n,
      e2: Y,
      at: (l, q, V) => [
        s.x + t[0].x * l + t[1].x * q + t[2].x * V,
        s.y + t[0].y * l + t[1].y * q + t[2].y * V,
      ],
      depth: s.depth,
      rim(l) {
        const q = cos(l);
        const V = sin(l);
        return this.at(n.x * q + Y.x * V, n.y * q + Y.y * V, n.z * q + Y.z * V);
      },
    };
  }
  const cq = (M, _) => {
    _.forEach((hA, d) => (d ? M.lineTo(hA[0], hA[1]) : M.moveTo(hA[0], hA[1])));
    M.closePath();
  };
  const HA = (M, _, hA, d, DA) => {
    const n = hypot(d.x - _.x, d.y - _.y);
    const Y = Math.atan2(d.y - _.y, d.x - _.x);
    const s = Math.acos(max(-1, min(1, (hA - DA) / max(n, 0.001))));
    if (n <= abs(hA - DA)) {
      const [t, l] = hA > DA ? [_, hA] : [d, DA];
      M.moveTo(t.x + l, t.y);
      M.arc(t.x, t.y, l, 0, TAU);
      return;
    }
    M.arc(_.x, _.y, hA, Y + s, Y - s + TAU);
    M.arc(d.x, d.y, DA, Y - s, Y + s);
    M.closePath();
  };
  const LA = (M, _, hA = 28) =>
    cq(
      M,
      Array.from(
        {
          length: hA,
        },
        (d, DA) => _.rim((DA / hA) * TAU),
      ),
    );
  function tA(M, _, hA, d, DA, n, Y = 24) {
    d = _.nrm(d);
    const s = hA.q;
    const t = _.dot(d, s);
    const l = sqrt(1 - DA * DA);
    const q = _.sub(s, _.V(d.x * t, d.y * t, d.z * t));
    const V = _.len(q);
    const r = _.nrm(q, abs(d.y) < 0.9 ? _.nrm(_.V(d.z, 0, -d.x)) : _.V(1, 0, 0));
    const g = _.cross(d, r);
    const C = V < 1e-5 ? (t > 0 ? -2 : 2) : (-DA * t) / (l * V);
    if (C >= 1 && t < DA) return;
    const w = [];
    const L = C >= 1 ? 0 : C <= -1 ? PI : Math.acos(C);
    const P = (EA) => {
      const Z = l * cos(EA);
      const IA = l * sin(EA);
      return _.V(
        d.x * DA + r.x * Z + g.x * IA,
        d.y * DA + r.y * Z + g.y * IA,
        d.z * DA + r.z * Z + g.z * IA,
      );
    };
    M.fillStyle = n;
    M.beginPath();
    if (!L) LA(M, hA, 40);
    else {
      const EA = max(6, Math.ceil((Y * L) / PI));
      for (let Z = 0; Z <= EA; Z++) {
        const IA = P(L * ((2 * Z) / EA - 1));
        w.push(hA.at(IA.x, IA.y, IA.z));
      }
      if (L < PI) {
        const Z = P(L);
        const IA = Math.atan2(_.dot(Z, hA.e2), _.dot(Z, hA.e1));
        const zA = Math.atan2(_.dot(d, hA.e2), _.dot(d, hA.e1)) - IA;
        const rq = Math.atan2(sin(zA), cos(zA));
        const nA = Math.ceil(abs(rq) * 6);
        for (let vA = 1; vA < 2 * nA; vA++) w.push(hA.rim(IA + (rq * vA) / nA));
      }
      cq(M, w);
    }
    M.fill();
  }
  const Qq = (() => {
    const M = (l) => {
      const q = hypot(...l);
      return l.map((V) => V / q);
    };
    const _ = (l, q) => l[0] * q[0] + l[1] * q[1] + l[2] * q[2];
    const d = [];
    const DA = [
      [M([0.62, -0.5, 0.62]), 0.79],
      [M([-0.62, -0.5, 0.62]), 0.79],
      [M([0, -0.6, 1]), 0.82],
    ];
    const n = M([0, -0.62, 1]);
    const Y = [1, 0, 0];
    const s = [0, n[2], -n[1]];
    const t = (l, q) =>
      [0, 1, 2].map((V) => n[V] * cos(q) + (Y[V] * cos(l) + s[V] * sin(l)) * sin(q));
    for (let l = 0; l < 64; l++) {
      let q = 1.6;
      for (; q > 0.1 && !DA.some(([V, r]) => _(t((l / 64) * TAU, q), V) > r);) q -= 0.005;
      d.push(q);
    }
    for (let l = 0; l < 5; l++) {
      const q = d.slice();
      for (let V = 0; V < 64; V++) d[V] = (q[(V + 64 - 1) % 64] + 2 * q[V] + q[(V + 1) % 64]) / 4;
    }
    return d.map((l, q) => {
      const V = t((q / 64) * TAU, l);
      return {
        x: V[0],
        y: V[1],
        z: V[2],
      };
    });
  })();
  function wA(M, _, hA, d) {
    const DA = Qq;
    const n = DA.length;
    const Y = DA.map((g) => _.dot(g, hA.q));
    let s = 0;
    for (; s < n && Y[s] > 0;) s++;
    if (s < n) {
      let g = 0;
      for (; g < n && Y[(s + g) % n] <= 0;) g++;
      if (g === n) return;
    }
    const t = [];
    const l = (g, C) => {
      const w = Y[g] / (Y[g] - Y[C]);
      const L = _.lerpV(DA[g], DA[C], w);
      return Math.atan2(_.dot(L, hA.e2), _.dot(L, hA.e1));
    };
    let q = null;
    let V = null;
    const r = (g, C) => {
      let w = (C - g) % TAU;
      w < 0 && (w += TAU);
      w > PI * 1.5 && (w -= TAU);
      const L = Math.ceil(abs(w) * 6);
      for (let P = 1; P < L; P++) t.push(hA.rim(g + (w * P) / L));
    };
    for (let g = 0; g < n; g++) {
      const C = (s + g) % n;
      const w = (C + 1) % n;
      Y[C] > 0 && t.push(hA.at(DA[C].x, DA[C].y, DA[C].z));
      if (Y[C] > 0 != Y[w] > 0) {
        const L = l(C, w);
        Y[w] > 0 ? (q != null ? r(q, L) : (V = L)) : (q = L);
        t.push(hA.rim(L));
      }
    }
    q != null && V != null && r(q, V);
    M.fillStyle = d;
    M.beginPath();
    cq(M, t);
    M.fill();
  }
  const Wq = (M, _) => ({
    x: M.x * _,
    y: M.y * _,
    z: M.z * _,
  });
  const tV = (M) => {
    const _ = (M.ham || {}).cheek || 0;
    return {
      x: eq.cx + 2.5 * _,
      y: eq.cy,
      z: eq.cz,
      r: [eq.cheek[0] + 3.4 * _, eq.cheek[1] + 2.6 * _, eq.cheek[2] + 2 * _],
    };
  };
  function fq(M) {
    const _ = tV(M);
    return [
      [
        Object.assign({}, _),
        Object.assign({}, _, {
          x: -_.x,
        }),
      ],
    ];
  }
  const Oq = (M, _) => {
    const hA = -clamp(_.pitch, -0.5, 1.7) * 0.8;
    const d = -0.52 - 0.5 * clamp(_.splay, -0.6, 1);
    const DA = eq.earR;
    const n = eq.earX - 4;
    const Y = eq.earY - 5;
    const s = -2;
    const t = DA * 0.95 * cos(hA);
    const l = DA * 0.95 * sin(hA);
    return {
      x: M * (n - t * sin(d)),
      y: Y + t * cos(d),
      z: s + l,
      a: hA,
      b: M * d,
      r: DA,
    };
  };
  function wV(M, _) {
    const hA = Oq(M, _);
    const d = [];
    for (let DA = 0; DA < 3; DA++) {
      const n = 1 - DA * 0.18;
      d.push({
        x: hA.x * n + M * (eq.earX - 6) * (1 - n),
        y: hA.y * n + (eq.earY - 7) * (1 - n),
        z: hA.z * n - 2 * (1 - n),
        hw: hA.r,
        hh: hA.r,
        th: hA.r,
        a: hA.a,
        b: hA.b,
      });
    }
    return d;
  }
  const _q = {
    S: [
      7,
      [
        [6.9, 1.6],
        [5.4, 0.1],
        [2.6, -0.1],
        [0.5, 1.7],
        [1.1, 3.9],
        [3.6, 5],
        [6.1, 6.3],
        [6.6, 8.3],
        [4.7, 10],
        [2, 10],
        [-0.2, 8.3],
      ],
    ],
    Q: [
      10.2,
      [
        [5.4, -0.2],
        [2.3, 0.4],
        [0.3, 2.8],
        [0, 6],
        [1.5, 9],
        [4.4, 10.2],
        [7.4, 9],
        [9.1, 6.2],
        [9, 3],
        [7.1, 0.6],
        [4.2, -0.1],
      ],
      [
        [5.4, 6.9],
        [9.8, 10.9],
      ],
    ],
    U: [
      8.4,
      [
        [0.1, -0.2],
        [0, 4.2],
        [0.5, 7.6],
        [1.9, 9.6],
        [4.1, 10.2],
        [6.3, 9.6],
        [7.8, 7.5],
        [8.2, 4],
        [8.3, -0.4],
      ],
    ],
    A: [
      8.8,
      [
        [-0.2, 10.2],
        [4.3, -0.4],
        [8.9, 10],
      ],
      [
        [1.7, 6.8],
        [7.2, 6.5],
      ],
    ],
    K: [
      7.4,
      [
        [0.4, -0.3],
        [0.2, 10.2],
      ],
      [
        [7, -0.2],
        [0.6, 5.6],
      ],
      [
        [2.5, 4.2],
        [7.6, 10.2],
      ],
    ],
  };
  function iV(M, _) {
    for (const g in _q) _.LETTERS[g] || (_.LETTERS[g] = _q[g]);
    M = clone(M);
    const hA = M.pelvis;
    const d = M.chest;
    const DA = M.head;
    const n = DA.x - d.x;
    const Y = DA.y - d.y;
    const s = DA.z - d.z;
    const t = d.y - hA.y;
    hA.y = eq.by + 1 + 0.36 * hA.y;
    d.y = hA.y - 1 + 0.62 * t;
    hA.z *= eq.bz;
    d.z *= eq.bz;
    DA.x = d.x + 0.75 * n;
    DA.y = d.y + eq.hy * Y;
    DA.z = d.z + eq.hz * s + eq.hz0;
    const l = M.legFL;
    const q = M.legFR;
    const V = ss(0, 34, min(l.y, q.y)) * ss(28, 38, min(l.z, q.z));
    d.y += 11 * V;
    d.z += 4 * V;
    DA.y += 11 * V;
    DA.z += 3 * V;
    for (const g of [M.legBL, M.legBR]) g.y > 0 && (g.y *= 0.5);
    const r = M.eyes.open;
    M.eyes.open = r < 0.42 ? 0.1 * r : mix(0.042, max(r, 0.6), ss(0.42, 0.5, r));
    M.ham = {
      cheek: clamp(max(M.tail.wave, M.spinner.alpha * (0.72 + 0.28 * tools.sin(M.spinner.phase)))),
      nose: sin(M.tail.phase),
    };
    M.tail = Object.assign(M.tail, {
      lift: mix(180, mix(eq.tl, 35, ss(4, 16, t)), clamp(M.tail.ground)) * DEG,
      curlUp: 0.6,
      side: 0.4 * clamp(M.tail.side, -0.6, 0.6),
      curlSide: 0,
      wave: 0,
      phase: 0,
    });
    return M;
  }
  function Tq(M, _, hA, d, DA) {
    const n = hA.headAxes;
    const Y = [n.x, n.y, n.z].map(_.project);
    const s = _.project(_.hp(hA, 0, d.y * DA, d.z * DA));
    const t = Y[0].x * d.x * DA;
    const l = Y[0].y * d.x * DA;
    const q = [];
    for (let V = 0; V < 40; V++) {
      const r = (V / 40) * TAU;
      const g = cos(r);
      const C = sin(r);
      const w = Y.map((IA, zA) => (IA.x * g + IA.y * C) * d.r[zA] * DA);
      const L = hypot(...w) || 1;
      const P = t * g + l * C > 0 ? 1 : -1;
      let EA = s.x + P * t;
      let Z = s.y + P * l;
      Y.forEach((IA, zA) => {
        EA += (IA.x * d.r[zA] * DA * w[zA]) / L;
        Z += (IA.y * d.r[zA] * DA * w[zA]) / L;
      });
      q.push([EA, Z]);
    }
    cq(M, q);
  }
  function gV(M, _, hA, d, { coat: DA }) {
    const { V: n, project: Y, smooth: s } = d;
    const t = _.headAxes;
    const l = d.DIM.skull;
    const q = Y(_.head).depth;
    const V = d.nrm(d.sub(_.chest, _.pelvis), n(0, 1, 0));
    const r = d.back(_);
    const g = d.cross(r, V);
    const C = d.len(d.sub(_.chest, _.pelvis)) / 2;
    const w = eq.bodyR + 1.5;
    const L = d.up(_);
    const P = iq(d, d.lerpV(_.pelvis, _.chest, 0.5), [Wq(g, w), Wq(r, w), Wq(V, C + w)]);
    const EA = ["legFL", "legFR", "legBL", "legBR"]
      .map((vA) => {
        const WA = _[vA];
        const jq = Y(WA._front ? d.lerpV(WA.hip, _.chest, 0.22) : WA.knee);
        const YA = Y(WA.paw);
        const vq = WA.dir;
        const hq = d.nrm(d.cross(n(0, 1, 0), vq), n(1, 0, 0));
        const oq = iq(d, WA.foot, [Wq(hq, 5.4), Wq(d.cross(vq, hq), 4.8), Wq(vq, 7.2)]);
        const XA = Y(WA.foot);
        const Sq = WA._front ? s(WA.paw.y - hA.root.y, 12, 26) : 1;
        const FA = s(oq.depth - P.depth, -7, -1);
        const pA = min(FA, s(oq.depth - q, 3, 9));
        const mq = (uq) => {
          uq > 0 &&
            Sq > 0 &&
            ((M.fillStyle = DA.fur),
            M.beginPath(),
            WA._front ? HA(M, jq, 5 * Sq * uq, YA, 4.6 * Sq * uq) : HA(M, jq, 8.2 * uq, YA, 5 * uq),
            M.fill());
        };
        const qV = (uq) => {
          uq <= 0 ||
            ((M.fillStyle = DA.pink),
            M.beginPath(),
            cq(
              M,
              Array.from(
                {
                  length: 20,
                },
                (yV, j) => {
                  const xA = oq.rim((j / 20) * TAU);
                  return [XA.x + (xA[0] - XA.x) * uq, XA.y + (xA[1] - XA.y) * uq];
                },
              ),
            ),
            M.fill());
        };
        return {
          depth: oq.depth,
          overBody: FA,
          overHead: pA,
          fur: mq,
          paw: qV,
        };
      })
      .sort((vA, WA) => vA.depth - WA.depth);
    const Z = (vA) => {
      for (const WA of EA) WA.fur(vA(WA));
      for (const WA of EA) WA.paw(vA(WA));
    };
    const IA = tV(hA);
    const zA = iq(d, _.head, [Wq(t.x, l[0] * 1.14), Wq(t.y, l[1] * 1.06), Wq(t.z, l[2] * 1.05)]);
    const rq = (vA) => {
      vA <= 0 ||
        (M.save(),
        M.beginPath(),
        d.lump(M, _, 0, 0, 0, l[0] * vA, l[1] * vA, l[2] * vA),
        Tq(M, d, _, IA, vA),
        (M.fillStyle = DA.fur),
        M.fill(),
        M.clip(),
        wA(M, d, zA, DA.cream),
        M.restore());
    };
    const nA = s(q - P.depth, -8, 0);
    Z((vA) => (vA.overBody < 1 ? 1 : 0));
    nA < 1 && rq(1);
    M.fillStyle = DA.fur;
    M.beginPath();
    LA(M, P);
    M.fill();
    tA(M, d, P, n(0, -1, mix(0.35, 0.1, L)), mix(0.56, 0.42, L), DA.cream);
    Z((vA) => (vA.overHead < 1 ? vA.overBody : 0));
    rq(nA);
    for (const vA of [1, -1]) {
      const WA = Oq(vA, vA > 0 ? hA.earL : hA.earR);
      const jq = cos(WA.a);
      const YA = sin(WA.a);
      const vq = cos(WA.b);
      const hq = sin(WA.b);
      const oq = (pA, mq, qV) => {
        const uq = mq * jq - qV * YA;
        const yV = mq * YA + qV * jq;
        const j = pA * vq - uq * hq;
        const xA = pA * hq + uq * vq;
        return n(
          t.x.x * j + t.y.x * xA + t.z.x * yV,
          t.x.y * j + t.y.y * xA + t.z.y * yV,
          t.x.z * j + t.y.z * xA + t.z.z * yV,
        );
      };
      const XA = iq(d, d.hp(_, WA.x, WA.y, WA.z), [oq(WA.r, 0, 0), oq(0, WA.r, 0), oq(0, 0, WA.r)]);
      const Sq = Y((vA > 0 ? _.earL : _.earR).tip);
      const FA =
        s(
          Sq.depth + WA.r - d.depthAt(Sq.x, Sq.y, (1 << d.EARL) | (1 << d.EARR) | (1 << d.SKULL)),
          2,
          7,
        ) * s(XA.depth - q, -16, -9);
      FA <= 0 || tA(M, d, XA, n(vA * 0.6, 0.05, 1), mix(1, 0.72, FA), DA.pink, 16);
    }
    for (const vA of EA) vA.fur(vA.overHead ** 4);
    for (const vA of EA) vA.paw(vA.overHead);
  }
  function uV(M, _, hA, d, { hi: DA, coat: n }) {
    const Y = clamp(hA.mouth.open, 0, 1.15);
    const s = M.globalAlpha;
    const t = (hA.ham || {}).nose || 0;
    const l = d.decal(_, 0, -0.2, 0.4);
    const q = d.smooth(l(0, 0).f, 0.05, 0.22);
    if (q <= 0) return;
    M.globalAlpha = s * q;
    const V = (r, g) => {
      const C = r.map((w) => l(w[0], w[1])).filter((w) => w.ok);
      C.length < 3 ||
        ((M.fillStyle = g),
        M.beginPath(),
        cq(
          M,
          C.map((w) => [w.u, w.v]),
        ),
        M.fill());
    };
    if (Y > 0.03) {
      const r = mix(2, 6, sqrt(min(1, Y)));
      const g = 10.5 * Y;
      const C = -3.2;
      V(
        Array.from(
          {
            length: 24,
          },
          (L, P) => {
            const EA = (P / 24) * TAU;
            const Z = sin(EA);
            return [cos(EA) * r * (Z > 0 ? 1 : 1 - 0.12 * Z * Z), C + Z * (Z > 0 ? 1.6 : g)];
          },
        ),
        n.mouth,
      );
      const w = 3.4 * min(1, Y * 1.5);
      V(
        [
          [-2.3, C + 1.4],
          [2.3, C + 1.4],
          [2, C - w],
          [-2, C - w],
        ],
        "#FFFFFF",
      );
    }
    V(
      Array.from(
        {
          length: 16,
        },
        (r, g) => {
          const C = (g / 16) * TAU;
          const w = sin(C);
          return [
            cos(C) * (2.7 + 0.25 * t) * (w < 0 ? 1 + 0.45 * w : 1),
            0.7 * t + w * (w > 0 ? 1.5 : 2.1),
          ];
        },
      ),
      n.nose,
    );
  }

  // 向共享骨架注册该物种，只有选中相应毛色才会使用。
  Rig.addAnimal("hamster", {
    coats: {
      hamster: {
        label: "Golden hamster",
        fur: "#EDBB72",
        rim: "#D99F52",
        eye: "#FFF6E2",
        lid: "#5A3512",
        pupil: "#1D0D04",
        spin: [
          [255, 255, 255],
          [176, 112, 42],
        ],
        mouth: "#7A1E2A",
        cream: "#FFF3DC",
        pink: "#F2A79B",
        nose: "#D9695F",
      },
    },
    dim: {
      skull: eq.skull,
      thigh: 9,
      shin: 8.5,
      upper: 10,
      fore: 10,
      tailN: 12,
      tailLen: eq.tlen,
      tailR0: eq.tr[0],
      tailR1: eq.tr[1],
      eyeAz: 0.45,
      eyeEl: 0.16,
      eyeR: 5.7,
      eyeW: 1.5,
      spinEl: 0.92,
      spinR: 6.6,
      spokeL: 4.8,
      spokeW: 3.1,
    },
    head: eq.head,
    headPull: 1,
    scale: 0.94,
    badge: [23, 52, 0.68],
    body: {
      pelvis: [eq.bodyR + 2, eq.bodyR + 2.5],
      mid: [eq.bodyR + 1, eq.bodyR + 1],
      chest: [eq.bodyR - 1.5, eq.bodyR - 1],
      neck: [eq.bodyR - 2, eq.bodyR - 0.5],
      front: [6.4, 5.4],
      back: [
        [8, 10],
        [6.6, 8],
      ],
      paw: 4.5,
      foot: [4.2, 6.4, 4.8],
    },
    earMelt: 3,
    earLoose: true,
    word: "SQUEAK",
    mouth: false,
    skull: fq,
    ears: wV,
    pose: iV,
    paint: gV,
    face: uV,
  });
  const cA = (M, _, hA, d, DA) => (
    (M.tail.phase = 1.5 * win(_, hA, d, (d - hA) * 0.25) * tools.sin((DA * (_ - hA)) / (d - hA))),
    M
  );
  const lq = (M, _, hA) => {
    if (hA) for (const d in _) for (const DA in _[d]) M[d][DA] += _[d][DA] * hA;
    return M;
  };
  const _A = (M, _) => {
    const hA = {};
    for (const d in M) {
      hA[d] = {};
      for (const DA in M[d]) hA[d][DA] = M[d][DA] - _[d][DA];
    }
    return hA;
  };
  const SA = (M) => {
    const _ = Clips.animal;
    Clips.animal = "cat";
    const hA = Clips.clips[M].pose(0);
    Clips.animal = _;
    return hA;
  };
  const ZA = (M) => (
    add(M, {
      pelvis: {
        y: 2,
      },
      chest: {
        y: 6,
      },
      head: {
        y: 5,
        roll: -0.05,
      },
    }),
    Object.assign(M.legFL, {
      x: 5.4,
      y: 21,
      z: 20.5,
      curl: 0.4,
    }),
    Object.assign(M.legFR, {
      x: -5.4,
      y: 21,
      z: 20.5,
      curl: 0.4,
    }),
    M
  );
  const oA = (M, _, hA) => {
    const d = cA(hA(M), M, 0.08, 0.26, 5);
    M > 0.6 && cA(d, M, 0.76, 0.96, 6);
    d.tail.wave = 0.75 * win(M, 0.36, 0.72, 0.08) * (0.85 + 0.15 * tools.cos(8 * M));
    return d;
  };
  const GA = (M, _, hA) => {
    const d = cA(ZA(hA(M)), M, 0.06, 0.34, 9);
    M > 0.5 && cA(d, M, 0.62, 0.94, 10);
    const DA = win(M, 0.62, 0.94, 0.08) * tools.sin(5 * M);
    const n = win(M, 0.08, 0.36, 0.08);
    d.legFL.y += 1.5 * DA;
    d.legFR.y -= 1.5 * DA;
    d.head.y += 1.5 * n;
    d.head.pitch -= 7 * DEG * n;
    return d;
  };
  const kA = (M, _, hA) => {
    const d = ZA(hA(M));
    const DA = tools.sin(4 * M);
    d.legFL.y += 0.8 * DA;
    d.legFR.y += 0.8 * DA;
    d.head.y += 0.5 * DA;
    return cA(d, M, 0, 1, 16);
  };
  const PA = (M) => (
    Object.assign(M.pelvis, {
      x: 2,
      y: 22,
      z: -7,
    }),
    Object.assign(M.chest, {
      x: 0,
      y: 19,
      z: 3,
    }),
    Object.assign(M.head, {
      x: 3,
      y: 8,
      z: 7,
      yaw: 38 * DEG,
      pitch: 20 * DEG,
      roll: 8 * DEG,
    }),
    Object.assign(M.legFL, {
      x: 12,
      z: 6,
      curl: 0,
    }),
    Object.assign(M.legFR, {
      x: -5,
      z: 9,
      curl: 0,
    }),
    (M.tail.ground = 0),
    Object.assign(M.legBL, {
      x: 11,
      z: 2,
    }),
    Object.assign(M.legBR, {
      x: -9,
      z: -6,
    }),
    M
  );
  const Uq = (M, _, hA) => {
    const d = hA(M);
    const DA = 0.5 - 0.5 * tools.cos(M);
    PA(d);
    d.pelvis.y += 3 * DA;
    d.chest.y += 3 * DA;
    d.head.y += 1.2 * DA;
    return d;
  };
  const pq = _A(PA(SA("sleep")), SA("sleep"));
  const Pq = _A(ZA(SA("sit")), SA("sit"));
  const wq = (M, _, hA) =>
    lq(lq(hA(M), Pq, ss(0.05, 0.24, M) * (1 - ss(0.36, 0.56, M))), pq, ss(0.56, 0.9, M));
  const Bq = (M, _, hA) => lq(hA(M), pq, 1 - ss(0.06, 0.32, M));
  const $q = (M, _, hA) => {
    const d = hA(M);
    d.pelvis.x += 1.2 * tools.cos(M - 0.31);
    d.pelvis.y += 1.6 * tools.cos(4 * M);
    d.chest.y += 1.6 * tools.cos(4 * M - 0.3);
    d.head.y -= 1.5;
    return d;
  };
  const xq = (M, _, hA) => {
    const d = hA(M);
    const DA = 0.35;
    for (const Y of ["pelvis", "chest", "head"])
      for (const s of ["y", "z"])
        d[Y][s] = mix(
          {
            pelvis: {
              y: 27,
              z: -16.5,
            },
            chest: {
              y: 26,
              z: 15,
            },
            head: {
              y: 46,
              z: 29,
            },
          }[Y][s],
          d[Y][s],
          DA,
        );
    const n = 1.6 * tools.cos(4 * M);
    d.pelvis.y += n;
    d.chest.y += n;
    d.head.y += 0.6 * n;
    d.earL.pitch += 0.2;
    d.earR.pitch += 0.2;
    return d;
  };
  const RA = (M) => Math.atan2(sin(M), cos(M));
  const rV = (() => {
    const M = SA("idle");
    const _ = ZA(
      over(SA("sit"), {
        head: {
          x: 0,
          z: 13,
          yaw: 0,
          roll: 0,
          pitch: 6 * DEG,
        },
        legBL: {
          x: 13,
          z: 8,
        },
        legBR: {
          x: -13,
          z: 8,
        },
        tail: M.tail,
      }),
    );
    const hA = over(M, {
      pelvis: {
        y: 20,
      },
      chest: {
        y: 24,
      },
      head: {
        y: 44,
      },
    });
    return seq([
      [0, M],
      [0.06, hA],
      [0.2, _],
      [0.84, _],
      [1, M],
    ]);
  })();
  const lV = (M, _, hA) => {
    const d = rV(M);
    const DA = hA(M);
    const n = -0.9 * RA(_ ?? -PI / 4);
    const Y = win(M, 0.2, 0.86, 0.08);
    const s = (6 * (M - 0.2)) / 0.66;
    d.root.yaw = n * ss(0.06, 0.2, M) * (1 - ss(0.86, 0.98, M));
    const t = (bump(M, 0.13, 0.07) + bump(M, 0.92, 0.06)) * min(1, 0.35 + abs(n));
    d.root.y = 9 * t;
    d.shadow.scale = 1 - 0.1 * t;
    for (const l of [1, -1]) {
      const q = l > 0 ? d.legFL : d.legFR;
      const V = tools.sin(s + (l > 0 ? 0 : 0.08));
      q.x += l * (7.5 - 1.5 * V) * Y;
      q.y += (10 + 6 * V) * Y;
      q.z += (8 + 2 * V) * Y;
      q.curl = mix(q.curl, 0.3, Y);
    }
    d.head.pitch += (7 + 6 * tools.sin(s - 0.1)) * DEG * Y;
    d.head.roll = 5 * DEG * Y * tools.sin(s / 2);
    d.head.y -= 1.5 * Y * tools.sin(s);
    d.eyes.happy = DA.eyes.happy;
    Object.assign(d.fx, DA.fx);
    return d;
  };
  const RV = over(SA("roll"), {
    root: {
      pivotY: 20.5,
      pitch: 0,
      y: 0,
    },
    pelvis: {
      y: 26,
      z: -2,
    },
    chest: {
      y: 26,
      z: 2,
    },
    head: {
      y: 20,
      z: 3,
      pitch: 20 * DEG,
    },
    earL: {
      pitch: 1.5,
      splay: 0,
    },
    earR: {
      pitch: 1.5,
      splay: 0,
    },
    shadow: {
      scale: 1,
    },
    legFL: {
      x: 7.5,
      y: 10,
      z: 11,
    },
    legFR: {
      x: -7.5,
      y: 10,
      z: 11,
    },
    legBL: {
      x: 10,
      y: 8,
      z: -3,
    },
    legBR: {
      x: -10,
      y: 8,
      z: -3,
    },
  });
  const eV = (M) => {
    const _ = clone(RV);
    _.root.pitch = TAU * M;
    return _;
  };
  const MV = (M, _, hA) => {
    const d = hA(M);
    const DA = ss(0.5, 0.57, M) * (1 - ss(0.86, 0.91, M));
    d.root.pivotY = 20.5 * ss(0, 0.05, M) * (1 - ss(0.95, 1, M));
    d.root.y *= 1 - DA;
    d.tail.ground = 1 - DA;
    for (const n of ["legFL", "legFR", "legBL", "legBR"]) {
      const Y = d[n];
      Y.y = Y.y < 0 ? 0.45 * Y.y : Y.y;
      Y.x *= 1 - 0.35 * DA;
      Y.z *= 1 - 0.2 * DA;
    }
    return d;
  };

  // 挂接该物种的专属动作，未覆盖的动作沿用通用采样函数。
  Clips.own.hamster = {
    idle: oA,
    walk: $q,
    run: xq,
    sit: GA,
    loading: kA,
    lieDown: wq,
    sleep: Uq,
    wake: Bq,
    purr360: lV,
    roll: eV,
    spinFall: MV,
  };
  typeof module !== "undefined" && (module.exports = host.CatRig);
})(typeof globalThis !== "undefined" ? globalThis : window);
