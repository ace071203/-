/* AI 포뮬러 타임어택: 서킷 + 차 물리 + 신경망 + 진화
 * 브라우저(<script src>)와 Node(require) 양쪽에서 돌아갑니다.
 *
 * 단위: 1 = 1미터, 속도는 m/s. 화면에 보일 때만 km/h(×3.6)로 바꿔요.
 *
 * 앞 게임(스피드러너)과 다른 점
 * - 위치·속도·방향이 연속값이라 상태가 무한히 많아요. Q표를 만들 수 없죠.
 * - 그래서 '센서 → 신경망 → 핸들·페달'로 운전하는 정책을 쓰고,
 *   그 신경망의 가중치를 진화(복제 + 돌연변이)로 찾아요.
 * - 모든 경우를 다 따질 수도 없어서 이론상 최적을 아무도 몰라요.
 */
(function (root) {
  'use strict';

  // 서킷 중심선 조종점 (월드 1500m × 900m). 메인 스트레이트에서 오른쪽으로 출발.
  const POINTS = [
    [220, 830], [600, 836], [1000, 830], [1250, 815], [1380, 770], [1420, 680],
    [1380, 600], [1290, 570], [1180, 590], [1080, 560], [1030, 480], [1080, 400],
    [1200, 370], [1340, 330], [1420, 250], [1400, 140], [1300, 90], [1100, 80],
    [800, 90], [520, 80], [360, 110], [300, 180], [360, 250], [500, 280],
    [620, 340], [650, 440], [580, 520], [460, 520], [400, 440], [300, 380],
    [190, 420], [120, 520], [110, 660], [150, 780],
  ];
  const WORLD_W = 1500, WORLD_H = 900;
  const HALF_W = 13;          // 아스팔트 반폭 (트랙 폭 26m)
  const GRASS_W = 10;         // 아스팔트 바깥 잔디 폭. 그 끝에 벽
  const WALL_D = HALF_W + GRASS_W; // 중심선에서 벽까지
  const CAR_R = 3.5;          // 차 중심이 벽에서 이만큼은 떨어져 있어야 함
  const GRASS_GRIP = 0.4;     // 잔디에선 그립이 40%만 남음
  const GRASS_DRAG = 14;      // 잔디에선 추가로 감속 (m/s²)
  const DT = 1 / 60;          // 1프레임 = 1/60초
  const VMAX = 106;           // 가속 공식의 기준 속도 (m/s). 아래 COAST 저항과 만나는 약 334 km/h가 실제 한계
  const ACC = 20;             // 가속 (정지 상태에서 약 2G, 빠를수록 줄어듦)
  const BRAKE = 45;           // 브레이크 (약 4.5G)
  const GRIP = 35;            // 버틸 수 있는 옆 방향 가속도 (약 3.5G) → 빠를수록 크게 돌아야 함
  const OMEGA_MAX = 2.0;      // 저속에서 최대 회전 속도 (rad/s)
  const COAST = 2.5;          // 페달을 안 밟으면 천천히 줄어드는 속도
  const MAX_FRAMES = 150 * 60; // 150초 안에 못 돌면 시간 초과
  const STALL = 90;           // 1.5초 동안 앞으로 못 나가면 탈락
  const WALL_E = [0.15, 0.85, 0.5]; // 섹터별 벽 탄성 기본값: 콘크리트, 고무 범퍼, 타이어
  const HIT_MIN = 4;          // 벽 쪽으로 4m/s보다 세게 박아야 '충돌'로 셈
  const RAYS = [-1.4, -0.75, -0.35, 0, 0.35, 0.75, 1.4]; // 센서 각도 (rad)
  const RAY_MAX = 220;
  const KMH = 3.6;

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
      for (let k = 0; k < 60; k++) raw.push(catmull(p0, p1, p2, p3, k / 60));
    }
    // 2) 같은 간격(4m)으로 다시 뽑기
    const STEP = 4, pts = [raw[0]];
    let acc = 0;
    for (let i = 1; i <= raw.length; i++) {
      const a = raw[i - 1], b = raw[i % raw.length];
      const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let t0 = 0;
      while (acc + seg * (1 - t0) >= STEP) {
        t0 += (STEP - acc) / seg;
        pts.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
        acc = 0;
      }
      acc += seg * (1 - t0);
    }
    const last = pts[pts.length - 1];
    if (Math.hypot(last[0] - pts[0][0], last[1] - pts[0][1]) < STEP * 0.6) pts.pop();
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

    // 3) 격자(4m 칸)에 '벽까지 남은 거리' 지도 → 센서에 사용
    const CELL = 4, GW = Math.ceil(WORLD_W / CELL), GH = Math.ceil(WORLD_H / CELL);
    const near = new Float32Array(GW * GH).fill(1e9);
    for (let i = 0; i < N; i++) {
      const [px, py] = pts[i];
      const r = Math.ceil((HALF_W + 8) / CELL);
      const cx = Math.floor(px / CELL), cy = Math.floor(py / CELL);
      for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
        if (x < 0 || y < 0 || x >= GW || y >= GH) continue;
        const d = Math.hypot((x + 0.5) * CELL - px, (y + 0.5) * CELL - py);
        const k = y * GW + x;
        if (d < near[k]) near[k] = d;
      }
    }
    const df = new Float32Array(GW * GH);
    for (let k = 0; k < df.length; k++) df[k] = near[k] <= HALF_W ? 1e9 : 0;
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
    const edgeDist = (x, y) => {
      const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      return (gx < 0 || gy < 0 || gx >= GW || gy >= GH) ? 0 : df[gy * GW + gx];
    };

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

    // 3개 구간 (F1 섹터처럼). 섹터마다 벽 탄성이 다름
    const sectors = [0, Math.round(N / 3), Math.round(2 * N / 3)];
    const sectorOf = i => (i >= sectors[2] ? 2 : i >= sectors[1] ? 1 : 0);
    const wallE = WALL_E.slice();

    // 중심선에서 가장 가까운 점 (지난번 위치 근처만 찾아서, 가까이 붙은 다른 구간과 헷갈리지 않게)
    // side: 진행 방향 기준 왼쪽 -1, 오른쪽 +1
    const hit = { i: 0, d: 0, qx: 0, qy: 0, side: 1 };
    function closest(x, y, from) {
      let best = 1e18;
      for (let k = -8; k <= 24; k++) {
        const i = (from + k + N) % N, j = (i + 1) % N;
        const ax = pts[i][0], ay = pts[i][1], dx = pts[j][0] - ax, dy = pts[j][1] - ay;
        let t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + dx * t, qy = ay + dy * t, d2 = (x - qx) ** 2 + (y - qy) ** 2;
        if (d2 < best) { best = d2; hit.i = t > 0.5 ? j : i; hit.qx = qx; hit.qy = qy; hit.side = dx * (y - ay) - dy * (x - ax) >= 0 ? 1 : -1; }
      }
      hit.d = Math.sqrt(best);
      return hit;
    }

    return { pts, tan, curv, N, length, STEP, edgeDist, ray, sectors, sectorOf, wallE, closest };
  }

  // ---------- 차 ----------
  function newCar(track) {
    const [x, y] = track.pts[0], [tx, ty] = track.tan[0];
    return {
      x, y, th: Math.atan2(ty, tx), v: 0,
      idx: 0, prog: 0, best: 0, lastGain: 0,
      frames: 0, alive: true, finished: false, result: null,
      steer: 0, pedal: 0, hit: 0, hits: 0, top: 0, lat: 0, grass: false, grassFrames: 0,
    };
  }

  // 한 프레임 진행 (steer, pedal은 -1..1)
  function stepCar(track, car, steer, pedal) {
    steer = Math.max(-1, Math.min(1, steer));
    pedal = Math.max(-1, Math.min(1, pedal));
    car.steer = steer; car.pedal = pedal;
    let v = car.v;
    const g = car.grass ? GRASS_GRIP : 1; // 잔디 위면 타이어가 덜 잡힘
    if (pedal > 0) v += pedal * ACC * g * (1 - v / VMAX) * DT;
    else v += pedal * BRAKE * g * DT;
    v -= (COAST + (car.grass ? GRASS_DRAG : 0)) * DT;
    if (v < 0) v = 0;
    // 빠를수록 덜 꺾인다 (옆 방향 가속도 ≤ GRIP). 잔디면 더 못 꺾음
    const omega = steer * Math.min(OMEGA_MAX * (car.grass ? 0.6 : 1), GRIP * g / Math.max(v, 1));
    car.th += omega * DT;
    let vx = Math.cos(car.th) * v, vy = Math.sin(car.th) * v;
    let x = car.x + vx * DT, y = car.y + vy * DT;

    // 벽: 잔디 바깥 끝에 있어서, 너무 크게 벗어나면 튕겨 나온다
    const c = track.closest(x, y, car.idx);
    const lim = WALL_D - CAR_R;
    car.hit = 0;
    if (c.d > lim) {
      const nx = (x - c.qx) / c.d, ny = (y - c.qy) / c.d; // 벽 쪽을 향하는 방향
      const vn = vx * nx + vy * ny;                         // 벽으로 박는 속도
      if (vn > 0) {
        const e = track.wallE[track.sectorOf(c.i)];
        const mu = 1.0 - 0.6 * e;           // 탄성 클수록 덜 긁힘 (콘크리트는 많이 긁힘)
        let tx = vx - vn * nx, ty = vy - vn * ny;
        const vt = Math.hypot(tx, ty);
        // 세게 박을수록 벽을 따라가는 속도도 많이 깎임 (마찰)
        const keep = vt > 0 ? Math.max(0, vt - mu * (1 + e) * vn) / vt : 0;
        vx = tx * keep - e * vn * nx;
        vy = ty * keep - e * vn * ny;
        if (vn > HIT_MIN) {
          car.hit = vn; car.hits++;
          // 충격 흡수: 세게 박을수록 차가 크게 느려짐. 콘크리트는 최대 70%, 고무는 20%까지 잃음
          const absorb = Math.min(1, (vn - HIT_MIN) / 20) * (0.7 - 0.5 * e);
          vx *= 1 - absorb; vy *= 1 - absorb;
        }
      }
      x = c.qx + nx * lim; y = c.qy + ny * lim;
      v = Math.hypot(vx, vy);
      if (v > 0.5) car.th = Math.atan2(vy, vx);
    }
    car.x = x; car.y = y; car.v = v;
    car.lat = Math.min(c.d, lim) * c.side;  // 중심선에서 옆으로 떨어진 거리 (부호 = 방향)
    car.grass = Math.abs(car.lat) > HALF_W;
    if (car.grass) car.grassFrames++;
    if (v > car.top) car.top = v;
    car.frames++;

    // 진행도: 중심선 위 가장 가까운 점이 몇 칸 앞으로 갔나
    let d = c.i - car.idx;
    if (d > track.N / 2) d -= track.N;
    if (d < -track.N / 2) d += track.N;
    car.idx = c.i; car.prog += d;
    if (car.prog > car.best) { car.best = car.prog; car.lastGain = car.frames; }

    if (car.prog >= track.N) { car.alive = false; car.finished = true; car.result = 'finish'; return; }
    if (!car.human && (car.frames - car.lastGain > STALL || car.prog < car.best - 30)) { car.alive = false; car.result = 'stall'; return; }
    if (car.frames >= MAX_FRAMES) { car.alive = false; car.result = 'timeout'; }
  }

  // ---------- 신경망 ----------
  const NIN = RAYS.length + 2, NH = 10, NOUT = 2;
  const NPARAM = (NIN + 1) * NH + (NH + 1) * NOUT;

  function sense(track, car, out) {
    // 센서 7개: 아스팔트 끝까지 거리 (잔디 위에 있으면 0)
    for (let i = 0; i < RAYS.length; i++) out[i] = track.ray(car.x, car.y, car.th + RAYS[i]) / RAY_MAX;
    out[RAYS.length] = car.v / VMAX;
    out[RAYS.length + 1] = car.lat / WALL_D; // 중심선에서 얼마나, 어느 쪽으로 벗어났나
    return out;
  }
  const hid = new Float32Array(NH);
  const act = [0, 0];
  function think(w, inp) {
    let p = 0;
    for (let h = 0; h < NH; h++) {
      let s = w[p++];
      for (let i = 0; i < NIN; i++) s += w[p++] * inp[i];
      hid[h] = Math.tanh(s);
    }
    for (let o = 0; o < NOUT; o++) {
      let s = w[p++];
      for (let h = 0; h < NH; h++) s += w[p++] * hid[h];
      act[o] = Math.tanh(s);
    }
    return act; // [핸들, 페달]
  }

  // 결정론적 난수 (같은 씨앗이면 같은 결과)
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function gauss(r) {
    let u = 0;
    while (!u) u = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
  }

  // 점수: 완주 못 하면 간 거리(0~1), 완주하면 2 + 빨리 들어올수록 더
  function fitness(car, track) {
    if (car.finished) return 2 + (MAX_FRAMES - car.frames) / MAX_FRAMES * 4;
    return Math.max(0, car.best) / track.N;
  }

  // 두뇌 하나로 한 바퀴를 다시 달려 전체 기록(trace)을 남긴다. 물리가 결정론적이라 결과가 똑같아요.
  const TRACE = 9; // 한 프레임: x, y, th, v, steer, pedal, prog(진행 칸 수), hit(벽에 박은 속도), grass(잔디 위면 1)
  function recordLap(track, w) {
    const car = newCar(track), inp = new Float32Array(NIN), out = [];
    while (car.alive) {
      const [s, p] = think(w, sense(track, car, inp));
      stepCar(track, car, s, p);
      out.push(car.x, car.y, car.th, car.v, s, p, car.prog, car.hit, car.grass ? 1 : 0);
    }
    return { car, trace: Float32Array.from(out) };
  }

  // ---------- 진화 ----------
  function makeEvolution(track, opt) {
    const r = rng(opt.seed || 12345);
    const ev = {
      size: opt.size || 50, sigma: opt.sigma || 0.25, elite: opt.elite || 8,
      gen: 0, pop: [], bestLap: null,
    };
    const randomBrain = () => Float32Array.from({ length: NPARAM }, () => gauss(r) * 0.6);
    ev.reset = function () {
      ev.gen = 0; ev.bestLap = null;
      ev.pop = Array.from({ length: ev.size }, randomBrain);
    };

    // 이번 세대 경주 준비 (화면에서 한 프레임씩 돌리기 위해)
    ev.startHeat = function () {
      const inp = new Float32Array(NIN);
      const heat = { cars: ev.pop.map(w => ({ w, car: newCar(track) })), alive: ev.pop.length, frames: 0 };
      heat.tick = function () {
        for (const c of heat.cars) {
          if (!c.car.alive) continue;
          const [s, p] = think(c.w, sense(track, c.car, inp));
          stepCar(track, c.car, s, p);
          if (!c.car.alive) heat.alive--;
        }
        heat.frames++;
        return heat.alive > 0;
      };
      return heat;
    };

    // 경주 결과로 다음 세대 만들기
    ev.finishHeat = function (heat) {
      const scored = heat.cars.map(c => ({ w: c.w, car: c.car, fit: fitness(c.car, track) }))
        .sort((a, b) => b.fit - a.fit);
      ev.gen++;
      const top = scored[0];
      const finishers = scored.filter(c => c.car.finished).length;
      let record = false;
      if (top.car.finished && (!ev.bestLap || top.car.frames < ev.bestLap.frames)) {
        const lap = recordLap(track, top.w);
        ev.bestLap = { frames: lap.car.frames, hits: lap.car.hits, top: lap.car.top, grass: lap.car.grassFrames, trace: lap.trace, gen: ev.gen, w: Float32Array.from(top.w) };
        record = true;
      }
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

  const api = {
    POINTS, WORLD_W, WORLD_H, HALF_W, GRASS_W, WALL_D, CAR_R, WALL_E, DT, VMAX, MAX_FRAMES, RAYS, RAY_MAX, KMH, TRACE, NPARAM,
    makeTrack, newCar, stepCar, sense, think, recordLap, makeEvolution,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Formula = api;
})(this);
