// CatCursor contributors (MIT) · 详见项目根目录 LICENSE
// 兔子扩展。注册长耳、面部绘制和动作，复用通用动作库。
"use strict";
(function (host) {

  const canRequire = typeof require !== "undefined";
  const Rig = host.CatRig || (canRequire ? require("./rig.js") : null);
  const Clips = host.CatClips || (canRequire ? require("./clips.js") : null);
  const { sin, cos, sqrt, max, min, abs, PI, hypot } = Math;
  const TAU = PI * 2;
  const tools = Clips.tools;
  const { clamp, mix, ss, bump, win, clone, over, add, seq, frac, DEG } = tools;
  const iq = {
    head: 0.84,
    skull: [22.5, 20.5, 21.5],
    cheek: [9, 8.5, 9.5],
    cx: 12,
    cy: -8,
    cz: 8,
    earLen: 35,
    earW: 6.6,
    earT: 4,
    earX: 8.5,
    earY: 12,
    earZ: -3,
    splay: 0.2,
    fold: [0, 0],
  };
  function cq(n, Y, s) {
    const t = {
      x: 0,
      y: n.SE,
      z: n.CE,
    };
    const l = n.nrm(n.V(...s.map((C) => n.dot(C, t) / n.dot(C, C))));
    const q = n.nrm(n.cross(abs(l.y) < 0.9 ? n.V(0, 1, 0) : n.V(1, 0, 0), l));
    const V = n.cross(l, q);
    const r = n.project(Y);
    const g = s.map(n.project);
    return {
      q: l,
      e1: q,
      e2: V,
      at: (C, w, L) => [
        r.x + g[0].x * C + g[1].x * w + g[2].x * L,
        r.y + g[0].y * C + g[1].y * w + g[2].y * L,
      ],
      depth: r.depth,
      rim(C) {
        const w = cos(C);
        const L = sin(C);
        return this.at(q.x * w + V.x * L, q.y * w + V.y * L, q.z * w + V.z * L);
      },
    };
  }
  const HA = (n, Y) => {
    Y.forEach((s, t) => (t ? n.lineTo(s[0], s[1]) : n.moveTo(s[0], s[1])));
    n.closePath();
  };
  const LA = (n, Y, s, t, l) => {
    const q = hypot(t.x - Y.x, t.y - Y.y);
    const V = Math.atan2(t.y - Y.y, t.x - Y.x);
    const r = Math.acos(max(-1, min(1, (s - l) / max(q, 0.001))));
    if (q <= abs(s - l)) {
      const [g, C] = s > l ? [Y, s] : [t, l];
      n.moveTo(g.x + C, g.y);
      n.arc(g.x, g.y, C, 0, TAU);
      return;
    }
    n.arc(Y.x, Y.y, s, V + r, V - r + TAU);
    n.arc(t.x, t.y, l, V - r, V + r);
    n.closePath();
  };
  const tA = (n, Y, s = 28) =>
    HA(
      n,
      Array.from(
        {
          length: s,
        },
        (t, l) => Y.rim((l / s) * TAU),
      ),
    );
  function Qq(n, Y, s, t, l, q, V = 24) {
    t = Y.nrm(t);
    const r = s.q;
    const g = Y.dot(t, r);
    const C = sqrt(1 - l * l);
    const w = Y.sub(r, Y.V(t.x * g, t.y * g, t.z * g));
    const L = Y.len(w);
    const P = Y.nrm(w, abs(t.y) < 0.9 ? Y.nrm(Y.V(t.z, 0, -t.x)) : Y.V(1, 0, 0));
    const EA = Y.cross(t, P);
    const Z = L < 1e-5 ? (g > 0 ? -2 : 2) : (-l * g) / (C * L);
    if (Z >= 1 && g < l) return;
    const IA = [];
    const zA = Z >= 1 ? 0 : Z <= -1 ? PI : Math.acos(Z);
    const rq = (nA) => {
      const vA = C * cos(nA);
      const WA = C * sin(nA);
      return Y.V(
        t.x * l + P.x * vA + EA.x * WA,
        t.y * l + P.y * vA + EA.y * WA,
        t.z * l + P.z * vA + EA.z * WA,
      );
    };
    n.fillStyle = q;
    n.beginPath();
    if (!zA) tA(n, s, 40);
    else {
      const nA = max(6, Math.ceil((V * zA) / PI));
      for (let vA = 0; vA <= nA; vA++) {
        const WA = rq(zA * ((2 * vA) / nA - 1));
        IA.push(s.at(WA.x, WA.y, WA.z));
      }
      if (zA < PI) {
        const vA = rq(zA);
        const WA = Math.atan2(Y.dot(vA, s.e2), Y.dot(vA, s.e1));
        const jq = Math.atan2(Y.dot(t, s.e2), Y.dot(t, s.e1)) - WA;
        const YA = Math.atan2(sin(jq), cos(jq));
        const vq = Math.ceil(abs(YA) * 6);
        for (let hq = 1; hq < 2 * vq; hq++) IA.push(s.rim(WA + (YA * hq) / vq));
      }
      HA(n, IA);
    }
    n.fill();
  }
  const wA = (() => {
    const n = (C) => {
      const w = hypot(...C);
      return C.map((L) => L / w);
    };
    const Y = (C, w) => C[0] * w[0] + C[1] * w[1] + C[2] * w[2];
    const t = [];
    const l = [
      [n([0.3, -0.52, 0.85]), 0.86],
      [n([-0.3, -0.52, 0.85]), 0.86],
    ];
    const q = n([0, -0.55, 0.9]);
    const V = [1, 0, 0];
    const r = [0, q[2], -q[1]];
    const g = (C, w) =>
      [0, 1, 2].map((L) => q[L] * cos(w) + (V[L] * cos(C) + r[L] * sin(C)) * sin(w));
    for (let C = 0; C < 64; C++) {
      let w = 1.6;
      for (; w > 0.1 && !l.some(([L, P]) => Y(g((C / 64) * TAU, w), L) > P);) w -= 0.005;
      t.push(w);
    }
    for (let C = 0; C < 6; C++) {
      const w = t.slice();
      for (let L = 0; L < 64; L++) t[L] = (w[(L + 64 - 1) % 64] + 2 * w[L] + w[(L + 1) % 64]) / 4;
    }
    return t.map((C, w) => {
      const L = g((w / 64) * TAU, C);
      return {
        x: L[0],
        y: L[1],
        z: L[2],
      };
    });
  })();
  function Wq(n, Y, s, t) {
    const l = wA;
    const q = l.length;
    const V = l.map((EA) => Y.dot(EA, s.q));
    let r = 0;
    for (; r < q && V[r] > 0;) r++;
    if (r < q) {
      let EA = 0;
      for (; EA < q && V[(r + EA) % q] <= 0;) EA++;
      if (EA === q) return;
    }
    const g = [];
    const C = (EA, Z) => {
      const IA = V[EA] / (V[EA] - V[Z]);
      const zA = Y.lerpV(l[EA], l[Z], IA);
      return Math.atan2(Y.dot(zA, s.e2), Y.dot(zA, s.e1));
    };
    let w = null;
    let L = null;
    const P = (EA, Z) => {
      let IA = (Z - EA) % TAU;
      IA < 0 && (IA += TAU);
      IA > PI * 1.5 && (IA -= TAU);
      const zA = Math.ceil(abs(IA) * 6);
      for (let rq = 1; rq < zA; rq++) g.push(s.rim(EA + (IA * rq) / zA));
    };
    for (let EA = 0; EA < q; EA++) {
      const Z = (r + EA) % q;
      const IA = (Z + 1) % q;
      V[Z] > 0 && g.push(s.at(l[Z].x, l[Z].y, l[Z].z));
      if (V[Z] > 0 != V[IA] > 0) {
        const zA = C(Z, IA);
        V[IA] > 0 ? (w != null ? P(w, zA) : (L = zA)) : (w = zA);
        g.push(s.rim(zA));
      }
    }
    w != null && L != null && P(w, L);
    n.fillStyle = t;
    n.beginPath();
    HA(n, g);
    n.fill();
  }
  const tV = (n, Y) => ({
    x: n.x * Y,
    y: n.y * Y,
    z: n.z * Y,
  });
  const fq = {
    x: iq.cx,
    y: iq.cy,
    z: iq.cz,
    r: iq.cheek,
  };
  const Oq = () => [
    [
      Object.assign({}, fq),
      Object.assign({}, fq, {
        x: -fq.x,
      }),
    ],
  ];
  const wV = (n) =>
    0.62 +
    0.38 * Math.sin((Math.min(1, n / 0.62) * PI) / 2) -
    0.5 * Math.pow(clamp((n - 0.62) / 0.38), 2);
  function _q(n, Y, s, t) {
    const l = [];
    const q = {
      x: n * iq.earX,
      y: iq.earY,
      z: iq.earZ,
    };
    const V = iq.earLen / t;
    const r = iq.fold[n > 0 ? 0 : 1];
    for (let g = 0; g <= t; g++) {
      const C = g / t;
      const w = -(clamp(Y.pitch, -0.6, 2.4) * mix(0.8, 1.06, C) + (0.12 + s) * C * C);
      const L = -(iq.splay + clamp(Y.splay, -0.7, 2.2) - 0.16 * C + r * ss(0.3, 0.62, C)) * n;
      const P = wV(C);
      l.push({
        x: q.x,
        y: q.y,
        z: q.z,
        a: w,
        b: L,
        hw: iq.earW * P,
        hh: 2.6 + 0.6 * P,
        th: iq.earT * P,
      });
      q.x += -Math.sin(L) * cos(w) * V;
      q.y += cos(L) * cos(w) * V;
      q.z += sin(w) * V;
    }
    return l;
  }
  let iV = 0;
  const Tq = (n, Y, s) => _q(n, Y, iV, s ? 12 : 7).reverse();
  const gV = {
    T: [
      8,
      [
        [-0.2, 0.3],
        [8.3, -0.1],
      ],
      [
        [4.2, 0.2],
        [3.9, 10.3],
      ],
    ],
    H: [
      8.2,
      [
        [0.3, -0.3],
        [0.1, 10.2],
      ],
      [
        [8, -0.2],
        [8.1, 10],
      ],
      [
        [0.2, 5.2],
        [8, 4.8],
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
    P: [
      7,
      [
        [0.4, 10.3],
        [0.2, 0],
      ],
      [
        [0.1, 0.2],
        [4.4, -0.1],
        [6.6, 1.2],
        [6.8, 3.4],
        [5.2, 5.2],
        [0.4, 5.8],
      ],
    ],
  };
  function uV(n, Y) {
    for (const Z in gV) Y.LETTERS[Z] || (Y.LETTERS[Z] = gV[Z]);
    n = clone(n);
    const s = n.pelvis;
    const t = n.chest;
    const l = n.head;
    const q = l.x - t.x;
    const V = l.y - t.y;
    const r = l.z - t.z;
    const g = t.y - s.y;
    s.y = 3.5 + 0.74 * s.y;
    t.y = s.y - 2 + 0.86 * g;
    s.z *= 0.72;
    t.z *= 0.74;
    l.x = t.x + 0.85 * q;
    l.y = t.y + 0.76 * V;
    l.z = t.z + 0.66 * r + 2.5;
    const C = n.legFL;
    const w = n.legFR;
    const L = ss(8, 34, min(C.y, w.y)) * ss(28, 38, min(C.z, w.z));
    t.y += 7 * L;
    t.z += 5 * L;
    l.y += 7 * L;
    l.z += 4 * L;
    const P = n.eyes.open;
    n.eyes.open = P < 0.42 ? 0.1 * P : mix(0.042, max(P, 0.6), ss(0.42, 0.5, P));
    n.rab = {
      tip: clamp(n.tail.wave, -1.6, 2.2),
      nose: sin(n.tail.phase),
    };
    const EA =
      clamp(Math.atan2(t.y - s.y, max(4, hypot(t.x - s.x, t.z - s.z))), -0.6, 0.5) *
      (1 - ss(8, 18, g));
    Object.assign(n.tail, {
      lift: mix(180, mix(-42 - 22 * EA, 12, ss(8, 18, g)), clamp(n.tail.ground)) * DEG,
      curlUp: 0,
      side: 0,
      curlSide: 0,
      wave: 0,
      phase: 0,
      ground: 0,
    });
    return n;
  }
  const cA = (n, Y, s) =>
    ["legBL", "legBR"].map((t) => {
      const l = n[t];
      return [
        {
          p: s.add(l.foot, l.dir, -1),
          r: 4.4,
        },
        {
          p: s.add(l.foot, l.dir, 7),
          r: 3.9,
        },
      ];
    });
  function lq(n, Y, s, t, l) {
    const q = s.headAxes;
    const V = [q.x, q.y, q.z].map(Y.project);
    const r = Y.project(Y.hp(s, 0, t.y * l, t.z * l));
    const g = V[0].x * t.x * l;
    const C = V[0].y * t.x * l;
    const w = [];
    for (let L = 0; L < 40; L++) {
      const P = (L / 40) * TAU;
      const EA = cos(P);
      const Z = sin(P);
      const IA = V.map((WA, jq) => (WA.x * EA + WA.y * Z) * t.r[jq] * l);
      const zA = hypot(...IA) || 1;
      const rq = g * EA + C * Z > 0 ? 1 : -1;
      let nA = r.x + rq * g;
      let vA = r.y + rq * C;
      V.forEach((WA, jq) => {
        nA += (WA.x * t.r[jq] * l * IA[jq]) / zA;
        vA += (WA.y * t.r[jq] * l * IA[jq]) / zA;
      });
      w.push([nA, vA]);
    }
    w.reduce((L, P, EA) => {
      const Z = w[(EA + 1) % w.length];
      return L + P[0] * Z[1] - Z[0] * P[1];
    }, 0) < 0 && w.reverse();
    HA(n, w);
  }
  function _A(n, Y, s, t, { hi: l, coat: q }) {
    const { V, project: r, smooth: g } = t;
    const C = Y.headAxes;
    const w = t.DIM.skull;
    const L = r(Y.head).depth;
    const P = t.up(Y);
    const EA = t.nrm(t.sub(Y.chest, Y.pelvis), V(0, 1, 0));
    const Z = t.back(Y);
    const IA = t.cross(Z, EA);
    const zA = t.len(t.sub(Y.chest, Y.pelvis)) / 2;
    const rq = 17.5;
    const nA = cq(t, t.lerpV(Y.pelvis, Y.chest, 0.55), [tV(IA, rq), tV(Z, rq), tV(EA, zA + rq)]);
    const vA = 1 - g(s.rab.tip, 0.75, 1.15);
    const WA = vA * max(g(P, 0.5, 0.9), g(t.dot(nA.q, V(0, -1, 0.35)), 0.3, 0.6));
    WA > 0 && Qq(n, t, nA, V(0, -1, 0.35), mix(1, 0.5, WA), q.light);
    const jq = ["legFL", "legFR", "legBL", "legBR"].map((hq) => {
      const oq = Y[hq];
      const XA = r(oq._front ? t.lerpV(oq.hip, Y.chest, 0.22) : oq.knee);
      const Sq = r(oq.paw);
      const FA = r(oq.foot);
      const pA = oq._front ? max(g(oq.paw.y - s.root.y, 12, 24), 1 - g(P, 0.35, 0.55)) : 1;
      const mq = vA * pA * g(FA.depth - nA.depth, -16, -8);
      return {
        over: mq,
        top: min(mq, g(FA.depth - L, 6, 12)),
        draw(qV) {
          qV <= 0 ||
            ((n.fillStyle = q.fur),
            n.beginPath(),
            oq._front ? LA(n, XA, 5.2 * qV, Sq, 4.8 * qV) : LA(n, XA, 9.5 * qV, Sq, 5 * qV),
            n.fill(),
            n.beginPath(),
            LA(n, Sq, 4.8 * qV, FA, 5 * qV),
            n.fill());
        },
      };
    });
    for (const hq of jq) hq.draw(hq.over);
    const YA = g(L - nA.depth, -8, 0);
    if (YA > 0) {
      const hq = cq(t, Y.head, [tV(C.x, w[0] * 1.08), tV(C.y, w[1] * 1.06), tV(C.z, w[2] * 1.05)]);
      n.save();
      n.beginPath();
      t.lump(n, Y, 0, 0, 0, w[0] * YA, w[1] * YA, w[2] * YA);
      lq(n, t, Y, fq, YA);
      n.fillStyle = q.fur;
      n.fill();
      n.clip();
      Wq(n, t, hq, q.light);
      n.restore();
    }
    const vq = [1, -1]
      .map((hq) => {
        const oq = hq > 0 ? s.earL : s.earR;
        const XA = _q(hq, oq, s.rab.tip, 12);
        const Sq = [];
        const FA = [];
        let pA = 0;
        XA.forEach((mq, qV) => {
          const uq = cos(mq.a);
          const yV = sin(mq.a);
          const j = cos(mq.b);
          const xA = sin(mq.b);
          const eA = t.hp(Y, mq.x, mq.y, mq.z);
          const yA = (Nq, Zq, Aq) =>
            V(
              C.x.x * Nq + C.y.x * Zq + C.z.x * Aq,
              C.x.y * Nq + C.y.y * Zq + C.z.y * Aq,
              C.x.z * Nq + C.y.z * Zq + C.z.z * Aq,
            );
          const tq = yA(j, xA, 0);
          const mA = yA(xA * yV, -j * yV, uq);
          const bA = 0.5 * hq;
          const Xq = t.nrm(t.add(tV(mA, cos(bA)), tq, sin(bA)));
          const zq = Xq.y * t.SE + Xq.z * t.CE;
          FA.push([r(eA), mq.hw * iq.head]);
          if (qV > 1 && qV < 12) {
            const Nq = Math.sin(PI * clamp((qV - 1) / 11.4)) ** 0.7 * 0.56 * g(zq, 0.02, 0.4);
            pA = max(pA, Nq);
            const Zq = t.add(t.add(eA, mA, mq.th * cos(bA)), tq, mq.hw * sin(bA) * 0.7);
            const Aq = tV(tq, cos(bA));
            const dq = tV(mA, -sin(bA));
            const Lq = t.add(Aq, dq);
            Sq.push([r(t.add(Zq, Lq, mq.hw * Nq)), r(t.add(Zq, Lq, -mq.hw * Nq))]);
          }
        });
        return {
          depth: FA[8][0].depth,
          P: Sq,
          F: FA,
          face: pA,
        };
      })
      .sort((hq, oq) => hq.depth - oq.depth);
    vq.forEach((hq, oq) => {
      if (oq && vq[0].face >= 0.05) {
        const FA = (pA) => hq.F[pA][1] * g(hq.F[pA][0].depth - L, -12, -4);
        n.fillStyle = q.fur;
        for (let pA = 3; pA < 12; pA++)
          FA(pA) > 0 &&
            FA(pA + 1) > 0 &&
            (n.beginPath(), LA(n, hq.F[pA][0], FA(pA), hq.F[pA + 1][0], FA(pA + 1)), n.fill());
      }
      if (hq.face < 0.05) return;
      const XA = hq.P.map((FA) => FA[0]).concat(hq.P.map((FA) => FA[1]).reverse());
      const Sq = XA.length;
      n.fillStyle = q.pink;
      n.beginPath();
      n.moveTo((XA[Sq - 1].x + XA[0].x) / 2, (XA[Sq - 1].y + XA[0].y) / 2);
      XA.forEach((FA, pA) => {
        const mq = XA[(pA + 1) % Sq];
        n.quadraticCurveTo(FA.x, FA.y, (FA.x + mq.x) / 2, (FA.y + mq.y) / 2);
      });
      n.closePath();
      n.fill();
    });
    for (const hq of jq) hq.draw(hq.top);
    {
      const hq = Y.tail[Y.tail.length - 1];
      const oq = r(hq);
      const XA =
        g(oq.depth + 11 - t.depthAt(oq.x, oq.y, 1 << t.TAIL), 0, 5) *
        g(oq.depth - r(Y.pelvis).depth, -17.5, -14);
      XA > 0 &&
        ((n.fillStyle = q.light), n.beginPath(), n.arc(oq.x, oq.y, 5 * XA, 0, TAU), n.fill());
    }
  }
  function SA(n, Y, s, t, { coat: l }) {
    const q = s.rab.nose;
    const V = t.decal(Y, 0, -0.17, 0.4);
    const r = t.smooth(V(0, 0).f, 0.05, 0.22);
    if (r <= 0) return;
    n.globalAlpha *= r;
    const g = Array.from(
      {
        length: 16,
      },
      (C, w) => {
        const L = (w / 16) * TAU;
        const P = sin(L);
        return V(
          cos(L) * (2.8 + 0.3 * q) * (P < 0 ? 1 + 0.6 * P : 1),
          0.6 * q + P * (P > 0 ? 1.4 : 2.3),
        );
      },
    ).filter((C) => C.ok);
    g.length > 2 &&
      ((n.fillStyle = l.nose),
      n.beginPath(),
      HA(
        n,
        g.map((C) => [C.u, C.v]),
      ),
      n.fill());
  }

  // 向共享骨架注册该物种，只有选中相应毛色才会使用。
  Rig.addAnimal("rabbit", {
    kind: "rabbit",
    bubble: 18,
    coats: {
      rabbit: {
        label: "Grey rabbit",
        fur: "#98A2AF",
        rim: "#78828F",
        eye: "#FFFFFF",
        lid: "#2E343C",
        pupil: "#14171B",
        spin: [
          [255, 255, 255],
          [92, 101, 112],
        ],
        mouth: "#7A1E2A",
        light: "#EDEFF2",
        pink: "#F0A9AC",
        nose: "#E07C86",
      },
    },
    dim: {
      skull: iq.skull,
      thigh: 11,
      shin: 10,
      upper: 10.5,
      fore: 10.5,
      tailN: 12,
      tailLen: 13,
      tailR0: 5.6,
      tailR1: 6,
      eyeAz: 0.52,
      eyeEl: 0.12,
      eyeR: 5.5,
      eyeW: 1.5,
      spinEl: 0.86,
      spinR: 6.4,
      spokeL: 4.7,
      spokeW: 3,
    },
    head: iq.head,
    headPull: 1,
    scale: 1,
    badge: [24, 54, 0.6],
    body: {
      pelvis: [18.5, 19.5],
      mid: [19.5, 18],
      chest: [13.8, 14.5],
      neck: [11.5, 13],
      front: [6.6, 5.4],
      back: [
        [10.5, 13],
        [8.5, 10.5],
      ],
      paw: 4.6,
      foot: [4.3, 6.8, 4.9],
    },
    earMelt: 3,
    earLoose: true,
    word: "THUMP",
    mouth: false,
    skull: (n) => ((iV = n.rab ? n.rab.tip : 0), Oq()),
    ears: Tq,
    lumps: cA,
    pose: uV,
    paint: _A,
    face: SA,
  });
  const ZA = tools.sin;
  const oA = tools.cos;
  const GA = (n, Y, s) => {
    if (s) for (const t in Y) for (const l in Y[t]) n[t][l] += Y[t][l] * s;
    return n;
  };
  const kA = (n, Y) => {
    const s = {};
    for (const t in n) {
      s[t] = {};
      for (const l in n[t]) s[t][l] = n[t][l] - Y[t][l];
    }
    return s;
  };
  const PA = (n) => {
    const Y = Clips.animal;
    Clips.animal = "cat";
    const s = Clips.clips[n].pose(0);
    Clips.animal = Y;
    return s;
  };
  const rabbitMoves = {};
  const pq = (n, Y, s = 0) => (
    (n.earL.pitch += Y),
    (n.earR.pitch += Y),
    (n.earL.splay += s),
    (n.earR.splay += s),
    n
  );
  const Pq = (n, Y, s) => ((n.tail.wave = 0), (n.tail.phase = TAU * s * Y), n);
  rabbitMoves.idle = (n, Y, s) => {
    const t = Pq(s(n), n, 14);
    const l = win(n, 0.66, 0.92, 0.06);
    t.earR.splay += 0.3 * l;
    t.earR.pitch += 0.2 * l;
    pq(t, 0.04 * (1 - oA(n)));
    return t;
  };
  const wq = Clips.strideLength.walk;
  const Bq = {
    legBL: [0, 0.44],
    legBR: [0.02, 0.44],
    legFL: [0.52, 0.4],
    legFR: [0.6, 0.4],
  };
  function $q(n, Y, s) {
    n = frac(n);
    const t = (wq * Y) / 2;
    if (n < Y)
      return {
        z: t - wq * n,
        y: 0,
        curl: 0,
      };
    const l = 1 - Y;
    const q = (n - Y) / l;
    const V = -wq * l;
    const r = q * q;
    const g = r * q;
    return {
      z: (2 * g - 3 * r + 1) * -t + (g - 2 * r + q) * V + (3 * r - 2 * g) * t + (g - r) * V,
      y: s * Math.pow(sin(PI * Math.pow(q, 0.85)), 1.25),
      curl: Math.pow(sin(PI * Math.pow(q, 0.7)), 2),
    };
  }
  rabbitMoves.walk = (n, Y, s) => {
    const t = Pq(s(n), n, 2);
    const l = PA("idle");
    for (const V in Bq) {
      const r = $q(n - Bq[V][0], Bq[V][1], V[3] === "F" ? 9 : 10);
      const g = t[V];
      g.x = (V[4] === "L" ? 1 : -1) * 8.6;
      g.z = (V[3] === "F" ? 17 : -17) + r.z;
      g.y = r.y;
      g.curl = 0.6 * r.curl;
    }
    const q = oA(n - 0.46);
    Object.assign(t.pelvis, {
      x: 0,
      y: 27.5 + 5.5 * oA(n - 0.72),
      z: -15.5 - 3 * q,
      roll: 0,
    });
    Object.assign(t.chest, {
      x: 0,
      y: 28.5 + 5 * oA(n - 0.28),
      z: 13.5 + 3 * q,
      roll: 0,
    });
    Object.assign(t.head, {
      x: 0,
      y: 53 + 5.5 * oA(n - 0.33),
      z: 24 + 3 * q,
      yaw: 0,
      roll: 0,
      pitch: 3 * DEG - 7 * DEG * oA(n - 0.24),
    });
    pq(t, 0.3 + 0.26 * oA(n - 0.4) - t.earL.pitch);
    t.earL.splay = t.earR.splay = -0.16;
    t.tail.wave = 0.15 + 0.4 * oA(n - 0.52);
    t.shadow.scale = 1 - 0.05 * (0.5 + 0.5 * q);
    return t;
  };
  rabbitMoves.run = (n, Y, s) => {
    const t = Pq(s(n), n, 2);
    const l = oA(n - 0.36);
    const q = 0.5 + 0.5 * oA(2 * n - 0.74);
    t.pelvis.y = 25 + 5 * q + 6 * oA(n - 0.74);
    t.chest.y = 26 + 5 * q + 6 * oA(n - 0.22);
    t.pelvis.z = -16 - 5 * l;
    t.chest.z = 14 + 6 * l;
    t.head.y = 47 + 5 * q + 6 * oA(n - 0.27);
    t.head.z = 27 + 5 * l;
    t.head.pitch = 5 * DEG - 9 * DEG * oA(n - 0.2);
    t.earL.pitch = t.earR.pitch = 0.95 + 0.25 * oA(n - 0.36);
    t.earL.splay = t.earR.splay = 0.02;
    t.tail.wave = 0.25 + 0.35 * oA(n - 0.5);
    return t;
  };
  const xq = (n) =>
    add(n, {
      pelvis: {
        y: 1,
      },
      chest: {
        y: 1,
      },
      head: {
        y: 1,
        roll: -0.06,
      },
    });
  rabbitMoves.sit = (n, Y, s) => {
    const t = Pq(xq(s(n)), n, 14);
    const l = win(n, 0.14, 0.36, 0.05);
    const q = win(n, 0.58, 0.86, 0.05);
    t.earL.splay += 0.45 * l;
    t.earL.pitch += 0.25 * l;
    t.earR.splay += 0.45 * q;
    t.earR.pitch += 0.3 * q;
    t.head.yaw += 5 * DEG * (l - q);
    return t;
  };
  rabbitMoves.loading = (n, Y, s) => {
    const t = Pq(xq(s(n)), n, 12);
    for (const l of [1, -1]) {
      const q = l > 0 ? t.earL : t.earR;
      const V = 2 * n + (l > 0 ? 0 : 0.5);
      q.pitch += 0.38 - 0.38 * oA(V);
      q.splay += 0.1 - 0.1 * oA(V - 0.08);
    }
    t.tail.wave = 0;
    return t;
  };
  const RA = (n) => (
    Object.assign(n.pelvis, {
      x: 1,
      y: 20,
      z: -11,
    }),
    Object.assign(n.chest, {
      x: 0,
      y: 14.5,
      z: 7,
    }),
    Object.assign(n.head, {
      x: 1,
      y: 26,
      z: 17,
      yaw: 14 * DEG,
      pitch: 7 * DEG,
      roll: 4 * DEG,
    }),
    Object.assign(n.legFL, {
      x: 7,
      z: 14,
      curl: 0.4,
    }),
    Object.assign(n.legFR, {
      x: -6,
      z: 15,
      curl: 0.4,
    }),
    Object.assign(n.legBL, {
      x: 11,
      z: -1,
      curl: 0,
    }),
    Object.assign(n.legBR, {
      x: -11,
      z: -1,
      curl: 0,
    }),
    Object.assign(n.earL, {
      pitch: 1.42,
      splay: -0.1,
    }),
    Object.assign(n.earR, {
      pitch: 1.42,
      splay: -0.1,
    }),
    (n.tail.wave = 0.45),
    (n.tail.phase = 0),
    n
  );
  rabbitMoves.sleep = (n, Y, s) => {
    const t = s(n);
    const l = 0.5 - 0.5 * oA(n);
    const q = bump(n, 0.72, 0.03) + 0.6 * bump(n, 0.79, 0.03);
    RA(t);
    t.pelvis.y += 2 * l;
    t.chest.y += 2 * l;
    t.head.y += 1.6 * (0.5 - 0.5 * oA(n - 0.08));
    t.earL.pitch -= 0.25 * q;
    return t;
  };
  const rV = kA(
    rabbitMoves.sleep(0, 0, () => PA("sleep")),
    PA("sleep"),
  );
  const lV = kA(xq(PA("sit")), PA("sit"));
  rabbitMoves.lieDown = (n, Y, s) => {
    const t = GA(GA(s(n), lV, ss(0.05, 0.24, n) * (1 - ss(0.36, 0.56, n))), rV, ss(0.5, 0.88, n));
    t.tail.phase = TAU * 6 * min(1, n / 0.8);
    t.tail.wave = 0.45 * ss(0.5, 0.88, n);
    return t;
  };
  rabbitMoves.wake = (n, Y, s) => {
    const t = GA(s(n), rV, 1 - ss(0.04, 0.3, n));
    t.tail.phase = TAU * 9 * n;
    t.tail.wave = 0.45 * (1 - ss(0.04, 0.3, n)) + 0.3 * win(n, 0.4, 0.68, 0.1);
    pq(t, 0.6 * win(n, 0.4, 0.68, 0.1));
    return t;
  };
  const RV = (n, Y, s) => {
    const t = s(n, Y);
    t.tail.wave = 0;
    t.tail.phase = TAU * 2 * n;
    const l = 0.35 * bump(n, 0.3, 0.14) - 0.3 * bump(n, 0.47, 0.1);
    pq(t, l);
    t.tail.wave = 0.9 * l;
    return t;
  };
  rabbitMoves.pawLeft = rabbitMoves.pawRight = rabbitMoves.pawBoth = RV;
  const eV = (() => {
    const n = PA("idle");
    const Y = over(n, {
      pelvis: {
        y: 19,
      },
      chest: {
        y: 20,
      },
      head: {
        y: 41,
        pitch: 5 * DEG,
      },
    });
    const s = over(n, {
      pelvis: {
        y: 31,
        z: -19,
      },
      chest: {
        y: 33,
        z: 17,
      },
      head: {
        y: 58,
        z: 26,
        pitch: -10 * DEG,
      },
      legFL: {
        y: 7,
        z: 24,
        curl: 0.5,
      },
      legFR: {
        y: 7,
        z: 24,
        curl: 0.5,
      },
      legBL: {
        y: 3,
        z: -27,
      },
      legBR: {
        y: 3,
        z: -27,
      },
    });
    const t = over(xq(PA("sit")), {
      head: {
        x: 0,
        yaw: 0.1,
        roll: 0,
      },
      legBL: {
        x: 11,
        z: -10,
      },
      legBR: {
        x: -11,
        z: -10,
      },
      legFL: {
        x: 8.6,
        z: 17,
      },
      legFR: {
        x: -8.6,
        z: 17,
      },
      pelvis: {
        y: 17,
        z: -11,
      },
    });
    return seq([
      [0, n],
      [0.09, Y],
      [0.2, s],
      [0.36, Y],
      [0.42, Y],
      [0.53, s],
      [0.69, Y],
      [0.77, t],
      [0.88, t],
      [1, n],
    ]);
  })();
  rabbitMoves.purr360 = (n, Y, s) => {
    const t = eV(n);
    const l = s(n);
    const q = s(n).fx;
    let V = 0;
    let r = 0;
    let g = 0;
    for (const w of [0.12, 0.45]) {
      const L = clamp((n - w) / 0.23);
      V += 4 * L * (1 - L);
      r += PI * ss(0, 1, L);
      g += (w < 0.3 ? 1 : -1) * sin(TAU * L) * (L > 0 && L < 1 ? 1 : 0) * sin(PI * L);
    }
    t.root.yaw = r;
    t.root.y = 27 * V;
    t.shadow.scale = 1 - 0.3 * V;
    t.shadow.alpha = 1 - 0.45 * V;
    t.pelvis.roll = 0.5 * g;
    t.chest.roll = -0.3 * g;
    t.root.roll = 0.26 * g;
    t.head.roll += 0.35 * g;
    t.legBL.x += 7 * g;
    t.legBR.x += 7 * g;
    const C = (w) => {
      let L = 0;
      for (const P of [0.12, 0.45])
        L +=
          0.55 * bump(w, P + 0.05, 0.07) -
          0.35 * bump(w, P + 0.18, 0.07) +
          0.45 * bump(w, P + 0.27, 0.05);
      return L;
    };
    pq(t, C(n) + 0.12 * win(n, 0.74, 0.95, 0.06), 0.25 * V);
    t.tail.wave = 1.2 * C(n - 0.02) * win(n, 0.02, 0.98, 0.04);
    t.tail.phase = TAU * 8 * n;
    t.eyes.happy = l.eyes.happy;
    Object.assign(t.fx, q);
    return t;
  };
  rabbitMoves.spinFall = (n, Y, s) => {
    const t = s(n);
    const l = ss(0.5, 0.57, n) * (1 - ss(0.86, 0.91, n));
    const q = win(n, 0.07, 0.46, 0.08);
    const V = 0.3 * ZA((n - 0.64) / 0.115) * win(n, 0.62, 0.86, 0.05);
    t.root.pivotY = 20 * ss(0, 0.05, n) * (1 - ss(0.95, 1, n));
    t.root.y *= 1 - l;
    for (const r of ["legFL", "legFR", "legBL", "legBR"]) {
      const g = t[r];
      g.y = g.y < 0 ? 0.6 * g.y : g.y;
      g.x *= 1 - 0.3 * l;
      g.z *= 1 - 0.15 * l;
    }
    pq(t, 0.35 * q + 0.5 * l + V, 1 * q + 0.25 * l);
    t.tail.wave = 0.2 * q + V;
    t.tail.phase = 0;
    t.tail.ground = 1;
    return t;
  };
  const MV = over(PA("roll"), {
    root: {
      pivotY: 21,
      pitch: 0,
      y: 0,
    },
    pelvis: {
      y: 23.5,
      z: -4,
    },
    chest: {
      y: 25.5,
      z: 3,
    },
    head: {
      y: 24,
      z: 5,
      pitch: 22 * DEG,
    },
    earL: {
      pitch: 1.95,
      splay: -0.05,
    },
    earR: {
      pitch: 1.95,
      splay: -0.05,
    },
    shadow: {
      scale: 1,
    },
    tail: {
      wave: 1.3,
      phase: 0,
      ground: 0,
    },
    legFL: {
      x: 7,
      y: 9,
      z: 10,
    },
    legFR: {
      x: -7,
      y: 9,
      z: 10,
    },
    legBL: {
      x: 9,
      y: 8,
      z: 0,
    },
    legBR: {
      x: -9,
      y: 8,
      z: 0,
    },
  });
  rabbitMoves.roll = (n) => {
    const Y = clone(MV);
    Y.root.pitch = TAU * n;
    return Y;
  };
  const M = (n) => {
    let Y = 0;
    let s = 0;
    const t = Math.round((n - 0.12) / 0.36);
    for (let l = max(0, t - 1); l <= t + 1; l++) {
      if (l % 3 === 2) continue;
      const q = n - 0.12 - 0.36 * l;
      q > -0.12 && q < 0 && (Y += q < -0.05 ? ss(-0.12, -0.05, q) : 1 - ((q + 0.05) / 0.05) ** 2);
      q >= 0 && q < 0.24 && (s += ss(0, 0.03, q) * (1 - q / 0.24) ** 2 * cos(q * 26));
    }
    return [Y, s];
  };
  function _(n, Y, s, t) {
    const l = clamp(Y);
    const q = ss(0, 0.1, Y) * (0.6 + 0.4 * s);
    const [V, r] = M(t);
    n.pelvis.y += (-2.5 * l + 7 * V - 3.5 * r) * q;
    n.pelvis.roll += 0.14 * V * q;
    n.chest.y += (2.5 * l - 1.6 * r) * q;
    n.head.y += (3.5 * l - 2.4 * r) * q;
    n.head.pitch -= 5 * DEG * l * q;
    n.legBL.y += 22 * V * q;
    n.legBL.z -= 5 * V * q;
    n.legBL.x += 3 * V * q;
    for (const g of [n.earL, n.earR])
      ((g.pitch = mix(g.pitch, 0.02 + 0.16 * r * s, l)),
        (g.splay = mix(g.splay, -0.06 + 0.05 * r, l)));
    n.tail.wave = mix(n.tail.wave, 0.35 * r * s, l);
    n.eyes.open = max(n.eyes.open, mix(n.eyes.open, 1.12, l));
    n.fx.meow = max(n.fx.meow, l);
    n.fx.loud = s;
    n.fx.boil = Math.floor(t * 7) % 3;
    return n;
  }
  const hA = Clips.scream;
  Clips.scream = (n, Y, s, t) => (Clips.animal === "rabbit" ? _(n, Y, s, t) : hA(n, Y, s, t));
  const d = PA("idle");
  rabbitMoves.meow = (n) => {
    const Y = _(clone(d), Clips.meowAt(n), 1, n * 1.1);
    Y.tail.phase = TAU * 3 * n;
    return Y;
  };
  const DA = Clips.stretchAt;
  Clips.stretchAt = (n, Y) => {
    const s = DA(n, Y);
    Clips.animal !== "rabbit" ||
      ((s.pelvis.y -= 3 - 2.4 * clamp(Y / 32)),
      pq(s, 1.05 - 0.4 * clamp(Y / 34) + 0.05 * ZA(n)),
      (s.tail.wave = 0.15),
      (s.tail.phase = TAU * 10 * n));
    return s;
  };
  rabbitMoves.stretch = (n) => Clips.stretchAt(n, 0);

  // 挂接该物种的专属动作，未覆盖的动作沿用通用采样函数。
  Clips.own.rabbit = rabbitMoves;
  typeof module !== "undefined" && (module.exports = host.CatRig);
})(typeof globalThis !== "undefined" ? globalThis : window);
