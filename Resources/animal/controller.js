// CatCursor contributors (MIT) · 详见项目根目录 LICENSE
// 运动控制器。接收指针事件，每帧推进状态、选择动作并平滑过渡。只返回姿态和位置，绘制交给 CatRig。
"use strict";
(function (host) {

  const load = typeof require !== "undefined" ? require : null;
  const Pose = host.CatPose || load("./pose.js");
  const getClips = () => host.CatClips || load("./clips.js");
  const getLibrary = () => host.CatClips || load("./clips.js");
  const { sin, cos, sqrt, abs, min, max, exp, PI, hypot, atan2, sign, floor } = Math;
  const IV = () => {
    let lq = host.CatRig;
    if (!lq && load)
      try {
        lq = load("./rig.js");
      } catch {}
    return (lq && lq.ELEVATION) || (22 * PI) / 180;
  };
  const TAU = PI * 2;
  const DV = sin(IV());
  const Fq = Math.pow(DV, 0.62);
  const clamp = (lq, _A, SA) => (lq < _A ? _A : lq > SA ? SA : lq);
  const Eq = (lq, _A, SA) => ((SA = clamp((SA - lq) / (_A - lq), 0, 1)), SA * SA * (3 - 2 * SA));
  const mix = (lq, _A, SA) => lq + (_A - lq) * SA;
  const fraction = (lq) => lq - floor(lq);
  const wrap = Pose.wrap;
  const cq = (lq, _A) => _A * Math.tanh(lq / _A);
  const defaultHeading = -PI / 4;
  const pawActions = {
    left: "pawLeft",
    right: "pawRight",
    both: "pawBoth",
  };
  const pawLegs = {
    left: ["legFL"],
    right: ["legFR"],
    both: ["legFL", "legFR"],
  };
  const legNames = ["legFL", "legFR", "legBL", "legBR"];

  // 跟随和动作响应参数。项目还会在 ../rig.js 的 DogRig 中处理目标位置。
  const tuning = {
    tow: 0.026,
    towMax: 34,
    back: 200,
    backLag: 0.06,
    lead: [0.045, 0.115],
    look: 0.12,
    turn: 21,
    turnMax: 17,
    dash: 0.3,
    jumpPx: 150,
    walkOn: 20,
    walkOff: 9,
    runOn: 185,
    runOff: 130,
    walkRate: 3.5,
    runRate: 4.6,
    stretch: [1.32, 1.8],
    ease: {
      walk: 2.4,
      run: 2.9,
    },
    stepAt: 9,
    stepMax: 17,
    settleAt: 2.2,
    sitAfter: 1,
    sleepAfter: 2.2,
    faceAfter: 0.5,
    wakePx: 5,
    runWakePx: 26,
    fastWake: 0.26,
    hard: {
      strokes: 4,
      within: 1,
      len: 55,
      speed: 1100,
      each: 420,
      even: 0.25,
    },
    soft: {
      strokes: 3,
      min: 0.45,
      within: 2.6,
      lenMin: 7,
      lenMax: 200,
      durMin: 0.06,
      dur: 0.36,
      speedMin: 40,
      speed: 1100,
      even: 0.3,
      grow: 1.5,
    },
    straight: 1.27,
    cooldown: 1.2,
    quiet: 0.35,
    roll: {
      rate: [1.15, 3],
      px: [250, 4500],
      quiet: 0.16,
      finish: 3.3,
      up: 0.9,
      demo: 1.6,
    },
    touchLift: 44,
    tapMs: 260,
    longPressMs: 480,
    slop: 10,
  };
  class Shake {
    constructor() {
      this.reset();
    }
    reset() {
      this.S = [];
      this.L = null;
      this.k = null;
    }
    add(_A, SA, ZA) {
      const oA = this.L;
      if (!oA)
        return (
          (this.L = {
            x: _A,
            y: SA,
            t: ZA,
          }),
          (this.k = {
            px: _A,
            py: SA,
            pt: ZA,
            ex: _A,
            ey: SA,
            et: ZA,
            path: 0,
            pathE: 0,
          }),
          false
        );
      const GA = hypot(_A - oA.x, SA - oA.y);
      const kA = this.k;
      if (GA < 2.5) return (hypot(kA.ex - kA.px, kA.ey - kA.py) < 4 && (kA.pt = ZA), false);
      this.L = {
        x: _A,
        y: SA,
        t: ZA,
      };
      kA.path += GA;
      const PA = kA.ex - kA.px;
      const Uq = kA.ey - kA.py;
      const pq = hypot(PA, Uq);
      if (pq < 4) return ((kA.ex = _A), (kA.ey = SA), (kA.et = ZA), (kA.pathE = kA.path), false);
      const Pq = ((_A - kA.ex) * PA + (SA - kA.ey) * Uq) / pq;
      return Pq >= 0
        ? ((kA.ex = _A), (kA.ey = SA), (kA.et = ZA), (kA.pathE = kA.path), false)
        : -Pq < max(5, 0.1 * pq)
          ? false
          : (this.S.push({
              len: pq,
              dur: max(0.004, (kA.et - kA.pt) / 1e3),
              path: kA.pathE,
              ux: PA / pq,
              uy: Uq / pq,
              t0: kA.pt,
              t: kA.et,
              mx: (kA.ex + kA.px) / 2,
              my: (kA.ey + kA.py) / 2,
            }),
            this.S.length > 24 && this.S.shift(),
            (this.k = {
              px: kA.ex,
              py: kA.ey,
              pt: kA.et,
              ex: _A,
              ey: SA,
              et: ZA,
              path: hypot(_A - kA.ex, SA - kA.ey),
              pathE: hypot(_A - kA.ex, SA - kA.ey),
            }),
            true);
    }
    chain(_A, SA) {
      const ZA = [];
      for (let oA = this.S.length - 1; oA >= 0; oA--) {
        const GA = this.S[oA];
        const kA = ZA[ZA.length - 1];
        if (
          GA.len < _A ||
          GA.dur > SA ||
          GA.path / GA.len > tuning.straight + (GA.len < 32 ? 4.5 : 1.5) / GA.len ||
          (kA && (GA.ux * kA.ux + GA.uy * kA.uy > -0.78 || kA.t0 - GA.t > 60))
        )
          break;
        ZA.push(GA);
      }
      return ZA;
    }
    read(_A) {
      const SA = tuning.hard;
      const ZA = tuning.soft;
      const oA = this.chain(ZA.lenMin, 0.6);
      const GA = this.k;
      const kA = oA.length && _A - oA[0].t < 420 ? oA : [];
      const PA = {
        kind: null,
        n: kA.length,
        x: 0,
        y: 0,
        len: 0,
      };
      if (!kA.length) return PA;
      const Uq = kA.slice(0, 2);
      for (const Bq of Uq)
        ((PA.x += Bq.mx / Uq.length), (PA.y += Bq.my / Uq.length), (PA.len = max(PA.len, Bq.len)));
      const pq = (Bq, $q) => Bq.reduce((xq, RA) => xq + $q(RA), 0);
      const Pq = (Bq) => min(...Bq.map(($q) => $q.len)) / max(...Bq.map(($q) => $q.len));
      if (kA.length >= SA.strokes) {
        const Bq = kA.slice(0, SA.strokes);
        const $q = pq(Bq, (RA) => RA.len);
        const xq = pq(Bq, (RA) => RA.dur);
        if (
          xq <= SA.within &&
          $q / Bq.length >= SA.len &&
          $q / xq >= SA.speed &&
          Bq.every((RA) => RA.len / RA.dur >= SA.each) &&
          Pq(Bq) >= SA.even
        )
          return ((PA.kind = "hard"), PA);
      }
      const wq = kA.filter(
        (Bq) => _A - Bq.t0 < ZA.within * 1e3 && Bq.len <= ZA.lenMax && Bq.dur >= ZA.durMin,
      );
      if (
        wq.length >= ZA.strokes &&
        wq.length === kA.slice(0, wq.length).length &&
        wq[wq.length - 1] === kA[wq.length - 1]
      ) {
        const Bq = pq(wq, (M) => M.len);
        const $q = pq(wq, (M) => M.dur);
        const xq = wq.length;
        const RA = (M) => pq(M, (_) => _.len) / pq(M, (_) => _.dur);
        const rV = wq.slice(0, ZA.strokes);
        const lV = hypot(rV[0].mx - rV[rV.length - 1].mx, rV[0].my - rV[rV.length - 1].my);
        const RV = max(0.03, (GA.et - GA.pt) / 1e3);
        const eV = hypot(GA.ex - GA.px, GA.ey - GA.py);
        const MV =
          RA(wq.slice(0, 2)) > ZA.grow * RA(wq.slice(2)) ||
          (eV > 0.6 * wq[0].len && eV / RV > (ZA.grow * 1.25 * Bq) / $q);
        (_A - wq[xq - 1].t0) / 1e3 >= ZA.min &&
          $q / xq <= ZA.dur &&
          Bq / $q >= ZA.speedMin &&
          Bq / $q < ZA.speed &&
          RA(wq.slice(0, 2)) < ZA.speed &&
          Pq(rV) >= ZA.even &&
          lV < (1.1 * Bq) / xq &&
          !MV &&
          (PA.kind = "soft");
      }
      return PA;
    }
  }
  const tV = {
    "root.yaw": 1,
    "root.roll": 1,
    "root.pitch": 1,
    "head.yaw": 1,
    "tail.phase": 1,
  };
  const fq = {
    "eyes.phase": 1,
    "fx.phase": 1,
    "spinner.phase": 1,
    "spinner.alpha": 1,
  };

  // 把嵌套姿态展开成通道列表，用于逐项计算动作过渡。
  const poseChannels = [];
  {
    const lq = Pose.rest();
    for (const _A in lq)
      for (const SA in lq[_A])
        fq[_A + "." + SA] || poseChannels.push([_A, SA, !!tV[_A + "." + SA]]);
  }
  const channelCount = poseChannels.length;
  const _q = (lq, _A) => {
    for (let SA = 0; SA < channelCount; SA++) _A[SA] = lq[poseChannels[SA][0]][poseChannels[SA][1]];
    return _A;
  };
  const iV = (lq, _A) => {
    const SA = min(1, _A / lq);
    const ZA = SA * SA * SA;
    const oA = ZA * SA;
    const GA = oA * SA;
    return [1 - 10 * ZA + 15 * oA - 6 * GA, (SA - 6 * ZA + 8 * oA - 3 * GA) * lq];
  };
  const Tq = (lq, _A) => {
    for (const SA of _A) lq[SA] = clamp(lq[SA], 0, 1);
  };

  // 预采样动作，寻找适合衔接的姿态和触及距离。
  function prepareClips() {
    const lq = getLibrary().clips;
    const _A = {
      C: lq,
    };
    const SA = (GA, kA, PA, Uq) => {
      let pq = kA;
      let Pq = 1e9;
      for (let wq = 0; wq <= 80; wq++) {
        const Bq = mix(kA, PA, wq / 80);
        const $q = lq[GA].pose(Bq);
        let xq = 0;
        for (const RA of ["pelvis", "chest", "head"])
          for (const rV of ["x", "y", "z"]) xq += ($q[RA][rV] - Uq[RA][rV]) ** 2;
        xq < Pq && ((Pq = xq), (pq = Bq));
      }
      return pq;
    };
    _A.sitAt = SA("lieDown", 0, 0.6, lq.sit.pose(0));
    const ZA = lq.idle.pose(0);
    _A.riseAt = 0.35;
    for (let GA = 0; GA <= 100; GA++)
      if (lq.wake.pose(GA / 100).pelvis.y > 0.8 * ZA.pelvis.y) {
        _A.riseAt = GA / 100;
        break;
      }
    _A.gait = {};
    for (const GA of ["walk", "run"]) {
      const PA = {
        stride: lq[GA].strideLength || (getLibrary().strideLength || {})[GA] || 60,
        mid: {},
        air: [],
        down: {},
      };
      for (const pq of legNames) PA.mid[pq] = [1e9, -1e9];
      const Uq = [];
      for (let pq = 0; pq < 72; pq++) {
        const Pq = lq[GA].pose(pq / 72);
        let wq = 1e9;
        for (const Bq of legNames)
          ((wq = min(wq, Pq[Bq].y)),
            (PA.mid[Bq][0] = min(PA.mid[Bq][0], Pq[Bq].z)),
            (PA.mid[Bq][1] = max(PA.mid[Bq][1], Pq[Bq].z)));
        Uq.push(wq > 0.4);
      }
      for (const pq of legNames) PA.mid[pq] = (PA.mid[pq][0] + PA.mid[pq][1]) / 2;
      for (let pq = 0; pq < 72; pq++) {
        if (!Uq[pq]) {
          PA.air.push(-1);
          continue;
        }
        let Pq = 0;
        let wq = 0;
        for (; Pq < 72 && Uq[(pq - Pq - 1 + 72) % 72];) Pq++;
        for (; wq < 72 && Uq[(pq + wq + 1) % 72];) wq++;
        PA.air.push((Pq + 0.5) / (Pq + wq + 1));
      }
      PA.airAt = (pq) => PA.air[floor(fraction(pq) * 72) % 72];
      _A.gait[GA] = PA;
    }
    const oA = lq.pawLeft;
    _A.hit = oA.hit || 0.4;
    _A.reach = ((oA.reach && oA.reach.z) || lq.pawLeft.pose(_A.hit).legFL.z) + 1.8;
    _A.spin =
      ((lq.loading.pose(0.02).spinner.phase - lq.loading.pose(0).spinner.phase + 1) % 1) /
      0.02 /
      lq.loading.duration;
    _A.spin0 = lq.loading.pose(0).spinner.phase;
    return _A;
  }
  function createController(options) {
    const settings = Object.assign(
      {
        x: 0,
        y: 0,
        scale: 1,
        reducedMotion: false,
        heading: defaultHeading,
      },
      options,
    );
    const prepared = prepareClips();
    const clips = prepared.C;
    const oA = prepared.reach;
    let scale = settings.scale;
    let reducedMotion = !!settings.reducedMotion;
    let width = 1 / 0;
    let height = 1 / 0;
    const pq = {
      state: new Set(),
      hit: new Set(),
      meow: new Set(),
    };
    const Pq = (i, I) => {
      for (const E of [...pq[i]]) E(I);
    };
    const wq = (i) => i / scale;
    const Bq = (i) => i / (scale * DV);
    const $q = (i) => i * scale;
    const xq = (i) => i * scale * DV;
    const RA = {
      x: settings.x,
      y: settings.y,
      t: null,
      hist: [],
      seen: false,
    };
    const rV = new Shake();
    let lV = 0;
    let RV = null;
    let eV = 0;
    let MV = 0;
    let M = 0;
    let _ = {
      n: 0,
      kind: null,
    };
    let hA = true;
    let d = -1e9;
    let DA = -1e9;
    let n = -1e9;
    let Y = null;
    let s = false;
    let t = {
      x: 0,
      z: 0,
    };
    let l = {
      x: 0,
      z: 0,
    };
    let q = settings.heading;
    let V = 0;
    let r = 0;
    let g = settings.heading;
    t.x = wq(RA.x) - oA * sin(q);
    t.z = Bq(RA.y) - oA * cos(q);
    let C = {
      x: wq(RA.x),
      z: Bq(RA.y),
    };
    let w = null;
    let L = 0;
    let P = false;
    let EA = 0;
    let Z = null;
    let IA = null;
    let zA = null;
    let rq = 0;
    let nA = "idle";
    let vA = 0;
    let WA = 0;
    let jq = 0;
    let YA = 0;
    let vq = 0;
    let hq = 0;
    let oq = 0;
    let XA = 0;
    let Sq = {
      x: RA.x,
      y: RA.y,
    };
    let FA = 0;
    let pA = {
      name: "idle",
      t: 0,
    };
    let mq = false;
    let qV = 0;
    let uq = 0;
    let yV = 0;
    let j = null;
    let xA = [];
    let eA = null;
    let yA = "idle";
    let tq = null;
    let mA = null;
    const bA = {
      d: 0,
      dir: 1,
      rate: 0,
      until: -1e9,
      demo: -1e9,
    };
    const Xq = new Float64Array(channelCount);
    const zq = new Float64Array(channelCount);
    const Nq = new Float64Array(channelCount);
    const Zq = new Float64Array(channelCount);
    const Aq = new Float64Array(channelCount);
    let dq = null;
    let Lq = 1 / 60;
    let nV = 0;
    let SV = 0;
    const EV = {
      vx: 0,
      vz: 0,
      tx: 0,
      tz: 0,
      ax: 0,
      az: 0,
    };
    const mV = {
      x: 0,
      v: 0,
    };
    const AV = {
      yaw: 0,
      ex: 0,
      ey: 0,
      w: 1,
    };
    const oV = {};
    let pV = null;
    const Rq = (i) => i === "spinFall" || i === "purr360";
    const BV = (i) => i === "sit" || i === "lieDown" || i === "sleep";
    function kV(i) {
      dq = {
        dur: i,
        t: 0,
        fresh: true,
      };
    }

    // 切换动作前处理转身角度，保持下一段动画的朝向连续。
    function switchAction(i, I, E) {
      if (Rq(pA.name) || pA.name === "lieDown") {
        const S = Xq[xV];
        q = wrap(q + S);
        g = wrap(g + S);
        zq[xV] -= S;
        Xq[xV] = 0;
        V = 0;
      }
      pA = {
        name: i,
        t: E || 0,
      };
      kV(I);
    }
    const xV = poseChannels.findIndex((i) => i[0] === "root" && i[1] === "yaw");

    // 接收画布坐标和毫秒时间戳，先把目标限制在窗口内。
    function pointerMove(i, I, E) {
      if (!isFinite(i) || !isFinite(I)) return;
      (E == null || !isFinite(E)) && (E = lV);
      i = clamp(i, 0, width);
      I = clamp(I, 0, height);
      const S = hypot(i - RA.x, I - RA.y);
      const U = RA.t == null ? 1e9 : E - RA.t;
      U < 0 && (E = RA.t);
      const m = S > tuning.jumpPx && (U > 70 || !RA.seen);
      RA.x = i;
      RA.y = I;
      RA.t = E;
      RA.seen = true;
      m && (kq(), rV.reset(), (RA.hist.length = 0));
      RA.hist.push({
        x: i,
        y: I,
        t: E,
      });
      RA.hist.length > 400 && RA.hist.splice(0, 200);
      IA && hypot(i - IA.px, I - IA.py) > 18 && (IA = null);
      !(m || IA) && rV.add(i, I, E) && nq(E);
    }
    function nq(i) {
      const I = (_ = rV.read(i));
      I.n >= 2 && (d = i);
      I.kind &&
        (pA.name === "spinFall" ||
          mA ||
          !hA ||
          i < DA ||
          (I.kind === "soft" && (s || i < n || pA.name === "purr360")) ||
          ((Y = I.kind === "hard" ? "spinFall" : "purr360"), (hA = false)));
    }
    function kq() {
      const i = hypot(wq(RA.x) - t.x, Bq(RA.y) - t.z) - oA;
      w = {
        v: 0,
        max: clamp(i / tuning.dash, 500, 9e3),
      };
    }
    function scroll(i, I, E) {
      const S = abs(I) >= abs(i) ? +I : +i;
      !S ||
        !isFinite(S) ||
        ((bA.d += clamp(S, -600, 600)),
        (bA.dir = sign(S)),
        (bA.until = max(
          bA.until,
          (E != null && isFinite(E) ? min(E, lV + 100) : lV) + tuning.roll.quiet * 1e3,
        )));
    }
    function pointerLeave() {
      rV.reset();
      _ = {
        n: 0,
        kind: null,
      };
      RA.seen = false;
    }
    function press(i, I, E, S) {
      pawActions[i] || (i = "left");
      isFinite(I) && isFinite(E) && I != null && E != null && pointerMove(I, E, S);
      IA = null;
      zA = null;
      XA = 0;
      Sq.x = RA.x;
      Sq.y = RA.y;
      FA = 0;
      if (!(pA.name === "spinFall" || (mA && mA.on))) {
        if (eA) {
          eA.push(i);
          eA.length > 3 && eA.shift();
          return;
        }
        if (w) {
          y(true);
          eA = [i];
          return;
        }
        F(i);
      }
    }
    function y(i) {
      const I = pA.name;
      const E = (S) => {
        switchAction("idle", S);
        nA = "idle";
        WA = 0;
      };
      I === "sit" ||
      I === "loading" ||
      I === "roll" ||
      (I === "lieDown" && pA.t < prepared.sitAt + 0.12)
        ? E(0.17)
        : I === "purr360"
          ? E(0.14)
          : I === "lieDown" || I === "sleep"
            ? (switchAction("wake", I === "sleep" ? 0.05 : 0.12),
              (pA.full = !i),
              i && !reducedMotion && (hq = 1))
            : I === "wake" &&
              i &&
              pA.full &&
              (pA.t > prepared.riseAt ? E(0.16) : (pA.full = false));
    }
    function F(i) {
      pA.name === "purr360" && switchAction("idle", 0.12);
      (BV(pA.name) || pA.name === "wake" || pA.name === "loading" || pA.name === "roll") &&
        (switchAction("idle", 0.13), (WA = 0), (nA = "idle"));
      if (!j) {
        j = {
          side: i,
          t: 0,
          hit: false,
        };
        xA = [];
        return;
      }
      xA.length < 3 ? xA.push(i) : (xA[2] = i);
    }
    function meow(i) {
      if (pA.name === "spinFall") return;
      i = i == null || !isFinite(i) ? 1 : clamp(+i, 0, 1);
      XA = 0;
      FA = 0;
      Sq.x = RA.x;
      Sq.y = RA.y;
      Pq("meow", {
        loud: i,
      });
      (pA.name === "lieDown" || pA.name === "sleep" || pA.name === "wake") &&
        (switchAction("idle", 0.16), (WA = 0), (nA = "idle"));
      if (!tq) {
        tq = {
          t: 0,
          clock: 0,
          loud: i,
          to: i,
        };
        return;
      }
      const I = getClips().MEOW;
      const E = getClips().meowAt;
      tq.to = i;
      if (tq.t > I.down) {
        const S = E(tq.t);
        let U = 0.05;
        let m = I.up;
        for (let D = 0; D < 12; D++) {
          const u = (U + m) / 2;
          E(u) < S ? (U = u) : (m = u);
        }
        tq.t = U;
      } else tq.t > I.up && (tq.t = I.up);
    }
    function grab(i) {
      if (pA.name === "spinFall") return false;
      i = i || {};
      IA = null;
      Z = null;
      zA = null;
      eA = null;
      j = null;
      xA = [];
      FA = 0;
      pA.name !== "idle" && (switchAction("idle", 0.16), (WA = 0), (nA = "idle"));
      const I = mA;
      mA = {
        on: true,
        g: I ? I.g : 0,
        h: i.height || 0,
        dy: i.dy || 0,
        off: I ? I.off : 0,
        t: I ? I.t : 0,
        until: i.until || 1 / 0,
        x: 0,
        z: 0,
        c: 0,
        s: 0,
      };
      return true;
    }
    function drop() {
      mA && (mA.on = false);
    }
    function trigger(i) {
      mA && mA.until < 1 / 0 && drop();
      if (!clips[i]) return;
      IA = null;
      w = null;
      Z = null;
      zA = null;
      const I = () => {
        XA = 0;
        Sq.x = RA.x;
        Sq.y = RA.y;
        FA = 24;
      };
      const E = Object.keys(pawActions).find((S) => pawActions[S] === i);
      if (E) {
        pA.name !== "spinFall" && (F(E), (XA = 0));
        return;
      }
      j = null;
      xA = [];
      eA = null;
      if (Rq(i)) {
        Y = i;
        hA = false;
        I();
        return;
      }
      if (i === "meow") {
        meow(1);
        return;
      }
      if (i === "stretch") {
        I();
        grab({
          until: lV + 2400,
        });
        return;
      }
      if (i === "roll") {
        bA.dir = 1;
        bA.rate = 1800;
        bA.demo = lV + tuning.roll.demo * 1e3;
        bA.until = bA.demo;
        I();
        return;
      }
      if (i === "loading") {
        qV = lV + 4e3;
        I();
        return;
      }
      if (i === "walk" || i === "run") {
        const S = i === "run" && !reducedMotion;
        const U = S ? 135 : 46;
        const m = S ? 340 : 105;
        const D = isFinite(width) ? wq(width / 2) - t.x : 1;
        const u = isFinite(height) ? Bq(height / 2) - t.z : 0;
        const k = D * cos(q) - u * sin(q) >= 0 ? 1 : -1;
        y(true);
        if (pA.name === "spinFall") return;
        IA = {
          t: 0,
          dur: (TAU * U) / m,
          r: U,
          s: k,
          yaw: q,
          x: wq(RA.x),
          z: Bq(RA.y),
          px: RA.x,
          py: RA.y,
        };
        I();
        return;
      }
      I();
      if (BV(i)) {
        if (abs(wrap(c() - q)) > 0.05 || pA.name === "spinFall") {
          pA.name !== "idle" && (switchAction("idle", 0.16), (WA = 0));
          nA = "idle";
          zA = i;
          return;
        }
        e(i);
      } else
        i === "idle"
          ? (switchAction("idle", 0.16), (WA = 0), (nA = "idle"))
          : (switchAction(i, 0.32), (pA.full = true));
    }
    function e(i) {
      zA = null;
      XA = i === "sleep" ? tuning.sleepAfter : tuning.sitAfter;
      switchAction(i, i === "lieDown" ? 0.16 : 0.32);
    }
    function a() {
      const i = RA.hist;
      if (i.length < 2)
        return {
          x: 0,
          y: 0,
        };
      const I = max(lV, i[i.length - 1].t);
      const E = I - 50;
      let S = i.length - 1;
      for (; S > 0 && i[S].t > E;) S--;
      let U = i[S];
      if (U.t < E && S + 1 < i.length) {
        const D = i[S + 1];
        const u = clamp((E - U.t) / max(1, D.t - U.t), 0, 1);
        U =
          D.t - U.t > 120
            ? D
            : {
                x: mix(U.x, D.x, u),
                y: mix(U.y, D.y, u),
              };
      }
      const m = i[i.length - 1];
      return {
        x: (m.x - U.x) / 0.05,
        y: (m.y - U.y) / 0.05,
      };
    }
    function c() {
      const i = wrap(q);
      const I = -1.35;
      const E = -0.5;
      const S = (D) => {
        const u = $q(wq(RA.x) - oA * sin(D));
        const k = xq(Bq(RA.y) - oA * cos(D));
        return (
          0.06 * max(0, 20 - u / scale, u / scale - (width / scale - 20)) +
          (k > 60 * scale && k < height ? 0 : 50)
        );
      };
      if (i > I && i < E && !S(i)) return i;
      let U = null;
      let m = 1e9;
      for (let D = -20; D <= 20; D++) {
        const u = (D * PI) / 20;
        const k = abs(wrap(u - i)) + 3 * abs(wrap(u - clamp(u, I + 0.25, E - 0.25))) + S(u);
        k < m && ((m = k), (U = u));
      }
      return U;
    }
    function h(i, I, E) {
      let S = I.x - t.x;
      let U = I.z - t.z;
      let m = hypot(S, U) || 1e-6;
      const D = hypot(E.x, E.z * Fq);
      !P && L > 7 && D > 110 && !eV && !Z && (P = true);
      P && (D < 70 || eV || S * E.x + U * E.z > 0.3 * oA * hypot(E.x, E.z)) && (P = false);
      const u = mix(tuning.lead[0], tuning.lead[1], Eq(150, 420, D)) * (1 - eV);
      let k = E.x * u;
      let f = E.z * u;
      const v = hypot(k, f);
      const BA = 1.6 * oA;
      v > BA && ((k *= BA / v), (f *= BA / v));
      const uA = S + k;
      const AA = U + f;
      Z
        ? (g = wrap(g + clamp(wrap(Z.to - g), -Z.w * i, Z.w * i)))
        : P
          ? (g = atan2(E.x, E.z))
          : eV < 0.3 && hypot(uA, AA) > mix(0.45, 0.2, Eq(150, 420, D)) * oA && (g = atan2(uA, AA));
      let N = wrap(g - q);
      abs(N) > 2.6 && !r && (r = sin(q) > 0 ? -1 : 1);
      abs(N) > 2.4 && r && sign(N) !== r ? (N += TAU * r) : (r = abs(N) > 0.6 ? sign(N) : 0);
      const O = tuning.turn;
      const H = O * O * N - 2 * O * V;
      V = clamp(V + H * i, -tuning.turnMax, tuning.turnMax);
      q = wrap(q + V * i);
      const aA = t.x;
      const MA = t.z;
      if (Z) {
        const x = I.x - oA * sin(q) - t.x;
        const gA = I.z - oA * cos(q) - t.z;
        const TA = min(1, (700 * i) / (hypot(x, gA) || 1));
        t.x += x * TA;
        t.z += gA * TA;
      } else if (m > oA) {
        let x = m - oA;
        let gA;
        w
          ? ((w.max = max(w.max, x / 0.35)),
            (w.v = min(w.v + (w.max / 0.07) * i, w.max, x / 0.055 + 40)),
            (gA = max(0, x - w.v * i)),
            gA < 5 && (w = null))
          : (gA = min(x * exp(-i / tuning.tow), tuning.towMax));
        t.x += (S / m) * (x - gA);
        t.z += (U / m) * (x - gA);
      } else w = null;
      if (!Z && !w) {
        S = I.x - t.x;
        U = I.z - t.z;
        m = hypot(S, U) || 1e-6;
        const x = sin(q);
        const gA = cos(q);
        const TA = m < 0.45 * oA ? 1 : Eq(-0.1, 0.7, (S * x + U * gA) / m);
        const NA = S - oA * x;
        const Cq = U - oA * gA;
        const K = hypot(NA, Cq);
        const sA =
          tuning.back *
          (K / (hypot(NA, Cq * Fq) || 1)) *
          TA *
          (1 - 0.92 * Eq(260, 700, D)) *
          (m < oA + 0.5 ? 1 : 0.4) *
          (P ? 0.15 : 1);
        const dA = Eq(4, 13, L) * (1 - Eq(95, 125, D));
        const $ = E.x * x + E.z * gA;
        const KA =
          (1 - 0.85 * dA * Eq(4, 25, -$)) * min(K * (1 - exp(-i / tuning.backLag)), sA * i);
        K > 1e-6 && ((t.x += (NA / K) * KA), (t.z += (Cq / K) * KA));
        if ($ < -4) {
          L = min(60, L - $ * i * hypot(x, gA * Fq));
          const Dq = E.x * gA - E.z * x;
          (abs(Dq) > 0.3 * D ? L < 10 : !EA) &&
            (EA = abs(Dq) > 0.3 * D ? (Dq > 0 ? -1 : 1) : x > 0 ? 1 : -1);
          const bq = min(5.5 * dA * -$, 430) * i;
          t.x += gA * bq * EA;
          t.z -= x * bq * EA;
        } else ((L = max(0, L - 40 * i - max(0, $) * i)), L || (EA = 0));
      }
      l.x = (t.x - aA) / i;
      l.z = (t.z - MA) / i;
    }
    function p(i) {
      let I = 0;
      let E = 1e9;
      const S = cos(q);
      const U = sin(q);
      for (let m = 0; m < 24; m++) {
        const D = clips[i].pose(m / 24);
        let u = 0;
        for (const k of legNames) {
          const f = oV[k];
          if (!f) return 0;
          const v = f.x - t.x;
          const BA = f.z - t.z;
          const uA = v * U + BA * S;
          u += (uA - D[k].z) ** 2 + 2 * (f.y - D[k].y) ** 2;
        }
        u < E && ((E = u), (I = m / 24));
      }
      return I;
    }

    // 每帧传入间隔秒数和当前毫秒时间。单次最多推进 50 毫秒，防止长时间暂停后跳跃。
    function update(i, I) {
      i = clamp(+i || 0, 0, 0.05);
      lV = I != null && isFinite(I) ? I : lV + i * 1e3;
      if (i < 1e-4) {
        if (pV) return pV;
        i = 1e-4;
      }
      const E = a();
      const S = hypot(E.x, E.y);
      const U = hypot(RA.x - Sq.x, RA.y - Sq.y);
      XA += i;
      const m = max(
        FA,
        pA.name === "sleep" || pA.name === "lieDown" ? tuning.wakePx : BV(pA.name) ? 3.5 : 2.5,
      );
      const D = U > m;
      _.n &&
        lV - d > tuning.quiet * 1e3 &&
        (_ = {
          n: 0,
          kind: null,
        });
      lV - d > tuning.quiet * 1e3 && lV > DA && !Rq(pA.name) && ((hA = true), (s = false));
      mA && ((XA = 0), lV > mA.until && drop());
      if (Y) {
        const CA = Y;
        Y = null;
        (CA === "purr360" && pA.name === "spinFall") ||
          ((j = null),
          (xA = []),
          (eA = null),
          (Z = null),
          (IA = null),
          (w = null),
          switchAction(CA, 0.1),
          (pA.hx = eV > 0 ? MV : C.x),
          (pA.hz = eV > 0 ? M : C.z),
          (pA.len = wq(_.len || 40)),
          CA === "purr360" && ((hA = true), (pA.far = 0)),
          (s = true));
      }
      i > 0 &&
        (bA.rate += ((lV < bA.demo ? 1800 : abs(bA.d) / i) - bA.rate) * (1 - exp(-i / 0.14)));
      bA.d = 0;
      const u = lV < bA.until;
      if (u && pA.name !== "roll" && pA.name !== "spinFall" && !j && !eA && !mA) {
        IA = null;
        Z = null;
        zA = null;
        switchAction("roll", 0.15);
        pA.v = 0;
        pA.sum = 0;
        const CA = ((65 * PI) / 180) * (sin(q) > 0 ? 1 : -1);
        !w &&
          rq < tuning.walkOn &&
          (Z = {
            to: CA,
            w: 260 / oA,
          });
      }
      const k = pA;
      const f = clips[k.name];
      const v = reducedMotion && Rq(k.name) ? 1.5 : f.duration;
      if (k.name === "spinFall")
        ((k.t += i / v),
          (XA = 0),
          (Sq.x = RA.x),
          (Sq.y = RA.y),
          k.t >= 1 &&
            (switchAction("idle", 0.12),
            (nA = "idle"),
            (WA = 0),
            (DA = lV + tuning.cooldown * 1e3),
            (hA = false),
            hypot(wq(RA.x) - t.x, Bq(RA.y) - t.z) > oA + 30 && kq()));
      else if (k.name === "purr360") {
        k.t += i / v;
        XA = 0;
        Sq.x = RA.x;
        Sq.y = RA.y;
        k.far = hypot(wq(RA.x) - k.hx, Bq(RA.y) - k.hz) > max(80, k.len * 1.2) ? k.far + i : 0;
        const CA = k.far > 0.14;
        (k.t >= 1 || CA) &&
          (switchAction("idle", CA ? 0.14 : 0.1),
          (nA = "idle"),
          (WA = 0),
          (n = lV + tuning.cooldown * 1e3));
      } else if (k.name === "wake") {
        const CA = !k.full;
        k.t += i / (CA ? tuning.fastWake / prepared.riseAt : f.duration);
        k.full && (U > max(tuning.runWakePx, FA) || (S > 260 && U > FA + 8)) && y(true);
        (CA ? k.t >= prepared.riseAt : k.t >= 1) &&
          (switchAction("idle", CA ? 0.18 : 0.05),
          (nA = "idle"),
          (WA = 0),
          (XA = 0),
          (Sq.x = RA.x),
          (Sq.y = RA.y),
          (FA = 0));
      } else if (BV(k.name))
        ((k.t += i / f.duration),
          D || (mq && !j)
            ? y(U > tuning.runWakePx || S > 260 || mq)
            : k.name === "lieDown" && k.t >= 1
              ? switchAction("sleep", 0.05)
              : k.name === "sit" &&
                XA > tuning.sleepAfter &&
                switchAction("lieDown", 0.12, prepared.sitAt));
      else if (k.name === "loading") k.t += i / f.duration;
      else if (k.name === "roll") {
        const CA = tuning.roll;
        XA = 0;
        const sq = u
          ? bA.dir * mix(CA.rate[0], CA.rate[1], Eq(CA.px[0], CA.px[1], bA.rate))
          : (sign(k.v) || 1) * max(abs(k.v), CA.finish);
        k.v += (sq - k.v) * (1 - exp(-i / 0.07));
        const Vq = k.t - CA.up;
        k.t += k.v * i;
        k.sum += abs(k.v) * i;
        const Mq = k.t - CA.up;
        const Jq = floor(Vq) !== floor(Mq) || reducedMotion;
        !u &&
          Jq &&
          (k.sum > 0.6 || reducedMotion) &&
          ((k.t = reducedMotion ? k.t : CA.up),
          switchAction("idle", 0.26),
          (nA = "idle"),
          (WA = 0),
          (Sq.x = RA.x),
          (Sq.y = RA.y),
          (FA = 0));
      }
      const BA = XA;
      D &&
        pA.name !== "wake" &&
        ((XA = 0), (Sq.x = RA.x), (Sq.y = RA.y), (FA = 0), Z && U > 0 && (Z = null));
      (j || w || IA) && (XA = min(XA, 0.05));
      const uA = mq || lV < qV;
      const AA = !mA && _.n >= 2 && !Rq(pA.name) && !IA;
      mA && (mA.off += ((mA.on ? mA.dy : 0) - mA.off) * (1 - exp(-i / 0.06)));
      const N = wq(RA.x);
      const O = Bq(RA.y + (mA ? mA.off : 0));
      let H = {
        x: E.x / scale,
        z: E.y / (scale * DV),
      };
      let aA = {
        x: N,
        z: O,
      };
      if (AA) {
        const CA = wq(_.x);
        const sq = Bq(_.y);
        eV < 0.02 && ((MV = CA), (M = sq));
        MV += (CA - MV) * (1 - exp(-i / 0.1));
        M += (sq - M) * (1 - exp(-i / 0.1));
        hypot(N - MV, O - M) > wq(_.len) * 1.25 + 40 &&
          (_ = {
            n: 0,
            kind: null,
          });
      }
      eV += ((AA ? 1 : 0) - eV) * (1 - exp(-i / 0.05));
      eV < 0.003 && (eV = 0);
      eV &&
        ((aA.x = mix(aA.x, MV, eV)), (aA.z = mix(aA.z, M, eV)), (H.x *= 1 - eV), (H.z *= 1 - eV));
      pA.name === "purr360" && ((aA.x = pA.hx), (aA.z = pA.hz), (H.x = H.z = 0));
      if (IA) {
        IA.t += i;
        const CA = min(1, IA.t / IA.dur);
        const sq = (CA - (sin(TAU * CA) / TAU) * 0.35) * TAU;
        const Vq = IA;
        const Mq = Vq.x + Vq.s * Vq.r * cos(Vq.yaw);
        const Jq = Vq.z - Vq.s * Vq.r * sin(Vq.yaw);
        const sV = Vq.yaw - (Vq.s * PI) / 2;
        const CV = sV + Vq.s * sq;
        const cV = {
          x: Mq + Vq.r * sin(CV),
          z: Jq + Vq.r * cos(CV),
        };
        H = {
          x: (cV.x - C.x) / i,
          z: (cV.z - C.z) / i,
        };
        aA = cV;
        CA >= 1 && (IA = null);
      }
      zA && (D || pA.name !== "idle") && (zA = null);
      if (zA && !Z && hypot(N - t.x - oA * sin(q), O - t.z - oA * cos(q)) < 6) {
        const CA = c();
        abs(wrap(CA - q)) > 0.05
          ? (Z = {
              to: CA,
              w: 150 / oA,
            })
          : e(zA);
      }
      const MA = pA.name === "idle" && !mA && !j && !w && !eV && nA === "idle" && !zA;
      if (MA && !Z && !Rq(pA.name) && XA > (uA ? 0.2 : tuning.faceAfter)) {
        const CA = c();
        abs(wrap(CA - q)) > 0.25 &&
          (Z = {
            to: CA,
            w: 95 / oA,
          });
      }
      MA &&
        !Z &&
        tq &&
        tq.t < 0.5 &&
        cos(q) < 0.45 &&
        (Z = {
          to: c(),
          w: 330 / oA,
        });
      Z && (abs(wrap(Z.to - q)) < 0.03 || j) && (Z = null);
      pA.name === "spinFall" &&
        pA.t > 0.05 &&
        pA.t < 0.4 &&
        ((q = wrap(
          q + wrap(defaultHeading - q) * min(1, i / (0.4 - pA.t) / clips.spinFall.duration),
        )),
        (g = q));
      if (pA.name !== "spinFall" && !BV(pA.name) && !(pA.name === "wake" && pA.full)) {
        const CA = max(1, Math.ceil(i / 0.006));
        const sq = i / CA;
        let Vq = 0;
        let Mq = 0;
        for (let Jq = 1; Jq <= CA; Jq++)
          (h(
            sq,
            {
              x: mix(C.x, aA.x, Jq / CA),
              z: mix(C.z, aA.z, Jq / CA),
            },
            H,
          ),
            (Vq += l.x / CA),
            (Mq += l.z / CA));
        l.x = Vq;
        l.z = Mq;
      } else ((l.x = l.z = 0), (V *= exp(-i / 0.05)));
      C = aA;
      const x = cos(q);
      const gA = sin(q);
      const TA = hypot(gA, x * 0.72);
      const NA = l.x * gA + l.z * x;
      const Cq = hypot(l.x, l.z);
      rq += (hypot(NA, 0.45 * (l.x * x - l.z * gA)) - rq) * (1 - exp(-i / 0.045));
      if (eA) {
        const CA = hypot(N - t.x, O - t.z) - oA;
        const sq = w ? CA / max(w.v, 1) : 0;
        if (!w || sq < 0.07) {
          const Vq = eA;
          eA = null;
          for (const Mq of Vq) F(Mq);
        }
      }
      const K = rq * TA;
      if (pA.name === "idle") {
        const CA = nA;
        mA && nA === "run" && (nA = "walk");
        jq = K < tuning.walkOff ? jq + i : 0;
        reducedMotion
          ? (nA = K > tuning.walkOn ? "walk" : jq > 0.05 ? "idle" : nA)
          : nA === "run"
            ? K < tuning.runOff && (nA = K < tuning.walkOn ? "idle" : "walk")
            : K > tuning.runOn && !mA && (YA += i) > 0.07 * (1 - Eq(190, 290, K))
              ? (nA = "run")
              : nA === "walk"
                ? jq > 0.05 && (nA = "idle")
                : K > tuning.walkOn && !Z && (nA = "walk");
        K <= tuning.runOn && (YA = 0);
        nA !== CA &&
          (nA === "idle" ? ((WA = 0), kV(0.17)) : ((vA = p(nA)), kV(CA === "idle" ? 0.13 : 0.11)));
        nA === "idle" && (WA += i / clips.idle.duration);
      }
      let sA = 1;
      vq = 0;
      let dA = 0;
      if (pA.name === "idle" && nA !== "idle") {
        const CA = prepared.gait[nA];
        const sq = nA === "walk" ? tuning.walkRate : tuning.runRate;
        const Vq = mix(tuning.stretch[0], tuning.stretch[1], x ** 4);
        sA = clamp(rq / (CA.stride * tuning.ease[nA]), 1, Vq);
        let Mq = (abs(NA) > 0.4 * Cq ? NA : 0) / (CA.stride * sA);
        const Jq = sq * 1.02;
        vq = nA === "run" || reducedMotion ? Eq(1, 1.25, abs(Mq) / Jq) : 0;
        if (nA === "run" && vq > 0) {
          const sV = clamp(abs(Mq) / Jq, 1, 4);
          const CV = CA.airAt(vA);
          Mq = sign(Mq) * (CV >= 0 ? mix(Jq, 2.7, Eq(1, 2, sV)) : Jq * mix(1, 1.45, Eq(1, 2, sV)));
          dA = CV >= 0 ? sin(PI * CV) * 9 * Eq(1, 2.4, sV) : 0;
        } else Mq = clamp(Mq, -Jq, Jq);
        nA === "run" && abs(Mq) < 1.6 && (Mq = Mq < -0.3 ? Mq : 1.6);
        vA = fraction(vA + Mq * i);
      }
      oq += (dA - oq) * (1 - exp(-i / 0.03));
      pA.name === "idle" &&
        !j &&
        !eA &&
        !w &&
        !IA &&
        !Z &&
        !eV &&
        nA === "idle" &&
        !zA &&
        (MA || reducedMotion) &&
        (uA
          ? XA > 0.22 && switchAction("loading", 0.3)
          : XA > tuning.sitAfter && switchAction("sit", 0.34));
      if (pA.name === "loading") {
        if (D) (switchAction("idle", 0.16), (nA = "idle"), (WA = 0));
        else if (!uA) {
          const CA = pA.t;
          switchAction("sit", 0.2, CA % 1);
          XA = max(XA, tuning.sitAfter);
        }
      }
      let $;
      const KA = pA.name;
      if (KA === "idle") {
        if (nA === "idle") $ = clips.idle.pose(reducedMotion ? 0 : fraction(WA));
        else if (reducedMotion && vq > 0) $ = clips.idle.pose(0);
        else if ((($ = clips[nA].pose(vA)), sA > 1))
          for (const CA of legNames)
            $[CA].z = prepared.gait[nA].mid[CA] + ($[CA].z - prepared.gait[nA].mid[CA]) * sA;
      } else
        reducedMotion && KA === "roll"
          ? ($ = clips.roll.pose(0.86))
          : reducedMotion && Rq(KA)
            ? (($ = clips[KA].pose(KA === "spinFall" ? 0.74 : 0.5)),
              KA === "purr360" && ($.root.yaw = 0))
            : ($ = clips[KA].pose(clips[KA].loop ? fraction(pA.t) : min(1, pA.t), q));
      j && R($, i);
      if (mA) {
        const CA = !w && hypot(N - t.x, O - t.z) < oA + 34;
        mA.t += i;
        mA.g += ((mA.on && CA && KA === "idle" ? 1 : 0) - mA.g) * (1 - exp(-i / 0.075));
        if (KA === "spinFall" || (!mA.on && mA.g < 0.01)) mA = null;
        else {
          const sq = getClips().stretchAt(
            reducedMotion ? 0 : fraction(mA.t / clips.stretch.duration),
            mA.h,
          );
          const Vq = mA.g;
          for (const [Mq, Jq] of [
            ["pelvis", 0.85],
            ["chest", 0.9],
            ["head", 0.9],
            ["earL", 1],
            ["earR", 1],
            ["tail", 0.9],
          ])
            for (const sV in $[Mq]) $[Mq][sV] = mix($[Mq][sV], sq[Mq][sV], Vq * Jq);
          for (const Mq of ["legBL", "legBR"]) $[Mq].z += -5 * Vq;
          for (const Mq of ["legFL", "legFR"])
            for (const Jq in $[Mq]) $[Mq][Jq] = mix($[Mq][Jq], sq[Mq][Jq], Vq);
        }
      }
      tq &&
        ((tq.t += i / clips.meow.duration),
        (tq.clock += i),
        (tq.loud += (tq.to - tq.loud) * (1 - exp(-i / 0.05))),
        (XA = min(XA, 0.1)),
        tq.t >= 1 || KA === "spinFall"
          ? (tq = null)
          : getClips().scream($, getClips().meowAt(tq.t), tq.loud, reducedMotion ? 0 : tq.clock));
      const Dq = j ? pawLegs[j.side] : mA && mA.g > 0.02 ? pawLegs.both : [];
      _q($, Nq);
      if (dq) {
        if (dq.fresh) {
          dq.fresh = false;
          for (let Vq = 0; Vq < channelCount; Vq++) {
            let Mq = Xq[Vq] - Nq[Vq];
            let Jq = Xq[Vq] - zq[Vq];
            poseChannels[Vq][2] && ((Mq = wrap(Mq)), (Jq = wrap(Jq)));
            Jq /= Lq;
            const sV = (3 * abs(Mq)) / dq.dur;
            Zq[Vq] = Mq;
            Aq[Vq] = Jq * Mq > 0 ? sign(Jq) * min(abs(Jq), sV * 0.5) : sign(Jq) * min(abs(Jq), sV);
          }
        }
        dq.t += i;
        const CA = iV(dq.dur, dq.t);
        const sq = iV(dq.dur * 1.6, dq.t);
        for (let Vq = 0; Vq < channelCount; Vq++) {
          const Mq = poseChannels[Vq][0] === "tail" ? sq : CA;
          Nq[Vq] += Zq[Vq] * Mq[0] + Aq[Vq] * Mq[1];
        }
        for (let Vq = 0; Vq < channelCount; Vq++)
          $[poseChannels[Vq][0]][poseChannels[Vq][1]] = Nq[Vq];
        Tq($.fx, ["zzz", "hearts", "stars", "impactL", "impactR", "purr", "meow", "loud"]);
        Tq($.eyes, ["open", "happy", "dizzy"]);
        for (const Vq of legNames)
          (($[Vq].curl = clamp($[Vq].curl, 0, 1)), $.root.roll || ($[Vq].y = max($[Vq].y, 0)));
        dq.t >= dq.dur * 1.6 && (dq = null);
      }
      zq.set(Xq);
      Xq.set(Nq);
      Lq = i;
      nV = {
        sleep: 1,
        spinFall: 1,
        purr360: 1,
      }[KA]
        ? $.fx.phase
        : fraction(nV + i * 0.35);
      $.fx.phase = nV;
      KA === "spinFall" ? (SV = $.eyes.phase) : ($.eyes.phase = SV);
      yV += ((uA ? 1 : 0) - yV) * (1 - exp(-i / 0.06));
      yV < 0.004 ? ((yV = 0), (uq = 0)) : (uq += i * prepared.spin);
      $.spinner.alpha = min(1, yV * 1.02);
      $.spinner.phase = fraction(prepared.spin0 + uq);
      iA($, i, H, N, O, S);
      hq = max(0, hq - i / 0.3);
      const QV = reducedMotion ? 0 : 4.5 * Eq(9, 15, abs(V)) * (KA === "idle" ? 1 : 0);
      const hV = reducedMotion ? 0 : oq + 11 * sin(PI * hq) + QV;
      hV > 0 &&
        (($.root.y += hV), ($.shadow.scale *= 1 - 0.012 * hV), ($.shadow.alpha *= 1 - 0.015 * hV));
      W($, i, KA, Dq, hV);
      $.root.yaw += q;
      const Yq =
        KA === "spinFall"
          ? KA
          : j
            ? pawActions[j.side]
            : mA && mA.on
              ? "stretch"
              : tq
                ? "meow"
                : KA === "purr360" || KA === "roll"
                  ? KA
                  : uA
                    ? "loading"
                    : KA === "idle"
                      ? Z
                        ? "walk"
                        : nA
                      : KA;
      pV = {
        pose: $,
        x: $q(t.x),
        y: xq(t.z),
        scale,
        state: Yq,
        hotspot: {
          x: RA.x,
          y: RA.y,
        },
        grip:
          mA && mA.g > 0.02
            ? {
                x: $q(mA.x),
                y: xq(mA.z),
                g: mA.g,
                on: mA.on,
              }
            : null,
        away: hypot($q(t.x + oA * sin(q)) - RA.x, xq(t.z + oA * cos(q)) - RA.y),
      };
      if (Yq !== yA) {
        const CA = yA;
        yA = Yq;
        Pq("state", {
          state: Yq,
          prev: CA,
        });
      }
      j &&
        j.now &&
        ((j.now = false),
        Pq("hit", {
          side: j.side,
          x: RA.x,
          y: RA.y,
        }));
      return pV;
    }
    function R(i, I) {
      const E = () => pawActions[j.side];
      const S = xA.length ? 1.7 : 1;
      j.t += (I / clips[E()].duration) * (j.t < prepared.hit ? S : S * 1.25);
      j.t >= prepared.hit && !j.hit && ((j.hit = true), (j.now = true), (j.hx = C.x), (j.hz = C.z));
      xA.length &&
        j.hit &&
        !j.now &&
        j.t > prepared.hit + 0.08 &&
        ((j = {
          side: xA.shift(),
          t: 0.1,
          hit: false,
          chained: true,
        }),
        kV(0.07));
      if (j.t >= 1) {
        j = null;
        XA = 0;
        return;
      }
      const U = clips[E()];
      const m = U.pose(j.t, q);
      const D = U.pose(0, q);
      const u = pawLegs[j.side];
      const k = nA === "idle" ? 0 : 1;
      j.mv = j.mv == null ? k : j.mv + (k - j.mv) * (1 - exp(-I / 0.05));
      const f = (j.chained ? 1 : Eq(0, 0.1, j.t)) * (1 - Eq(0.76, 1, j.t));
      const v = j.mv;
      for (const BA in m) {
        if (BA === "spinner" || BA === "shadow") continue;
        if (u.includes(BA)) {
          for (const AA in m[BA]) i[BA][AA] = mix(i[BA][AA], m[BA][AA], f);
          continue;
        }
        const uA =
          BA === "fx"
            ? 1
            : legNames.includes(BA)
              ? 1 - v
              : BA === "pelvis"
                ? 1 - 0.55 * v
                : BA === "root"
                  ? 1 - 0.6 * v
                  : BA === "chest"
                    ? 1 - 0.3 * v
                    : 1 - 0.15 * v;
        for (const AA in m[BA])
          (BA === "fx" && AA === "phase") || (i[BA][AA] += (m[BA][AA] - D[BA][AA]) * uA);
      }
    }
    function iA(i, I, E, S, U, m) {
      const D = pA.name;
      const u = D === "idle" && !reducedMotion;
      const k = EV;
      AV.w += ((u ? 1 : D === "sit" || D === "loading" ? 0.25 : 0) - AV.w) * (1 - exp(-I / 0.09));
      const f = I / 4;
      for (let sA = 0; sA < 4; sA++)
        ((k.vx += (l.x - k.vx) * (1 - exp(-f / 0.03))),
          (k.vz += (l.z - k.vz) * (1 - exp(-f / 0.03))),
          (k.ax += ((k.vx - k.tx) * 300 - k.ax * 17) * f),
          (k.az += ((k.vz - k.tz) * 300 - k.az * 17) * f),
          (k.tx += k.ax * f),
          (k.tz += k.az * f),
          (mV.v += ((clamp(V, -9, 9) * 0.075 - mV.x) * 210 - mV.v * 13) * f),
          (mV.x += mV.v * f));
      if (reducedMotion) return;
      const v = cos(q);
      const BA = sin(q);
      const uA = k.tx - k.vx;
      const AA = k.tz - k.vz;
      const N = AV.w;
      const O = cq((uA * BA + AA * v) * 0.02, 6) * N;
      const H = cq((uA * v - AA * BA) * 0.016, 4) * N;
      i.pelvis.z += O * 0.4;
      i.chest.z += O * 0.8;
      i.head.z += O * 1.35;
      i.head.y -= abs(O) * 0.3;
      i.chest.y -= abs(O) * 0.15;
      i.head.pitch += O * 0.022;
      i.pelvis.x += H * 0.3;
      i.chest.x += H * 0.6;
      i.head.x += H * 1.1;
      i.head.roll -= H * 0.02;
      i.earL.pitch += max(0, -O) * 0.02;
      i.earR.pitch += max(0, -O) * 0.02;
      const aA = cq(mV.x, 0.75) * N;
      i.tail.side -= aA * 0.6;
      i.tail.curlSide -= aA * 1.5;
      i.tail.curlUp += cq(O * 0.05, 0.3);
      const MA = S + E.x * tuning.look - t.x;
      const x = U + E.z * tuning.look - t.z;
      const gA = hypot(MA, x);
      let TA = 0;
      let NA = 0;
      let Cq = 0;
      if (u && gA > 0.5 * oA) {
        const sA = wrap(atan2(MA, x) - q);
        TA = clamp(sA, -0.85, 0.85) * (abs(sA) > 2.6 ? 0.3 : 1);
        NA = clamp(sA * 1.4, -1, 1);
        Cq = -clamp((oA - gA) / oA, 0, 0.6) + 0.35 * (j ? 1 : 0) * -1;
      }
      const K = 1 - exp(-I / 0.055);
      AV.yaw += (TA * 0.8 - AV.yaw) * K;
      AV.ex += (NA - AV.ex) * K;
      AV.ey += (Cq - AV.ey) * K;
      i.head.yaw += AV.yaw * N;
      i.head.roll -= AV.yaw * 0.12 * N;
      i.eyes.lookX = clamp(i.eyes.lookX + AV.ex * N, -1, 1);
      i.eyes.lookY = clamp(i.eyes.lookY + AV.ey * N, -1, 1);
    }
    function W(i, I, E, S, U) {
      const m = q + i.root.yaw;
      const D = cos(m);
      const u = sin(m);
      const k = t.x + i.root.x;
      const f = t.z + i.root.z;
      const v = E === "idle" || E === "sit" || E === "loading";
      const BA = U > 1.2 || !v;
      const uA = legNames.filter((TA) => oV[TA] && oV[TA].step);
      const AA = rq < 14 && abs(V) < 0.6;
      const N = hypot(l.x, l.z * Fq) + abs(V) * 20;
      const O = clamp(0.17 - N * 2e-4, 0.09, 0.17);
      const H = [];
      for (const TA of legNames) {
        const NA = i[TA];
        const Cq = k + NA.x * D + NA.z * u;
        const K = f - NA.x * u + NA.z * D;
        const sA =
          oV[TA] ||
          (oV[TA] = {
            x: Cq,
            z: K,
            y: NA.y,
            rx: 0,
            rz: 0,
            h: 0,
            step: null,
            down: true,
          });
        sA.bx = Cq;
        sA.bz = K;
        sA.curl = NA.curl;
        sA.by = NA.y;
        if (BA || NA.y > 0.9 || S.includes(TA)) {
          sA.step = null;
          sA.down = false;
          const $ = exp(-I / (S.includes(TA) ? 0.03 : BA ? 0.05 : 0.04));
          sA.rx *= $;
          sA.rz *= $;
          sA.h *= $;
        } else if (sA.step) {
          const $ = sA.step;
          $.u = min(1, $.u + I / $.dur);
          const KA = Eq(0, 1, $.u);
          const Dq = $.tx == null ? 1 : 1 - Eq(0.35, 0.7, $.u);
          const bq = Cq + clamp(l.x * $.dur * 0.6, -14, 14);
          const QV = K + clamp(l.z * $.dur * 0.6, -14, 14);
          $.tx = Dq === 1 ? bq : mix($.tx, bq, Dq);
          $.tz = Dq === 1 ? QV : mix($.tz, QV, Dq);
          sA.rx = mix($.x, $.tx, KA) - Cq;
          sA.rz = mix($.z, $.tz, KA) - K;
          sA.h = $.h * sin(PI * $.u);
          sA.curl = max(sA.curl, 0.5 * sin(PI * $.u));
          $.u >= 1 && ((sA.step = null), (sA.down = true), (sA.h = 0));
        } else {
          sA.down ? ((sA.rx = sA.x - Cq), (sA.rz = sA.z - K)) : (sA.down = true);
          sA.h *= exp(-I / 0.03);
          if (vq > 0 && nA !== "idle") {
            const $ = exp((-I / 0.05) * vq);
            sA.rx *= $;
            sA.rz *= $;
          }
          H.push([hypot(sA.rx, sA.rz * Fq), TA, sA]);
        }
      }
      H.sort((TA, NA) => NA[0] - TA[0]);
      const aA = {
        legFL: "legFR",
        legFR: "legFL",
        legBL: "legBR",
        legBR: "legBL",
      };
      const MA = AA && nA === "idle" ? tuning.settleAt : tuning.stepAt;
      const x = tuning.stepMax * (nA === "run" ? 1.4 : 1);
      let gA = uA.length;
      for (const [TA, NA, Cq] of H)
        (TA > x || (TA > MA && gA < 2 && !oV[aA[NA]].step)) &&
          ((Cq.step = {
            u: 0,
            dur: TA > x ? O * 0.75 : O,
            x: Cq.x,
            z: Cq.z,
            h: clamp(3 + TA * 0.35, 3, 9),
          }),
          gA++);
      for (const TA of legNames) {
        const NA = oV[TA];
        const Cq = i[TA];
        let K = NA.bx + NA.rx;
        let sA = NA.bz + NA.rz;
        let dA = 0;
        if (mA && !j && S.includes(TA)) {
          const Dq = cos(q);
          const bq = sin(q);
          const QV = mA.g;
          let hV = C.x - (t.x + oA * bq);
          let Yq = C.z - (t.z + oA * Dq);
          const CA = hypot(hV, Yq);
          const sq = 26;
          CA > sq && ((hV *= sq / CA), (Yq *= sq / CA));
          mA.x = t.x + oA * bq + hV;
          mA.z = t.z + oA * Dq + Yq;
          K += hV * QV;
          sA += Yq * QV;
          i.chest.x += (hV * Dq - Yq * bq) * 0.15 * QV;
          i.chest.z += (hV * bq + Yq * Dq) * 0.15 * QV;
        } else if (S.includes(TA)) {
          const Dq = clips[pawActions[j.side]];
          const bq = Dq.pose(prepared.hit, q)[TA];
          const QV = {
            x: S.length > 1 ? 0 : bq.x,
            z: bq.z,
          };
          const hV = 0.25 / S.length;
          const Yq = Eq(0.12, prepared.hit, j.t) * (1 - Eq(0.56, 0.86, j.t));
          const CA = cos(q);
          const sq = sin(q);
          const Vq = QV.z + 1.8;
          const Mq = j.hit ? j.hx : C.x;
          const Jq = j.hit ? j.hz : C.z;
          let sV = Mq - (t.x + QV.x * CA + Vq * sq);
          let CV = Jq - (t.z - QV.x * sq + Vq * CA);
          const cV = hypot(sV, CV);
          const UV = 26;
          cV > UV && ((sV *= UV / cV), (CV *= UV / cV));
          j.cx = sV * Yq;
          j.cz = CV * Yq;
          K += j.cx;
          sA += j.cz;
          dA = 0;
          i.chest.x += (j.cx * CA - j.cz * sq) * hV;
          i.chest.z += (j.cx * sq + j.cz * CA) * hV;
          NA.lx = K;
          NA.lz = sA;
          NA.wasHit = true;
        } else NA.wasHit && (NA.wasHit = false);
        NA.x = K;
        NA.z = sA;
        NA.y = Cq.y + NA.h + dA;
        const $ = K - k;
        const KA = sA - f;
        Cq.x = $ * D - KA * u;
        Cq.z = $ * u + KA * D;
        Cq.y = NA.y;
        Cq.curl = NA.curl;
      }
    }
    const b = {
      pointerMove,
      press,
      scroll,
      meow,
      grab,
      drop,
      trigger,
      update,
      pointerLeave,
      setLoading(i) {
        mq = !!i;
        i || (qV = 0);
      },
      setBounds(i, I) {
        width = i > 0 ? i : 1 / 0;
        height = I > 0 ? I : 1 / 0;
        const E = clamp(RA.x, 0, width);
        const S = clamp(RA.y, 0, height);
        (E !== RA.x || S !== RA.y) &&
          ((RA.x = E), (RA.y = S), (RA.hist.length = 0), rV.reset(), kq());
      },
      setScale(i) {
        if (!(i > 0) || i === scale) return;
        const I = wq(RA.x);
        const E = Bq(RA.y);
        scale = i;
        const S = wq(RA.x) - I;
        const U = Bq(RA.y) - E;
        t.x += S;
        t.z += U;
        C.x += S;
        C.z += U;
        MV += S;
        M += U;
        pA.hx != null && ((pA.hx += S), (pA.hz += U));
        mA && ((mA.x += S), (mA.z += U));
        IA && ((IA.x += S), (IA.z += U));
        j && j.hx != null && ((j.hx += S), (j.hz += U));
        for (const m in oV) {
          const D = oV[m];
          D.x += S;
          D.z += U;
          D.step &&
            ((D.step.x += S),
            (D.step.z += U),
            D.step.tx != null && ((D.step.tx += S), (D.step.tz += U)));
        }
      },
      setReducedMotion(i) {
        reducedMotion !== !!i && ((reducedMotion = !!i), kV(0.15));
      },
      on(i, I) {
        return pq[i] ? (pq[i].add(I), () => pq[i].delete(I)) : () => {};
      },
      attach: qA,
      get state() {
        return yA;
      },
      _: {
        TUNE: tuning,
        facts: prepared,
        get feet() {
          return oV;
        },
        get root() {
          return t;
        },
        get yaw() {
          return q;
        },
        get gait() {
          return nA;
        },
        get hold() {
          return eV;
        },
        get speed() {
          return rq;
        },
      },
    };
    _q(clips.idle.pose(0), Xq);
    zq.set(Xq);
    return b;
    function qA(i, I) {
      const E = i || window;
      const S = E.document || E.ownerDocument || E;
      const U = [];
      const m = Object.assign(
        {
          touchLift: tuning.touchLift,
        },
        I,
      );
      const D = (x, gA, TA, NA) => {
        x.addEventListener(gA, TA, NA);
        U.push(() => x.removeEventListener(gA, TA, NA));
      };
      const u = (x) => (x.timeStamp > 0 ? x.timeStamp : performance.now());
      const k = new Map();
      let f = null;
      let v = null;
      let BA = 0;
      let uA = -1e9;
      const AA = (x, gA, TA) => {
        TA - uA < 60 || ((uA = TA), press("right", x, gA, TA));
      };
      const N = (x, gA) => {
        const TA = x.getCoalescedEvents ? x.getCoalescedEvents() : null;
        if (TA && TA.length) for (const NA of TA) gA(NA);
        else gA(x);
      };
      D(
        E,
        "pointermove",
        (x) => {
          if (x.pointerType !== "touch") {
            N(x, (TA) => pointerMove(TA.clientX, TA.clientY, u(TA)));
            return;
          }
          const gA = k.get(x.pointerId);
          if (gA) {
            if (v) {
              const TA = gA.x - x.clientX;
              const NA = gA.y - x.clientY;
              gA.x = x.clientX;
              gA.y = x.clientY;
              !v.moved && hypot(gA.x - gA.x0, gA.y - gA.y0) > tuning.slop && (v.moved = true);
              v.moved && scroll(TA, NA, u(x));
              return;
            }
            gA === f &&
              ((gA.x = x.clientX),
              (gA.y = x.clientY),
              !gA.drag &&
                hypot(gA.x - gA.x0, gA.y - gA.y0) > tuning.slop &&
                ((gA.drag = true), clearTimeout(BA)),
              gA.drag && N(x, (TA) => pointerMove(TA.clientX, TA.clientY - m.touchLift, u(TA))));
          }
        },
        {
          passive: true,
        },
      );
      D(E, "pointerdown", (x) => {
        if (x.pointerType !== "touch") {
          x.button === 2 || (x.button === 0 && x.ctrlKey)
            ? AA(x.clientX, x.clientY, u(x))
            : x.button === 1
              ? press("both", x.clientX, x.clientY, u(x))
              : x.button === 0 && press("left", x.clientX, x.clientY, u(x));
          return;
        }
        const gA = {
          x0: x.clientX,
          y0: x.clientY,
          x: x.clientX,
          y: x.clientY,
          t: u(x),
          drag: false,
          done: false,
        };
        k.set(x.pointerId, gA);
        clearTimeout(BA);
        k.size === 1
          ? ((f = gA),
            (BA = setTimeout(() => {
              f !== gA ||
                gA.drag ||
                (pointerMove(gA.x, gA.y - m.touchLift, performance.now()),
                (BA = setTimeout(() => {
                  f === gA &&
                    !gA.drag &&
                    !gA.done &&
                    ((gA.done = true), AA(gA.x, gA.y - m.touchLift, performance.now()));
                }, tuning.longPressMs - 160)));
            }, 160)))
          : k.size === 2 && f && !f.drag && !f.done && gA.t - f.t < 300
            ? ((f.done = gA.done = true),
              (v = {
                x: f.x,
                y: f.y,
                moved: false,
              }))
            : k.size === 3 && v && !v.moved && (v.three = true);
      });
      D(S, "keydown", (x) => {
        const gA =
          /Volume(Up|Down|Mute)$/.exec(x.key || "") || /Volume(Up|Down|Mute)$/.exec(x.code || "");
        gA && meow(gA[1] === "Up" ? 1 : 0);
      });
      D(E, "mousedown", (x) => {
        x.button === 1 && x.preventDefault();
      });
      D(E, "pointerup", (x) => {
        const gA = k.get(x.pointerId);
        if (gA) {
          k.delete(x.pointerId);
          if (v) {
            v.moved ||
              ((v.moved = true), v.three ? press("both", v.x, v.y, u(x)) : AA(v.x, v.y, u(x)));
            k.size || (v = f = null);
            return;
          }
          gA === f &&
            (clearTimeout(BA),
            (f = null),
            !gA.drag &&
              !gA.done &&
              u(x) - gA.t < tuning.longPressMs &&
              press("left", gA.x, gA.y, u(x)));
        }
      });
      D(E, "pointercancel", (x) => {
        k.delete(x.pointerId) && (clearTimeout(BA), (f = v = null));
        pointerLeave();
      });
      D(
        E,
        "wheel",
        (x) => {
          if (x.ctrlKey) return;
          const gA = x.deltaMode === 1 ? 16 : x.deltaMode === 2 ? 800 : 1;
          scroll(x.deltaX * gA, x.deltaY * gA, u(x));
        },
        {
          passive: true,
        },
      );
      const O = () => (S.defaultView || window).scrollY || 0;
      let H = O();
      let aA = -1e9;
      D(
        S,
        "scroll",
        (x) => {
          const gA = O();
          const TA = u(x);
          const NA = gA - H;
          const Cq = TA - aA < 150;
          H = gA;
          aA = TA;
          Cq && scroll(0, NA, TA);
        },
        {
          passive: true,
        },
      );
      D(E, "contextmenu", (x) => {
        x.preventDefault();
      });
      D(S.documentElement || S, "pointerleave", (x) => {
        x.pointerType !== "touch" && pointerLeave();
      });
      const MA = S.defaultView || window;
      D(MA, "blur", () => {
        k.clear();
        f = v = null;
        clearTimeout(BA);
        pointerLeave();
      });
      D(S, "visibilitychange", () => {
        S.hidden && (k.clear(), (f = v = null), clearTimeout(BA), pointerLeave());
      });
      return () => {
        clearTimeout(BA);
        U.forEach((x) => x());
      };
    }
  }
  const api = {
    create: createController,
    Shake,
    TUNE: tuning,
  };
  host.CatController = api;
  typeof module !== "undefined" && (module.exports = api);
})(typeof globalThis !== "undefined" ? globalThis : window);
