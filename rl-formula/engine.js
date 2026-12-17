/* AI 포뮬러 타임어택: 서킷 + 차 물리 + 신경망 + 진화
 * 브라우저(<script src>)와 Node(require) 양쪽에서 돌아갑니다.
 *
 * 앞 게임(스피드러너)과 다른 점
 * - 위치·속도·방향이 연속값이라 상태가 무한히 많아요. Q표를 만들 수 없죠.
 * - 그래서 '센서 → 신경망 → 핸들·페달'로 운전하는 정책을 쓰고,
 *   그 신경망의 가중치를 진화(복제 + 돌연변이)로 찾아요.
 * - 모든 경우를 다 따질 수도 없어서 이론상 최적을 아무도 몰라요.
 */
(function (root) {
  'use strict';

  // 서킷 중심선 조종점 (월드 1000 × 600). 시계 반대 방향으로 한 바퀴.
  const POINTS = [
    [200, 530], [420, 534], [640, 530], [800, 522], [890, 482], [918, 405],
    [880, 338], [790, 318], [715, 280], [700, 210], [745, 155], [840, 140],
    [928, 102], [895, 34], [760, 34], [600, 52], [470, 58], [360, 70],
    [300, 118], [330, 190], [420, 222], [478, 280], [455, 352], [370, 388],
    [262, 362], [200, 300], [140, 250], [80, 290], [66, 400], [100, 488],
  ];
  const WORLD_W = 1000, WORLD_H = 600;
  const HALF_W = 24;          // 트랙 반폭
  const DT = 1 / 60;          // 1프레임 = 1/60초
  const VMAX = 430;           // 최고 속도 (월드 단위/초)
  const ACC = 300;            // 가속
  const BRAKE = 620;          // 감속
  const GRIP = 560;           // 버틸 수 있는 옆 방향 가속도 → 빠를수록 크게 돌아야 함
  const OMEGA_MAX = 3.4;      // 저속에서 최대 회전 속도 (rad/s)
  const COAST = 40;           // 페달을 안 밟으면 천천히 줄어드는 속도
  const MAX_FRAMES = 60 * 60; // 60초 안에 못 돌면 실격
  const STALL = 90;           // 1.5초 동안 앞으로 못 나가면 실격
  const RAYS = [-1.4, -0.75, -0.35, 0, 0.35, 0.75, 1.4]; // 센서 각도 (rad)
  const RAY_MAX = 260;
  const KMH = 0.78;           // 화면 표시용: 월드 속도 → km/h

  // ---------- 서킷 만들기 ----------
  function catmull(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return [0, 1].map(i => 0.5 * ((2 * p1[i]) + (-p0[i] + p2[i]) * t +
      (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3));
  }

  function makeTrack(points) {
    // 1) 부드러운 곡선으로 촘촘히 샘플링
    const raw = [];
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const p0 = points[(i - 1 + n) % n], p1 = points[i], p2 = points[(i + 1) % n], p3 = points[(i + 2) % n];
      for (let k = 0; k < 40; k++) raw.push(catmull(p0, p1, p2, p3, k / 40));
    }
    // 2) 같은 간격(4 단위)으로 다시 뽑기
    const STEP = 4, pts = [];
    let acc = 0;
    pts.push(raw[0]);
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      let seg = Math.hypot(b[0] - a[0], b[1] - a[1]), t0 = 0;
      while (acc + seg * (1 - t0) >= STEP) {
        const need = STEP - acc;
        t0 += need / seg;
        pts.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
        acc = 0;
      }
      acc += seg * (1 - t0);
    }
    if (Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) < STEP * 0.6) pts.pop();
    const N = pts.length;
    const length = N * STEP;
    const tan = pts.map((p, i) => {
      const a = pts[(i - 1 + N) % N], b = pts[(i + 1) % N];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    });
    const curv = pts.map((p, i) => {
      const a = tan[(i - 3 + N) % N], b = tan[(i + 3) % N];
      return Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) / (6 * STEP);
    });

    // 3) 격자(셀 4단위)에 '트랙 안쪽까지 남은 거리' 지도를 만든다 → 센서와 충돌에 사용
    const CELL = 4, GW = WORLD_W / CELL, GH = WORLD_H / CELL;
    const near = new Float32Array(GW * GH).fill(1e9); // 중심선까지 거리
    const nearIdx = new Int32Array(GW * GH).fill(-1);
    for (let i = 0; i < N; i++) {
      const [px, py] = pts[i];
      const r = Math.ceil((HALF_W + 8) / CELL);
      const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
        const d = Math.hypot((x + 0.5) * CELL - px, (y + 0.5) * CELL - py);
        const k = y * GW + x;
        if (d < near[k]) { near[k] = d; nearIdx[k] = i; }
      }
    }
    const inside = new Uint8Array(GW * GH);
    for (let k = 0; k < inside.length; k++) inside[k] = near[k] <= HALF_W ? 1 : 0;
    // 안쪽 칸에서 가장 가까운 바깥 칸까지 거리 (2패스 체임퍼 변환)
    const df = new Float32Array(GW * GH);
    for (let k = 0; k < df.length; k++) df[k] = inside[k] ? 1e9 : 0;
    const D1 = CELL, D2 = CELL * Math.SQRT2;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const k = y * GW + x; if (!df[k]) continue;
      let v = df[k];
      if (x > 0) v = Math.min(v, df[k - 1] + D1);
      if (y > 0) v = Math.min(v, df[k - GW] + D1);
      if (x > 0 && y > 0) v = Math.min(v, df[k - GW - 1] + D2);
      if (x < GW - 1 && y > 0) v = Math.min(v, df[k - GW + 1] + D2);
      df[k] = v;
    }
    for (let y = GH - 1; y >= 0; y--) for (let x = GW - 1; x >= 0; x--) {
      const k = y * GW + x; if (!df[k]) continue;
      let v = df[k];
      if (x < GW - 1) v = Math.min(v, df[k + 1] + D1);
      if (y < GH - 1) v = Math.min(v, df[k + GW] + D1);
      if (x < GW - 1 && y < GH - 1) v = Math.min(v, df[k + GW + 1] + D2);
      if (x > 0 && y < GH - 1) v = Math.min(v, df[k + GW - 1] + D2);
      df[k] = v;
    }
    const cellOf = (x, y) => {
      const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      return (gx < 0 || gy < 0 || gx >= GW || gy >= GH) ? -1 : gy * GW + gx;
    };
    const onTrack = (x, y) => { const k = cellOf(x, y); return k >= 0 && inside[k] === 1; };
    const edgeDist = (x, y) => { const k = cellOf(x, y); return k < 0 ? 0 : df[k]; };

    // 센서: 차에서 각 방향으로 벽까지 거리
    function ray(x, y, ang) {
      const c = Math.cos(ang), s = Math.sin(ang);
      let t = 0;
      while (t < RAY_MAX) {
        const d = edgeDist(x + c * t, y + s * t);
        if (d <= 0) return t;
        t += Math.max(d - CELL, 2);
      }
      return RAY_MAX;
    }

    // 3개 구간 (F1 섹터처럼)
    const sectors = [0, Math.round(N / 3), Math.round(2 * N / 3)];

    return { pts, tan, curv, N, length, STEP, HALF_W, onTrack, edgeDist, ray, nearIdx, cellOf, sectors };
  }

  // ---------- 차 ----------
  function newCar(track) {
    const [x, y] = track.pts[0], [tx, ty] = track.tan[0];
    return {
      x, y, th: Math.atan2(ty, tx), v: 0,
      idx: 0, prog: 0, best: 0, lastGain: 0,
      frames: 0, alive: true, finished: false, result: null,
      steer: 0, pedal: 0,
    };
  }

  // 한 프레임 진행 (steer, pedal은 -1..1)
  function stepCar(track, car, steer, pedal) {
    steer = Math.max(-1, Math.min(1, steer));
    pedal = Math.max(-1, Math.min(1, pedal));
    car.steer = steer; car.pedal = pedal;
    let v = car.v;
    if (pedal > 0) v += pedal * ACC * (1 - v / VMAX) * DT;
    else v += pedal * BRAKE * DT;
    v -= COAST * DT;
    if (v < 0) v = 0;
    // 빠를수록 덜 꺾인다 (옆 방향 가속도 ≤ GRIP)
    const omega = steer * Math.min(OMEGA_MAX, GRIP / Math.max(v, 1));
    car.th += omega * DT;
    car.x += Math.cos(car.th) * v * DT;
    car.y += Math.sin(car.th) * v * DT;
    car.v = v;
    car.frames++;

    if (!track.onTrack(car.x, car.y)) { car.alive = false; car.result = 'crash'; return; }

    // 진행도: 중심선 위 가장 가까운 점이 몇 칸 앞으로 갔나
    const k = track.cellOf(car.x, car.y);
    const ni = track.nearIdx[k];
    let d = ni - car.idx;
    if (d > track.N / 2) d -= track.N;
    if (d < -track.N / 2) d += track.N;
    if (Math.abs(d) < 40) { car.idx = ni; car.prog += d; }
    if (car.prog > car.best) { car.best = car.prog; car.lastGain = car.frames; }

    if (car.prog >= track.N) { car.alive = false; car.finished = true; car.result = 'finish'; return; }
    if (!car.human && (car.frames - car.lastGain > STALL || car.prog < car.best - 30)) { car.alive = false; car.result = 'stall'; return; }
    if (car.frames >= MAX_FRAMES) { car.alive = false; car.result = 'timeout'; }
  }

  // ---------- 신경망 ----------
  const NIN = RAYS.length + 1, NH = 10, NOUT = 2;
  const NPARAM = (NIN + 1) * NH + (NH + 1) * NOUT;

  function sense(track, car, out) {
    for (let i = 0; i < RAYS.length; i++) out[i] = track.ray(car.x, car.y, car.th + RAYS[i]) / RAY_MAX;
    out[RAYS.length] = car.v / VMAX;
    return out;
  }
  const hid = new Float32Array(NH);
  function think(w, inp) {
    let p = 0;
    for (let h = 0; h < NH; h++) {
      let s = w[p++];
      for (let i = 0; i < NIN; i++) s += w[p++] * inp[i];
      hid[h] = Math.tanh(s);
    }
    const out = [0, 0];
    for (let o = 0; o < NOUT; o++) {
      let s = w[p++];
      for (let h = 0; h < NH; h++) s += w[p++] * hid[h];
      out[o] = Math.tanh(s);
    }
    return out; // [핸들, 페달]
  }

  // 결정론적 난수 (같은 씨앗이면 같은 결과)
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function gauss(r) {
    let u = 0, v = 0;
    while (!u) u = r();
    v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // 점수: 완주 못 하면 간 거리(0~1), 완주하면 1 + 빨리 들어올수록 더
  function fitness(car, track) {
    if (car.finished) return 2 + (MAX_FRAMES - car.frames) / MAX_FRAMES * 4;
    return Math.max(0, car.best) / track.N;
  }

  // ---------- 진화 ----------
  function makeEvolution(track, opt) {
    const r = rng(opt.seed || 12345);
    const ev = {
      size: opt.size || 50, sigma: opt.sigma || 0.25, elite: opt.elite || 8,
      gen: 0, pop: [], bestLap: null, history: [],
    };
    const randomBrain = () => Float32Array.from({ length: NPARAM }, () => gauss(r) * 0.6);
    ev.reset = function () {
      ev.gen = 0; ev.bestLap = null; ev.history = [];
      ev.pop = Array.from({ length: ev.size }, randomBrain);
      ev.champion = null;
    };

    // 이번 세대 경주 준비 (화면에서 한 프레임씩 돌리기 위해)
    ev.startHeat = function () {
      const inp = new Float32Array(NIN);
      const heat = {
        cars: ev.pop.map(w => ({ w, car: newCar(track), trace: [] })),
        alive: ev.pop.length, frames: 0,
      };
      heat.tick = function () {
        for (const c of heat.cars) {
          if (!c.car.alive) continue;
          const [s, p] = think(c.w, sense(track, c.car, inp));
          stepCar(track, c.car, s, p);
          c.trace.push(c.car.x, c.car.y, c.car.th, c.car.v, s, p, c.car.prog);
          if (!c.car.alive) heat.alive--;
        }
        heat.frames++;
        return heat.alive > 0;
      };
      return heat;
    };

    // 경주 결과로 다음 세대 만들기
    ev.finishHeat = function (heat) {
      const scored = heat.cars.map(c => ({ ...c, fit: fitness(c.car, track) }))
        .sort((a, b) => b.fit - a.fit);
      ev.gen++;
      const top = scored[0];
      const finishers = scored.filter(c => c.car.finished).length;
      let record = false;
      if (top.car.finished && (!ev.bestLap || top.car.frames < ev.bestLap.frames)) {
        ev.bestLap = { frames: top.car.frames, trace: Float32Array.from(top.trace), gen: ev.gen, w: Float32Array.from(top.w) };
        record = true;
      }
      ev.history.push({ gen: ev.gen, best: top.car.finished ? top.car.frames : null, finishers, prog: top.car.best / track.N });
      ev.champion = top;
      // 상위 elite대는 그대로, 나머지는 상위권을 골라 섞고 돌연변이
      const parents = scored.slice(0, ev.elite).map(c => c.w);
      const next = parents.map(w => Float32Array.from(w));
      while (next.length < ev.size) {
        const a = parents[Math.floor(Math.pow(r(), 1.6) * parents.length)];
        const b = parents[Math.floor(r() * parents.length)];
        const child = new Float32Array(NPARAM);
        const big = r() < 0.15; // 가끔 크게 변이 → 새로운 운전 스타일 시도
        for (let i = 0; i < NPARAM; i++) {
          child[i] = (r() < 0.5 ? a[i] : b[i]) + (r() < 0.3 ? gauss(r) * ev.sigma * (big ? 3 : 1) : 0);
        }
        next.push(child);
      }
      ev.pop = next;
      return { record, finishers, top };
    };

    // 화면 없이 한 세대를 끝까지
    ev.runGeneration = function () {
      const heat = ev.startHeat();
      while (heat.tick());
      return ev.finishHeat(heat);
    };

    ev.reset();
    return ev;
  }

  const TRACE = 7; // trace 한 프레임에 들어가는 값 개수: x, y, th, v, steer, pedal, prog(진행 칸 수)
  const api = {
    POINTS, WORLD_W, WORLD_H, HALF_W, DT, VMAX, MAX_FRAMES, RAYS, RAY_MAX, KMH, TRACE, NPARAM,
    makeTrack, newCar, stepCar, sense, think, makeEvolution,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Formula = api;
})(this);
