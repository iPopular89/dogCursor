// CatCursor contributors (MIT) · 详见项目根目录 LICENSE
// 通用动作库。动作按时间或步态相位生成姿态，物种可在 own 中注册专属实现。
"use strict";
(function (host) {
  const Pose = host.CatPose || (typeof require !== "undefined" ? require("./pose.js") : null);
  const { make, DEG } = Pose;
  const TAU = Math.PI * 2;

  // 输入为周期数，增加 1 正好完成一次循环。
  const cycleSin = (q) => Math.sin(q * TAU);
  const cycleCos = (q) => Math.cos(q * TAU);
  const clamp = (q, V = 0, r = 1) => (q < V ? V : q > r ? r : q);
  const mix = (q, V, r) => q + (V - q) * r;
  const smoothStep = (q, V, r) => ((r = clamp((r - q) / (V - q))), r * r * (3 - 2 * r));
  const fraction = (q) => q - Math.floor(q);
  const bump = (q, V, r) => {
    const g = Math.abs(q - V) / r;
    return g >= 1 ? 0 : (1 + Math.cos(g * Math.PI)) / 2;
  };
  const timeWindow = (q, V, r, g) => smoothStep(V, V + g, q) * (1 - smoothStep(r - g, r, q));
  const clone = (q) => {
    const V = {};
    for (const r in q) V[r] = Object.assign({}, q[r]);
    return V;
  };
  const overlay = (q, V) => Pose.merge(clone(q), V);
  const addPose = (q, V) => {
    for (const r in V) for (const g in V[r]) q[r][g] += V[r][g];
    return q;
  };
  function sequence(q, V = {}) {
    const r = q.length;
    const g = q.map((P) => P[0]);
    const C = Object.keys(q[0][1]);
    const w = {};
    for (const P of C) {
      w[P] = {};
      for (const EA in q[0][1][P]) {
        const Z = q.map((nA) => nA[1][P][EA]);
        const IA = [];
        const zA = new Array(r).fill(0);
        const rq = new Array(r).fill(0);
        for (let nA = 0; nA < r - 1; nA++) IA.push((Z[nA + 1] - Z[nA]) / (g[nA + 1] - g[nA]));
        for (let nA = 1; nA < r - 1; nA++) {
          if (q[nA][2] === "hit") {
            zA[nA] = 2 * IA[nA - 1];
            rq[nA] = 0;
            continue;
          }
          if (IA[nA - 1] * IA[nA] > 0) {
            const vA = g[nA] - g[nA - 1];
            const WA = g[nA + 1] - g[nA];
            const jq = 2 * WA + vA;
            const YA = WA + 2 * vA;
            zA[nA] = rq[nA] = (jq + YA) / (jq / IA[nA - 1] + YA / IA[nA]);
          }
        }
        w[P][EA] = {
          v: Z,
          mi: zA,
          mo: rq,
        };
      }
    }
    const L = (P, EA) => {
      let Z = 0;
      for (; Z < r - 2 && EA >= g[Z + 1];) Z++;
      const IA = g[Z + 1] - g[Z];
      const zA = clamp((EA - g[Z]) / IA);
      const rq = zA * zA;
      const nA = rq * zA;
      return (
        (2 * nA - 3 * rq + 1) * P.v[Z] +
        (nA - 2 * rq + zA) * IA * P.mo[Z] +
        (3 * rq - 2 * nA) * P.v[Z + 1] +
        (nA - rq) * IA * P.mi[Z + 1]
      );
    };
    return (P) => {
      const EA = {};
      for (const Z of C) {
        const IA = V[Z] || 0;
        const zA = IA
          ? clamp(P - IA * smoothStep(0, 3 * IA, P) * (1 - smoothStep(1 - 3 * IA, 1, P)))
          : P;
        EA[Z] = {};
        for (const rq in w[Z]) EA[Z][rq] = L(w[Z][rq], zA);
      }
      return EA;
    };
  }
  const IV = (q) =>
    Pose.merge(
      make({
        pelvis: {
          y: 28,
          z: -16.5,
        },
        chest: {
          y: 29.5,
          z: 14,
        },
        head: {
          y: 53,
          z: 23,
        },
      }),
      q || {},
    );
  const yq = IV({
    tail: {
      lift: 50 * DEG,
      curlUp: 55 * DEG,
      side: 0,
      curlSide: 0,
    },
  });
  function DV(q) {
    const V = clone(yq);
    const r = 0.5 - 0.5 * cycleCos(2 * q);
    V.chest.y += 0.9 * r;
    V.pelvis.y += 0.5 * r;
    V.head.y += 1.4 * (0.5 - 0.5 * cycleCos(2 * q - 0.08));
    V.head.x += 0.9 * cycleSin(q);
    V.head.yaw += 6 * DEG * bump(q, 0.62, 0.2);
    V.head.roll += 4 * DEG * bump(q, 0.62, 0.22);
    V.pelvis.x += 0.7 * cycleSin(q);
    V.chest.x += 0.7 * cycleSin(q);
    V.tail.side += 14 * DEG * cycleSin(q);
    V.tail.curlSide += 30 * DEG * cycleSin(q - 0.14);
    V.tail.curlUp += 8 * DEG * cycleSin(2 * q - 0.2);
    V.eyes.open = 1 - bump(q, 0.3, 0.035) - 0;
    const g = bump(q, 0.545, 0.022) + 0.7 * bump(q, 0.6, 0.022);
    V.earL.splay += 24 * DEG * g;
    V.earL.pitch += 14 * DEG * g;
    return V;
  }
  const Fq = DV(0);

  // stride 是步幅，duty 是一周期内脚掌着地的比例。四条腿的相位差见 walkOffsets。
  const walkSettings = {
    stride: 40,
    duty: 0.62,
  };
  const walkOffsets = {
    legBL: 0,
    legFL: 0.25,
    legBR: 0.5,
    legFR: 0.75,
  };
  function fA(q, V, r, g) {
    q = fraction(q);
    const C = (V * r) / 2;
    if (q < r)
      return {
        z: C - V * q,
        y: 0,
        curl: 0,
        swing: 0,
      };
    const w = (q - r) / (1 - r);
    const L = 1 - r;
    const P = -V * L;
    const EA = w * w;
    const Z = EA * w;
    const IA =
      (2 * Z - 3 * EA + 1) * -C + (Z - 2 * EA + w) * P + (3 * EA - 2 * Z) * C + (Z - EA) * P;
    const zA = g * Math.pow(Math.sin(Math.PI * Math.pow(w, 0.85)), 1.25);
    return {
      z: IA,
      y: zA,
      curl: Math.pow(Math.sin(Math.PI * Math.pow(w, 0.7)), 2),
      swing: Math.sin(Math.PI * w),
    };
  }
  function walkPose(q) {
    const V = IV();
    for (const r in walkOffsets) {
      const g = fA(
        q - walkOffsets[r],
        walkSettings.stride,
        walkSettings.duty,
        r[3] === "F" ? 10.5 : 9,
      );
      const C = r[4] === "L" ? 1 : -1;
      const w = V[r];
      w.z += g.z;
      w.y = g.y;
      w.curl = 0.8 * g.curl;
      w.x = C * (8.6 - 1.4 * g.swing);
    }
    V.pelvis.y = 27.4 + 1.3 * cycleCos(2 * q - 0.62);
    V.chest.y = 29 + 1.3 * cycleCos(2 * q - 0.62 - 0.5);
    V.pelvis.x = 1.6 * cycleCos(q - 0.31);
    V.chest.x = 1.4 * cycleCos(q - 0.56);
    V.pelvis.roll = 6 * DEG * cycleCos(q - 0.31);
    V.chest.roll = 5 * DEG * cycleCos(q - 0.56);
    V.head.y = 52 + 1.2 * cycleCos(2 * q - 1.28);
    V.head.z = 24.5 + 0.8 * cycleCos(2 * q - 0.3);
    V.head.x = 1 * cycleCos(q - 0.62);
    V.head.pitch = 3 * DEG + 2.2 * DEG * cycleCos(2 * q - 0.2);
    V.head.roll = -2 * DEG * cycleCos(q - 0.6);
    V.earL.pitch = V.earR.pitch = 5 * DEG + 3 * DEG * cycleCos(2 * q - 0.45);
    Object.assign(V.tail, {
      lift: 48 * DEG + 4 * DEG * cycleCos(2 * q - 0.8),
      curlUp: 62 * DEG + 9 * DEG * cycleCos(2 * q - 1.05),
      side: 12 * DEG * cycleCos(q - 0.45),
      curlSide: 30 * DEG * cycleCos(q - 0.68),
    });
    return V;
  }

  // 奔跑使用独立的步长与落脚顺序。修改后同时检查控制器的移动速度。
  const runSettings = {
    stride: 100,
    duty: 0.27,
  };
  const runOffsets = {
    legBL: 0,
    legBR: 0.07,
    legFR: 0.43,
    legFL: 0.51,
  };
  function runPose(q) {
    const V = IV();
    const r = cycleCos(q - 0.36);
    const g = 0.5 + 0.5 * cycleCos(2 * q - 0.74);
    for (const C in runOffsets) {
      const w = C[3] === "F";
      const L = C[4] === "L" ? 1 : -1;
      const P = fA(q - runOffsets[C], runSettings.stride, runSettings.duty, w ? 13 : 12);
      const EA = V[C];
      EA.z = (w ? 22 : -16) + P.z;
      EA.y = P.y;
      EA.curl = 0.9 * P.curl;
      EA.x = L * (w ? 7.5 : 9);
    }
    V.pelvis.y = 26 + 4 * g + 4.5 * cycleCos(q - 0.86);
    V.chest.y = 27 + 4 * g + 4 * cycleCos(q - 0.3);
    V.pelvis.z = -16 - 4.5 * r;
    V.chest.z = 14 + 5 * r;
    V.head.y = 47 + 4 * g + 2.6 * cycleCos(q - 0.36);
    V.head.z = 27 + 5 * r;
    V.head.pitch = 7 * DEG - 6 * DEG * cycleCos(q - 0.42);
    V.earL.pitch = V.earR.pitch = 18 * DEG + 7 * DEG * cycleCos(q - 0.62);
    V.earL.splay = V.earR.splay = 6 * DEG;
    Object.assign(V.tail, {
      lift: 20 * DEG + 13 * DEG * cycleCos(q - 0.16),
      curlUp: 12 * DEG + 28 * DEG * cycleCos(q - 0.42),
      side: 5 * DEG * cycleSin(q),
      curlSide: 10 * DEG * cycleSin(q - 0.15),
      wave: 0.1,
      phase: -TAU * q,
    });
    V.shadow.scale = 1 - 0.1 * g;
    V.shadow.alpha = 1 - 0.15 * g;
    return V;
  }
  const LA = make({
    pelvis: {
      y: 14,
      z: -6,
    },
    chest: {
      y: 33,
      z: 3.5,
    },
    head: {
      y: 62.5,
      z: 12,
      yaw: 0.47,
      roll: 0.15,
      pitch: -0.04,
    },
    legFL: {
      x: 7.5,
      z: 18,
    },
    legFR: {
      x: -7.5,
      z: 18,
    },
    legBL: {
      x: 16,
      z: 8,
    },
    legBR: {
      x: -16,
      z: 8,
    },
    tail: {
      lift: 0,
      side: 2.35,
      curlUp: 0,
      curlSide: -2.1,
    },
  });
  function tA(q) {
    const V = clone(LA);
    const r = 0.5 - 0.5 * cycleCos(2 * q);
    V.chest.y += 0.9 * r;
    V.head.y += 1.3 * (0.5 - 0.5 * cycleCos(2 * q - 0.08));
    V.head.x += 0.5 * cycleSin(q);
    V.head.roll += 3 * DEG * cycleSin(q);
    V.tail.curlSide += 16 * DEG * cycleSin(q - 0.1);
    V.tail.side += 4 * DEG * cycleSin(q);
    V.tail.curlUp += 14 * DEG * bump(q, 0.55, 0.13);
    V.eyes.open = 1 - bump(q, 0.4, 0.035);
    const g = bump(q, 0.7, 0.025);
    V.earR.splay += 22 * DEG * g;
    V.earR.pitch += 12 * DEG * g;
    return V;
  }
  function Qq(q) {
    const V = clone(LA);
    const r = 0.5 - 0.5 * cycleCos(2 * q);
    V.chest.y += 0.8 * r;
    V.head.y += 1.3 * (0.5 - 0.5 * cycleCos(2 * q - 0.08));
    const g = timeWindow(q, 0.12, 0.46, 0.09);
    const C = timeWindow(q, 0.58, 0.92, 0.09);
    V.head.roll += 9 * DEG * g - 8 * DEG * C;
    V.head.x += 1.6 * g - 1.4 * C;
    V.earL.splay += 5 * DEG * g;
    V.earR.splay += 5 * DEG * C;
    V.eyes.lookX = 0;
    V.eyes.open = 1 - bump(q, 0.53, 0.03);
    V.tail.curlSide += 16 * DEG * cycleSin(q - 0.1);
    V.tail.side += 4 * DEG * cycleSin(q);
    V.spinner.alpha = 1;
    V.spinner.phase = fraction(0.75 + 4 * q);
    return V;
  }
  const wA = make({
    pelvis: {
      x: 6,
      y: 12,
      z: -15,
    },
    chest: {
      x: -2,
      y: 12,
      z: 5,
    },
    head: {
      x: 4,
      y: 14,
      z: 22,
      yaw: 52 * DEG,
      pitch: 10 * DEG,
      roll: 14 * DEG,
    },
    earL: {
      pitch: 8 * DEG,
      splay: 6 * DEG,
    },
    earR: {
      pitch: 8 * DEG,
      splay: 4 * DEG,
    },
    legFL: {
      x: 13,
      z: 9,
      curl: 1,
    },
    legFR: {
      x: -4,
      z: 16,
      curl: 1,
    },
    legBL: {
      x: 17,
      z: 1,
      curl: 0.6,
    },
    legBR: {
      x: -9,
      z: -10,
      curl: 0.6,
    },
    tail: {
      lift: -10 * DEG,
      side: 84 * DEG,
      curlUp: 0,
      curlSide: 140 * DEG,
    },
    eyes: {
      open: 0,
    },
    shadow: {
      scale: 1.05,
    },
  });
  function Wq(q) {
    const V = clone(wA);
    const r = 0.5 - 0.5 * cycleCos(q);
    V.root.squash = 1 + 0.035 * r;
    V.chest.y += 1.3 * r;
    V.pelvis.y += 1 * r;
    V.head.y += 0.7 * (0.5 - 0.5 * cycleCos(q - 0.08));
    V.tail.curlSide += 5 * DEG * r;
    const g = bump(q, 0.72, 0.03) + 0.6 * bump(q, 0.79, 0.03);
    V.earL.splay += 14 * DEG * g;
    V.fx.zzz = 1;
    V.fx.phase = q;
    return V;
  }
  const tV = Wq(0);
  const fq = (() => {
    const q = overlay(LA, {
      eyes: {
        open: 1,
      },
      head: {
        pitch: 3 * DEG,
      },
    });
    const V = overlay(LA, {
      pelvis: {
        y: 11,
        z: -12,
      },
      chest: {
        y: 12,
        z: 6,
      },
      head: {
        y: 32,
        z: 16,
        pitch: 6 * DEG,
        yaw: 8 * DEG,
      },
      legFL: {
        x: 8,
        z: 24,
      },
      legFR: {
        x: -8,
        z: 24,
      },
      legBL: {
        x: 13,
        z: -5,
      },
      legBR: {
        x: -12,
        z: -6,
      },
      tail: {
        side: 112 * DEG,
        curlSide: 0,
      },
      eyes: {
        open: 0.78,
      },
    });
    const r = overlay(wA, {
      pelvis: {
        y: 13,
      },
      head: {
        y: 22,
        x: 5,
        z: 21,
        yaw: 36 * DEG,
        roll: 5 * DEG,
        pitch: 2 * DEG,
      },
      chest: {
        y: 13,
      },
      legFL: {
        z: 19,
        curl: 0.6,
      },
      legFR: {
        z: 19,
        curl: 0.6,
      },
      tail: {
        curlSide: 100 * DEG,
      },
      eyes: {
        open: 0.08,
      },
    });
    const g = overlay(tV, {
      root: {
        squash: 0.95,
      },
      head: {
        y: 13.2,
      },
      fx: {
        zzz: 0,
      },
    });
    return sequence(
      [
        [0, Fq],
        [0.26, q],
        [
          0.36,
          overlay(q, {
            head: {
              y: 61,
            },
          }),
        ],
        [0.58, V],
        [0.78, r],
        [0.9, g],
        [1, tV],
      ],
      {
        tail: 0.05,
        earL: 0.03,
        earR: 0.03,
        head: 0.02,
      },
    );
  })();
  function Oq(q) {
    const V = fq(q);
    V.eyes.open *= 1 - bump(q, 0.33, 0.045);
    V.legBL.y += 3.5 * bump(q, 0.12, 0.07);
    V.legBR.y += 3.5 * bump(q, 0.19, 0.07);
    V.legFL.y += 3 * bump(q, 0.43, 0.05);
    V.legFR.y += 3 * bump(q, 0.5, 0.05);
    V.fx.zzz = smoothStep(0.92, 1, q);
    V.fx.phase = 0;
    return V;
  }
  const wV = (() => {
    const q = overlay(wA, {
      head: {
        y: 24,
        x: 8,
        yaw: 26 * DEG,
        roll: 4 * DEG,
        pitch: 0,
      },
      eyes: {
        open: 0.55,
      },
      fx: {
        zzz: 0,
      },
    });
    const V = overlay(Fq, {
      pelvis: {
        y: 21,
        z: -14,
      },
      chest: {
        y: 19,
        z: 7,
      },
      head: {
        y: 40,
        z: 18,
        pitch: 4 * DEG,
      },
      legFL: {
        z: 20,
      },
      legFR: {
        z: 20,
      },
      tail: {
        lift: 30 * DEG,
        side: 20 * DEG,
        curlSide: 30 * DEG,
      },
      eyes: {
        open: 0.6,
      },
    });
    const r = overlay(Fq, {
      pelvis: {
        y: 32,
        z: -18,
      },
      chest: {
        y: 13,
        z: 7,
      },
      head: {
        y: 27,
        z: 21,
        pitch: -8 * DEG,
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
      earL: {
        pitch: 13 * DEG,
        splay: 10 * DEG,
      },
      earR: {
        pitch: 13 * DEG,
        splay: 10 * DEG,
      },
      tail: {
        lift: 88 * DEG,
        curlUp: 55 * DEG,
      },
      eyes: {
        open: 0,
      },
    });
    const g = overlay(r, {
      pelvis: {
        y: 33.5,
        z: -19,
      },
      chest: {
        y: 11.5,
      },
      head: {
        y: 25,
        pitch: -14 * DEG,
      },
      legFL: {
        z: 40,
      },
      legFR: {
        z: 40,
      },
      tail: {
        lift: 96 * DEG,
        curlUp: 40 * DEG,
      },
    });
    const C = overlay(Fq, {
      pelvis: {
        y: 27,
      },
      chest: {
        y: 31,
        z: 15,
      },
      head: {
        y: 55,
        z: 24,
        pitch: -3 * DEG,
      },
      eyes: {
        open: 0.35,
      },
    });
    return sequence(
      [
        [0, tV],
        [0.13, q],
        [
          0.2,
          overlay(q, {
            head: {
              y: 24.6,
            },
          }),
        ],
        [0.34, V],
        [0.46, r],
        [0.6, g],
        [0.74, C],
        [0.9, overlay(Fq, {})],
        [1, Fq],
      ],
      {
        tail: 0.035,
        earL: 0.025,
        earR: 0.025,
      },
    );
  })();
  function _q(q) {
    const V = wV(q);
    V.fx.zzz = 1 - smoothStep(0, 0.09, q);
    V.fx.phase = 0;
    V.legFL.y += 4 * bump(q, 0.27, 0.05) + 3 * bump(q, 0.4, 0.05) + 5 * bump(q, 0.66, 0.05);
    V.legFR.y += 4 * bump(q, 0.31, 0.05) + 3 * bump(q, 0.43, 0.05) + 5 * bump(q, 0.7, 0.05);
    const r = timeWindow(q, 0.44, 0.62, 0.05) * Math.sin(q * 230);
    V.tail.curlSide += 8 * DEG * r;
    iV(V, q, 0.76, 0.93, 3.5);
    V.eyes.open *= 1 - bump(q, 0.17, 0.03);
    return V;
  }
  function iV(q, V, r, g, C) {
    if (V <= r || V >= g) return;
    const w = (V - r) / (g - r);
    const L = Math.pow(Math.sin(Math.PI * w), 1.2);
    const P = cycleSin(C * w);
    const EA = cycleSin(C * w - 0.16);
    q.head.roll += 15 * DEG * L * P;
    q.head.yaw += 13 * DEG * L * P;
    q.earL.splay += 20 * DEG * L * (0.6 - EA);
    q.earR.splay += 20 * DEG * L * (0.6 + EA);
    q.chest.roll += 4 * DEG * L * cycleSin(C * w - 0.1);
    q.tail.curlSide -= 14 * DEG * L * cycleSin(C * w - 0.3);
    q.eyes.open *= 1 - 0.95 * smoothStep(0, 0.2, w) * (1 - smoothStep(0.8, 1, w));
  }
  const Tq = 0.4;
  const gV = {
    x: 5,
    z: 40,
  };
  function uV(q) {
    const V = clone(q);
    for (const g of ["ear", "leg"])
      for (const C in q)
        if (C.startsWith(g) && C.endsWith("L")) {
          const w = C.slice(0, -1) + "R";
          V[C] = Object.assign({}, q[w]);
          V[w] = Object.assign({}, q[C]);
        }
    for (const g in V)
      for (const C of ["x", "yaw", "roll", "side", "curlSide", "lookX"])
        C in V[g] && (V[g][C] = -V[g][C] || 0);
    const r = V.fx.impactL;
    V.fx.impactL = V.fx.impactR;
    V.fx.impactR = r;
    return V;
  }
  const cA = (q, V) => {
    const r = V
      ? overlay(q, {
          root: {
            yaw: 24 * DEG,
          },
          pelvis: {
            x: 0,
            y: 21,
            z: -13,
          },
          chest: {
            x: -4,
            y: 36,
            z: 7,
            roll: 10 * DEG,
          },
          head: {
            x: -9,
            y: 57,
            z: 14,
            yaw: 2 * DEG,
            pitch: 2 * DEG,
            roll: -16 * DEG,
          },
          legFL: {
            x: 38,
            y: 55,
            z: 10,
            curl: 0.1,
          },
        })
      : overlay(q, {
          root: {
            yaw: 0,
          },
          pelvis: {
            x: 0,
            y: 21,
            z: -15,
          },
          chest: {
            x: -4,
            y: 36,
            z: 2,
            roll: 10 * DEG,
          },
          head: {
            x: -9,
            y: 57,
            z: 6,
            yaw: 4 * DEG,
            pitch: 2 * DEG,
            roll: -14 * DEG,
          },
          legFL: {
            x: 27,
            y: 47,
            z: 26,
            curl: 0.15,
          },
        });
    Pose.merge(r, {
      legFR: {
        z: 16,
      },
      earL: {
        pitch: 10 * DEG,
      },
      earR: {
        pitch: 10 * DEG,
      },
      tail: {
        side: -10 * DEG,
        curlSide: -24 * DEG,
      },
    });
    const g = overlay(q, {
      pelvis: {
        x: 0,
        y: 26.5,
        z: -12,
      },
      chest: {
        x: 2,
        y: 20.5,
        z: 18,
        roll: 7 * DEG,
      },
      head: {
        x: 0,
        y: 39,
        z: 25,
        yaw: 6 * DEG,
        pitch: 14 * DEG,
        roll: 5 * DEG,
      },
      legFL: {
        x: gV.x,
        y: 0,
        z: gV.z,
        curl: 0,
      },
      legFR: {
        z: 16,
      },
      earL: {
        pitch: 24 * DEG,
        splay: 6 * DEG,
      },
      earR: {
        pitch: 24 * DEG,
        splay: 6 * DEG,
      },
      tail: {
        lift: 60 * DEG,
        side: 4 * DEG,
        curlSide: 4 * DEG,
      },
    });
    const C = overlay(g, {
      chest: {
        y: 19.8,
      },
      head: {
        y: 38,
      },
      legFL: {
        z: gV.z + 0.6,
      },
    });
    const w = overlay(q, {
      chest: {
        y: 28,
        z: 14.5,
      },
      head: {
        y: 50,
        z: 23.5,
        pitch: 4 * DEG,
      },
      legFL: {
        x: 9,
        y: 7,
        z: 25,
        curl: 0.5,
      },
    });
    return sequence(
      [
        [0, q],
        [0.24, r],
        [Tq, g, "hit"],
        [0.55, C],
        [0.76, w],
        [1, q],
      ],
      {
        tail: 0.07,
        earL: 0.03,
        earR: 0.03,
      },
    );
  };
  const lq = (q) => {
    const V = cA(q, true);
    const r = cA(q, false);
    return (g, C) => Pose.lerp(r(g), V(g), C);
  };
  const _A = lq(Fq);
  const SA = lq(uV(Fq));
  const ZA = -45 * DEG;
  function oA(q, V, r) {
    let g = (r > 0 ? _A : SA)(q, V);
    const C = Math.cos(g.root.yaw);
    const w = Math.sin(g.root.yaw);
    for (const L of ["legFR", "legBL", "legBR"]) {
      const P = g[L];
      const EA = P.x;
      const Z = P.z;
      P.x = EA * C - Z * w;
      P.z = Z * C + EA * w;
    }
    g.fx.impactL = q < Tq ? 0 : Math.pow(clamp(1 - (q - Tq) / 0.36), 1.4);
    q >= Tq && (g.fx.phase = q < 1 ? clamp((q - Tq) / 0.36) : 0);
    return r > 0 ? g : uV(g);
  }
  const GA = (q, V) =>
    Math.max(smoothStep(-0.6, 0.6, -V * Math.sin(q)), smoothStep(-0.1, 0.6, -Math.cos(q)));
  const kA = (q, V = ZA) => oA(q, GA(V, 1), 1);
  const PA = (q, V = ZA) => oA(q, GA(V, -1), -1);
  const Uq = (() => {
    const q = (L, P) =>
      overlay(
        Fq,
        Object.assign(L, {
          legFL: P,
          legFR: Object.assign({}, P, {
            x: -P.x,
          }),
        }),
      );
    const V = q(
      {
        pelvis: {
          y: 22,
          z: -15,
        },
        chest: {
          y: 25,
          z: 9,
        },
        head: {
          x: 0,
          y: 46,
          z: 19,
          pitch: 6 * DEG,
        },
        earL: {
          pitch: 8 * DEG,
        },
        earR: {
          pitch: 8 * DEG,
        },
      },
      {
        x: 11,
        y: 4,
        z: 19,
        curl: 0.5,
      },
    );
    const r = q(
      {
        pelvis: {
          x: 0,
          y: 21,
          z: -13,
        },
        chest: {
          x: 0,
          y: 43,
          z: 0,
        },
        head: {
          x: 0,
          y: 65,
          z: 6,
          yaw: 0,
          pitch: -4 * DEG,
          roll: 0,
        },
        earL: {
          pitch: 10 * DEG,
          splay: 8 * DEG,
        },
        earR: {
          pitch: 10 * DEG,
          splay: 8 * DEG,
        },
        tail: {
          lift: 25 * DEG,
          curlUp: 50 * DEG,
          side: 0,
          curlSide: 0,
        },
        eyes: {
          open: 1.12,
        },
      },
      {
        x: 39,
        y: 58,
        z: 9,
        curl: 0.1,
      },
    );
    const g = q(
      {
        pelvis: {
          x: 0,
          y: 28,
          z: -11,
        },
        chest: {
          x: 0,
          y: 19.5,
          z: 18,
        },
        head: {
          x: 0,
          y: 37,
          z: 26,
          yaw: 0,
          pitch: 16 * DEG,
          roll: 0,
        },
        earL: {
          pitch: 28 * DEG,
          splay: 10 * DEG,
        },
        earR: {
          pitch: 28 * DEG,
          splay: 10 * DEG,
        },
        tail: {
          lift: 72 * DEG,
          side: 0,
          curlSide: 0,
        },
      },
      {
        x: 7.5,
        y: 0,
        z: gV.z,
        curl: 0,
      },
    );
    const C = overlay(g, {
      chest: {
        y: 18.6,
      },
      head: {
        y: 35.5,
      },
    });
    const w = q(
      {
        chest: {
          y: 28,
          z: 14.5,
        },
        head: {
          x: 0,
          y: 50,
          z: 23.5,
          pitch: 4 * DEG,
        },
      },
      {
        x: 9.5,
        y: 6,
        z: 25,
        curl: 0.5,
      },
    );
    return sequence(
      [
        [0, Fq],
        [0.07, V],
        [0.27, r],
        [Tq, g, "hit"],
        [0.56, C],
        [0.78, w],
        [1, Fq],
      ],
      {
        tail: 0.07,
        earL: 0.03,
        earR: 0.03,
      },
    );
  })();
  function pq(q, V = ZA) {
    const r = Uq(q);
    const g = -38 * DEG * Math.sin(V) * smoothStep(0.04, 0.24, q) * (1 - smoothStep(0.28, Tq, q));
    r.root.yaw += g;
    for (const C of ["legBL", "legBR"]) {
      const w = r[C];
      const L = w.x;
      const P = w.z;
      w.x = L * Math.cos(g) - P * Math.sin(g);
      w.z = P * Math.cos(g) + L * Math.sin(g);
    }
    r.fx.impactL = r.fx.impactR = q < Tq ? 0 : Math.pow(clamp(1 - (q - Tq) / 0.36), 1.4);
    q >= Tq && (r.fx.phase = q < 1 ? clamp((q - Tq) / 0.36) : 0);
    return r;
  }
  function Pq(q, V, r, g, C, w, L) {
    for (const P in L) {
      const EA = fraction(V / r - L[P]);
      const Z = q[P];
      let IA;
      let zA = 0;
      let rq = 0;
      if (EA < g) IA = r * (g / 2 - EA);
      else {
        const WA = (EA - g) / (1 - g);
        IA = r * g * (smoothStep(0, 1, WA) - 0.5);
        zA = Math.sin(Math.PI * WA);
        rq = zA * zA;
      }
      IA *= w;
      const nA = Z.x;
      const vA = Z.z;
      Z.x = nA * Math.cos(IA) + vA * Math.sin(IA);
      Z.z = vA * Math.cos(IA) - nA * Math.sin(IA);
      Z.y += C * w * zA;
      Z.curl = Math.max(Z.curl, 0.9 * w * rq);
    }
  }
  const wq = {
    legFL: 0,
    legBR: 0.04,
    legFR: 0.5,
    legBL: 0.54,
  };
  const Bq = (() => {
    const q = overlay(Fq, {
      chest: {
        y: 27,
      },
      head: {
        y: 49,
        pitch: 6 * DEG,
      },
      pelvis: {
        y: 26,
      },
      tail: {
        lift: 60 * DEG,
      },
    });
    const V = overlay(Fq, {
      chest: {
        y: 32,
        z: 14,
      },
      pelvis: {
        y: 29.5,
      },
      head: {
        y: 57,
        z: 22,
        pitch: -7 * DEG,
      },
      tail: {
        lift: 90 * DEG,
        curlUp: 6 * DEG,
      },
    });
    return sequence(
      [
        [0, Fq],
        [0.07, q],
        [0.17, V],
        [0.84, V],
        [
          0.93,
          overlay(Fq, {
            chest: {
              y: 28.5,
            },
            head: {
              y: 51,
            },
          }),
        ],
        [1, Fq],
      ],
      {
        tail: 0.03,
        earL: 0.02,
        earR: 0.02,
      },
    );
  })();
  function $q(q) {
    const V = Bq(q);
    const r = timeWindow(q, 0.07, 0.95, 0.1);
    const g = clamp((q - 0.09) / 0.8);
    const C = 0.16;
    const w =
      (TAU *
        (g < C
          ? (g * g) / (2 * C)
          : g > 1 - C
            ? 1 - C - ((1 - g) * (1 - g)) / (2 * C)
            : g - C / 2)) /
      (1 - C);
    V.root.yaw = q >= 0.89 ? TAU : w;
    const L = 6;
    const P = (V.root.yaw / TAU) * L;
    Pq(V, V.root.yaw, TAU / L, 0.56, 12, timeWindow(q, 0.08, 0.92, 0.07), wq);
    const EA = 0.5 - 0.5 * cycleCos(2 * P - 0.05);
    V.chest.y += 1.9 * r * EA;
    V.pelvis.y += 1.6 * r * (0.5 - 0.5 * cycleCos(2 * P - 0.12));
    V.head.y += 2 * r * (0.5 - 0.5 * cycleCos(2 * P - 0.16));
    V.head.roll += 7 * DEG * r * cycleSin(P - 0.1);
    V.head.yaw += 14 * DEG * r;
    V.chest.roll += 4 * DEG * r * cycleSin(P);
    V.pelvis.roll -= 4 * DEG * r * cycleSin(P);
    V.tail.wave += 0.1 * r;
    V.tail.phase = -TAU * 9 * q;
    V.tail.curlSide +=
      9 * DEG * r * Math.sin(TAU * 17 * q) - 10 * DEG * r * timeWindow(q, 0.1, 0.9, 0.15);
    V.eyes.happy = smoothStep(0.09, 0.14, q) * (1 - smoothStep(0.9, 0.95, q));
    V.fx.purr = r;
    V.fx.hearts = timeWindow(q, 0.16, 0.97, 0.1);
    V.fx.phase = q < 1 ? fraction(q * 2) : 0;
    return V;
  }
  const xq = {
    a: 0.05,
    b: 0.4,
    turns: 3,
  };
  const RA = (() => {
    const V = (g) => Math.min(1, g / 0.14) * Math.pow(1 - g, 0.75);
    const r = [0];
    for (let g = 0; g < 200; g++) r.push(r[g] + V((g + 0.5) / 200));
    return (g) => {
      const C = clamp((g - xq.a) / (xq.b - xq.a)) * 200;
      const w = Math.min(199, Math.floor(C));
      return (xq.turns * TAU * mix(r[w], r[w + 1], C - w)) / r[200];
    };
  })();
  const rV = (() => {
    const q = {
      legFL: {
        x: 14,
        z: 19,
      },
      legFR: {
        x: -14,
        z: 19,
      },
      legBL: {
        x: 14,
        z: -19,
      },
      legBR: {
        x: -14,
        z: -19,
      },
    };
    const V = overlay(Fq, {
      root: {
        yaw: -26 * DEG,
      },
      chest: {
        y: 22,
      },
      pelvis: {
        y: 21,
      },
      head: {
        y: 42,
        yaw: -14 * DEG,
      },
      tail: {
        side: 20 * DEG,
        curlSide: 40 * DEG,
      },
      earL: {
        pitch: 8 * DEG,
      },
      earR: {
        pitch: 8 * DEG,
      },
    });
    const r = overlay(overlay(Fq, q), {
      chest: {
        y: 26,
      },
      pelvis: {
        y: 24,
      },
      head: {
        y: 48,
        pitch: -2 * DEG,
      },
      earL: {
        pitch: 8 * DEG,
        splay: 14 * DEG,
      },
      earR: {
        pitch: 8 * DEG,
        splay: 14 * DEG,
      },
      tail: {
        lift: 30 * DEG,
        curlUp: 10 * DEG,
        side: -25 * DEG,
        curlSide: -95 * DEG,
      },
      eyes: {
        dizzy: 0.7,
      },
    });
    const g = overlay(overlay(Fq, q), {
      root: {
        roll: -10 * DEG,
      },
      chest: {
        x: 6,
        y: 24,
      },
      pelvis: {
        x: 3,
        y: 22,
      },
      head: {
        x: 12,
        y: 44,
        roll: -18 * DEG,
        pitch: 4 * DEG,
      },
      tail: {
        lift: 45 * DEG,
        side: 25 * DEG,
        curlSide: 60 * DEG,
      },
      eyes: {
        dizzy: 1,
      },
      legFR: {
        y: 9,
        x: -14,
        z: 21,
        curl: 0.3,
      },
      legBR: {
        y: 4,
      },
    });
    const C = overlay(overlay(Fq, q), {
      root: {
        roll: 13 * DEG,
        yaw: -10 * DEG,
      },
      chest: {
        x: -6,
        y: 25,
      },
      pelvis: {
        x: -4,
        y: 22,
      },
      head: {
        x: -14,
        y: 45,
        roll: 20 * DEG,
        pitch: -6 * DEG,
      },
      tail: {
        lift: 60 * DEG,
        side: -20 * DEG,
        curlSide: -50 * DEG,
      },
      eyes: {
        dizzy: 1,
      },
      legFL: {
        y: 17,
        x: 18,
        z: 22,
        curl: 0.2,
      },
      legBL: {
        y: 9,
        x: 17,
      },
    });
    const w = overlay(Fq, {
      root: {
        roll: 90 * DEG,
        yaw: -30 * DEG,
        x: 24,
        z: 6,
        y: 7,
      },
      chest: {
        y: 25,
        z: 11,
      },
      pelvis: {
        y: 25,
      },
      head: {
        x: -2,
        y: 38,
        z: 27,
        yaw: 8 * DEG,
        pitch: 40 * DEG,
      },
      legFL: {
        x: 12,
        y: -6,
        z: 18,
      },
      legFR: {
        x: -6,
        y: -8,
        z: 23,
      },
      legBL: {
        x: 12,
        y: -6,
        z: -18,
      },
      legBR: {
        x: -6,
        y: -8,
        z: -23,
      },
      tail: {
        lift: 25 * DEG,
        side: -10 * DEG,
        curlUp: 25 * DEG,
        curlSide: 0,
      },
      eyes: {
        dizzy: 1,
      },
    });
    const L = overlay(w, {
      root: {
        roll: 150 * DEG,
        yaw: -35 * DEG,
        x: 12,
        z: 9,
        y: 9,
      },
      head: {
        y: 34,
        yaw: -25 * DEG,
        pitch: 62 * DEG,
      },
      legFL: {
        x: 24,
        y: -13,
        z: 13,
      },
      legFR: {
        x: -24,
        y: -9,
        z: 12,
      },
      legBL: {
        x: 26,
        y: -8,
        z: -22,
      },
      legBR: {
        x: -18,
        y: -13,
        z: -22,
      },
      tail: {
        side: 0,
        curlUp: -20 * DEG,
        curlSide: -55 * DEG,
      },
    });
    const P = overlay(L, {
      root: {
        roll: 162 * DEG,
        y: 13,
      },
      head: {
        pitch: 50 * DEG,
      },
      legFL: {
        x: 28,
        y: -14,
        z: 18,
      },
      legBL: {
        x: 30,
        y: -8,
        z: -28,
      },
      legFR: {
        x: -23,
        y: -10,
      },
      legBR: {
        x: -21,
        y: -14,
      },
      tail: {
        curlUp: 20 * DEG,
      },
    });
    const EA = overlay(Fq, {
      root: {
        roll: 34 * DEG,
        yaw: -14 * DEG,
        x: 8,
        y: 3,
      },
      chest: {
        y: 18,
      },
      pelvis: {
        y: 17,
      },
      head: {
        x: 5,
        y: 37,
        z: 21,
        pitch: 14 * DEG,
        roll: -16 * DEG,
      },
      eyes: {
        dizzy: 0.5,
      },
      legFL: {
        x: 15,
        z: 20,
      },
      legFR: {
        x: -6,
        z: 17,
      },
      legBL: {
        x: 14,
      },
      legBR: {
        x: -7,
      },
    });
    const Z = overlay(overlay(Fq, q), {
      chest: {
        y: 25,
      },
      pelvis: {
        y: 23.5,
      },
      head: {
        y: 46,
        pitch: 5 * DEG,
      },
    });
    return sequence(
      [
        [0, Fq],
        [0.05, V],
        [0.13, r],
        [0.34, r],
        [0.43, g],
        [0.51, C],
        [0.57, w, "hit"],
        [0.61, P],
        [0.65, L],
        [0.82, L],
        [0.885, EA],
        [0.925, Z],
        [1, Fq],
      ],
      {
        tail: 0.02,
        earL: 0.012,
        earR: 0.012,
      },
    );
  })();
  function lV(q) {
    const V = q.root.x;
    const r = q.root.z;
    const g = Math.cos(q.root.roll);
    const C = Math.sin(q.root.roll);
    q.root.x = q.root.z = 0;
    for (const w of ["pelvis", "chest", "head", "legFL", "legFR", "legBL", "legBR"])
      ((q[w].x += V * g), (q[w].y -= V * C), (q[w].z += r));
    return q;
  }
  function RV(q) {
    const V = lV(rV(q));
    const r = clamp((q - xq.a) / (xq.b - xq.a));
    const g = RA(q);
    const C = timeWindow(q, 0.07, 0.43, 0.05);
    V.root.yaw += g;
    Pq(V, g, TAU * 0.42, 0.5, 12, C, wq);
    V.root.x += 3.5 * C * cycleSin(g / TAU);
    V.root.z += 3.5 * C * cycleCos(g / TAU);
    V.root.roll += 6 * DEG * C * cycleSin(r * 3);
    V.head.roll += 9 * DEG * C * cycleSin(r * 3 - 0.12);
    const w = timeWindow(q, 0.64, 0.85, 0.05);
    const L = (q - 0.64) / 0.115;
    V.legFL.z += 3.5 * w * cycleSin(L);
    V.legBL.z += 3 * w * cycleSin(L - 0.3);
    V.legFR.z += 2 * w * cycleSin(L - 0.5);
    V.legBR.y += 2 * w * cycleSin(L - 0.2);
    V.head.roll += 7 * DEG * w * cycleSin(L * 0.5);
    V.tail.curlUp += 40 * DEG * bump(q, 0.745, 0.05);
    V.eyes.dizzy = smoothStep(0.12, 0.2, q) * (1 - smoothStep(0.885, 0.9, q));
    iV(V, q, 0.885, 0.985, 3);
    V.eyes.phase = q < 0.92 ? 3 * q * TAU : 0;
    V.fx.stars = smoothStep(0.52, 0.6, q) * (1 - smoothStep(0.85, 0.9, q));
    V.fx.phase = q < 0.95 ? fraction(q * 3) : 0;
    return V;
  }
  function stretchAt(q, V) {
    const r = clamp(V / 34);
    const g = 0.5 - 0.5 * cycleCos(2 * q);
    const C = 0.5 - 0.5 * cycleCos(q);
    const w = overlay(Fq, {
      pelvis: {
        x: 0,
        y: 32 - 2 * r,
        z: -20 - 1.5 * C,
      },
      chest: {
        x: 0,
        y: 15.5 + 8 * r + 0.6 * g,
        z: 11 - C,
      },
      head: {
        x: 0,
        y: 32 + 27 * r + 0.8 * g,
        z: 21 - 9 * r - C,
        yaw: 0,
        roll: 3 * DEG * cycleSin(q),
        pitch: (4 - 2 * r) * DEG,
      },
      earL: {
        pitch: 14 * DEG,
        splay: 8 * DEG,
      },
      earR: {
        pitch: 14 * DEG,
        splay: 8 * DEG,
      },
      tail: {
        lift: 74 * DEG,
        curlUp: 34 * DEG,
        side: 12 * DEG * cycleSin(q),
        curlSide: 34 * DEG * cycleSin(q - 0.14),
      },
    });
    for (const L of [1, -1]) {
      const P = w[L > 0 ? "legFL" : "legFR"];
      const EA = w[L > 0 ? "legBL" : "legBR"];
      P.x = L * (6.5 - r);
      P.y = V;
      P.z = gV.z;
      P.curl = 0;
      EA.z = -22;
    }
    w.eyes.open = 1 - bump(q, 0.5, 0.05);
    return w;
  }
  const MV = (q) => stretchAt(q, 0);
  const M = {
    pelvis: {
      y: -1.5,
    },
    chest: {
      y: 3,
      z: 1.5,
    },
    head: {
      y: 6,
      z: 3,
      pitch: -19 * DEG,
    },
    earL: {
      pitch: 20 * DEG,
      splay: 16 * DEG,
    },
    earR: {
      pitch: 20 * DEG,
      splay: 16 * DEG,
    },
    tail: {
      lift: 16 * DEG,
      curlUp: -22 * DEG,
    },
  };
  const meowTiming = {
    up: 0.17,
    down: 0.72,
    end: 0.95,
  };
  const meowAt = (q) =>
    smoothStep(0.03, meowTiming.up, q) * (1 - smoothStep(meowTiming.down, meowTiming.end, q)) -
    0.16 * bump(q, 0.03, 0.05);
  function scream(q, V, r, g) {
    const C = V * (0.6 + 0.4 * r);
    const w = clamp(V);
    const L = Math.max(0, V) * r;
    for (const P in M) for (const EA in M[P]) q[P][EA] += M[P][EA] * C;
    q.mouth.open = Math.max(q.mouth.open, w * (0.62 + 0.38 * r) * (1 + 0.07 * Math.sin(g * 41)));
    q.head.x += 0.5 * L * Math.sin(g * 67);
    q.head.roll += 1.6 * DEG * L * Math.sin(g * 53);
    q.eyes.happy = Math.max(q.eyes.happy, smoothStep(0.3, 0.7, V));
    q.fx.meow = Math.max(q.fx.meow, w);
    q.fx.loud = r;
    q.fx.boil = Math.floor(g * 7) % 3;
    return q;
  }
  function DA(q) {
    return scream(clone(Fq), meowAt(q), 1, q * 1.1);
  }
  const n = make({
    root: {
      pivotY: 22,
    },
    pelvis: {
      y: 18,
      z: -10,
    },
    chest: {
      y: 26,
      z: 0,
    },
    head: {
      y: 21,
      z: 14,
      pitch: 32 * DEG,
    },
    legFL: {
      x: 7,
      y: 3,
      z: 6,
      curl: 1,
    },
    legFR: {
      x: -7,
      y: 3,
      z: 6,
      curl: 1,
    },
    legBL: {
      x: 9,
      y: 2,
      z: -2,
      curl: 1,
    },
    legBR: {
      x: -9,
      y: 2,
      z: -2,
      curl: 1,
    },
    tail: {
      lift: -115 * DEG,
      curlUp: -120 * DEG,
      ground: 0,
    },
  });
  function Y(q) {
    const V = clone(n);
    const r = TAU * q;
    V.root.pitch = r;
    const g = Math.pow(0.5 + 0.5 * Math.cos(r - 130 * DEG), 1.5);
    V.earL.pitch = V.earR.pitch = (10 + 85 * g) * DEG;
    V.root.y = 2 * g;
    V.shadow.scale = 1 - 0.06 * g;
    return V;
  }

  // 动作表把名称映射到采样函数，控制器通过名称选择动作。
  const clips = {
    idle: {
      label: "Idle",
      duration: 4,
      loop: true,
      frames: 32,
      pose: DV,
    },
    walk: {
      label: "Walk",
      duration: 0.72,
      loop: true,
      frames: 16,
      pose: walkPose,
      strideLength: walkSettings.stride,
    },
    run: {
      label: "Run",
      duration: 0.44,
      loop: true,
      frames: 12,
      pose: runPose,
      strideLength: runSettings.stride,
    },
    sit: {
      label: "Sit",
      duration: 4,
      loop: true,
      frames: 32,
      pose: tA,
    },
    loading: {
      label: "Loading",
      duration: 3.2,
      loop: true,
      frames: 32,
      pose: Qq,
    },
    lieDown: {
      label: "Lie down",
      duration: 2.1,
      loop: false,
      frames: 32,
      pose: Oq,
      next: "sleep",
    },
    sleep: {
      label: "Sleep",
      duration: 3.6,
      loop: true,
      frames: 32,
      pose: Wq,
    },
    wake: {
      label: "Wake up",
      duration: 2.8,
      loop: false,
      frames: 42,
      pose: _q,
      next: "idle",
    },
    pawLeft: {
      label: "Left paw",
      duration: 0.42,
      loop: false,
      frames: 16,
      pose: kA,
      next: "idle",
      hit: Tq,
      reach: {
        x: gV.x,
        z: gV.z,
      },
    },
    pawRight: {
      label: "Right paw",
      duration: 0.42,
      loop: false,
      frames: 16,
      pose: PA,
      next: "idle",
      hit: Tq,
      reach: {
        x: -gV.x,
        z: gV.z,
      },
    },
    pawBoth: {
      label: "Both paws",
      duration: 0.52,
      loop: false,
      frames: 20,
      pose: pq,
      next: "idle",
      hit: Tq,
      reach: {
        x: 0,
        z: gV.z,
      },
    },
    spinFall: {
      label: "Spin and fall",
      duration: 3.6,
      loop: false,
      frames: 48,
      pose: RV,
      next: "idle",
    },
    purr360: {
      label: "Purr and turn",
      duration: 2.6,
      loop: false,
      frames: 40,
      pose: $q,
      next: "idle",
    },
    stretch: {
      label: "Stretch",
      duration: 2.8,
      loop: true,
      frames: 24,
      pose: MV,
    },
    meow: {
      label: "Meow",
      duration: 1.1,
      loop: false,
      frames: 28,
      pose: DA,
      next: "idle",
    },
    roll: {
      label: "Roll",
      duration: 0.64,
      loop: true,
      frames: 24,
      pose: Y,
    },
  };

  // 延迟查找物种动作。把原始采样函数作为第三个参数传入，避免覆盖后递归调用。
  const overrides = {};
  let animal = "cat";
  for (const q in clips) {
    const V = clips[q].pose;
    clips[q].pose = (r, g) => {
      const C = overrides[animal] && overrides[animal][q];
      return C ? C(r, g, V) : V(r, g);
    };
  }
  host.CatClips = {
    own: overrides,
    get animal() {
      return animal;
    },
    set animal(q) {
      animal = q;
    },
    tools: {
      sin: cycleSin,
      cos: cycleCos,
      clamp,
      mix,
      ss: smoothStep,
      frac: fraction,
      bump,
      win: timeWindow,
      clone,
      over: overlay,
      add: addPose,
      seq: sequence,
      DEG,
      TAU,
    },
    clips,
    scream,
    meowAt,
    MEOW: meowTiming,
    stretchAt,
    names: Object.keys(clips),
    strideLength: {
      walk: walkSettings.stride,
      run: runSettings.stride,
    },
  };
  typeof module !== "undefined" && (module.exports = host.CatClips);
})(typeof globalThis !== "undefined" ? globalThis : window);
