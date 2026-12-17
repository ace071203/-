/* 화면, 버튼, 학습 루프, 텔레메트리 */
{
  const F = window.Formula;
  const track = F.makeTrack(F.POINTS);
  const $ = id => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  const K = F.TRACE, N = track.N, FRAME = 1 / 60, WW = F.WORLD_W, WH = F.WORLD_H;
  const kmh = v => Math.round(v * F.KMH);
  // 1:12.345 형식 (60초 미만이면 12.345)
  const lap = f => {
    const t = f / 60, m = Math.floor(t / 60), s = t - m * 60;
    return m ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
  };
  const wallName = e => e < 0.34 ? '콘크리트' : e < 0.67 ? '타이어' : '고무 범퍼';

  const st = {
    mode: 'idle', speed: '8', line: true, rays: false, zoom: false, sigma: 0.25, size: 50,
    human: null, cursor: null, log: [], lastFin: null, lead: null,
  };
  let ev = makeEv();
  let heat = null;
  function makeEv() {
    return F.makeEvolution(track, { seed: (Math.random() * 2147483647) | 1, size: st.size, sigma: st.sigma });
  }

  // ---------- 서킷 그리기 (월드 좌표 = 미터) ----------
  const C = {
    outside: '#356f3d', outside2: '#3a7742', runoff: '#58a35e', tree: '#24572c', treeHi: '#336d3b',
    asphalt: '#4b5056', edge: '#f4f4f2', kerbR: '#e8372c', kerbW: '#f4f4f2',
    stand: '#2c3135', roof: '#c9ced2', pit: '#d9dcdf', pitDoor: '#2c3135',
  };
  const LIVERY = ['#2f7de1', '#f2b705', '#f4f4f2', '#1fb59a', '#ff8a3d', '#8a6cf0', '#00a6d6', '#c8ccd0'];
  // 벽 색: 탄성 0 회색 콘크리트 → 1 파란 고무
  const wallColor = e => `rgb(${Math.round(205 - 174 * e)},${Math.round(209 - 72 * e)},${Math.round(212 + 18 * e)})`;

  const P = track.pts;
  const trees = [];
  {
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 900 && trees.length < 340; i++) {
      const x = 10 + rnd() * (WW - 20), y = 10 + rnd() * (WH - 20), r = 6 + rnd() * 7;
      let m = 1e9;
      for (let k = 0; k < N; k += 2) m = Math.min(m, Math.hypot(P[k][0] - x, P[k][1] - y));
      if (m < F.WALL_D + r + 6) continue;
      if (x > 330 && x < 1100 && y > 855) continue;   // 관중석
      if (x > 560 && x < 1110 && y > 750 && y < 805) continue; // 피트
      trees.push([x, y, r]);
    }
  }
  const kerbs = [];
  for (let i = 0; i < N; i++) {
    if (Math.abs(track.curv[i]) < 1 / 140) continue;
    const j = (i + 1) % N;
    for (const side of [-1, 1]) {
      const o = (F.HALF_W - 1) * side;
      kerbs.push([P[i][0] - track.tan[i][1] * o, P[i][1] + track.tan[i][0] * o,
        P[j][0] - track.tan[j][1] * o, P[j][1] + track.tan[j][0] * o, Math.floor(i / 2) % 2]);
    }
  }
  function pathAll(g) {
    g.beginPath();
    P.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    g.closePath();
  }
  function pathRange(g, a, b) {
    g.beginPath();
    for (let i = a; i <= b; i++) { const p = P[i % N]; i === a ? g.moveTo(p[0], p[1]) : g.lineTo(p[0], p[1]); }
  }

  // vb: 화면에 보이는 월드 범위. 줌 카메라일 땐 보이는 것만 그려서 가볍게
  function paintWorld(g, vb = { x0: 0, y0: 0, x1: WW, y1: WH }) {
    const vis = (x, y, r) => x + r > vb.x0 && x - r < vb.x1 && y + r > vb.y0 && y - r < vb.y1;
    g.fillStyle = C.outside; g.fillRect(0, 0, WW, WH);
    g.fillStyle = C.outside2;
    for (let x = -WH; x < WW; x += 80) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 40, 0); g.lineTo(x + 40 + WH, WH); g.lineTo(x + WH, WH); g.fill();
    }
    // 관중석과 피트
    g.fillStyle = C.stand; g.fillRect(340, 866, 750, 26);
    g.fillStyle = C.roof; g.fillRect(340, 888, 750, 9);
    if (vis(715, 880, 380)) for (let x = 345; x < 1086; x += 5) for (let y = 870; y < 886; y += 5) {
      g.fillStyle = LIVERY[(x * 7 + y * 13) % LIVERY.length]; g.fillRect(x, y, 2.6, 2.6);
    }
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(574, 770, 530, 30);
    g.fillStyle = C.pit; g.fillRect(570, 764, 530, 30);
    g.fillStyle = C.pitDoor;
    for (let x = 580; x < 1090; x += 30) g.fillRect(x, 780, 21, 14);
    for (const [x, y, r] of trees) {
      if (!vis(x, y, r + 4)) continue;
      g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.arc(x + 3, y + 3, r, 0, 7); g.fill();
      g.fillStyle = C.tree; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = C.treeHi; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, 7); g.fill();
    }
    // 섹터별 벽 → 잔디 → 아스팔트
    g.lineJoin = 'round'; g.lineCap = 'round';
    const [s0, s1, s2] = track.sectors;
    [[s0, s1], [s1, s2], [s2, N]].forEach(([a, b], k) => {
      g.strokeStyle = wallColor(track.wallE[k]); g.lineWidth = (F.WALL_D + 2) * 2;
      pathRange(g, a, b); g.stroke();
    });
    g.strokeStyle = C.runoff; g.lineWidth = F.WALL_D * 2; pathAll(g); g.stroke();
    g.strokeStyle = C.edge; g.lineWidth = F.HALF_W * 2; pathAll(g); g.stroke();
    g.strokeStyle = C.asphalt; g.lineWidth = F.HALF_W * 2 - 1.6; pathAll(g); g.stroke();
    g.lineCap = 'butt'; g.lineWidth = 2;
    for (const [x1, y1, x2, y2, red] of kerbs) {
      if (!vis(x1, y1, 6)) continue;
      g.strokeStyle = red ? C.kerbR : C.kerbW;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    // 섹터 경계선
    for (const i of [s1, s2]) {
      const [x, y] = P[i], [tx, ty] = track.tan[i];
      g.strokeStyle = 'rgba(255,214,58,.9)'; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(x + ty * F.HALF_W, y - tx * F.HALF_W); g.lineTo(x - ty * F.HALF_W, y + tx * F.HALF_W); g.stroke();
    }
    // 출발선 체커 무늬
    const [x0, y0] = P[0], [tx, ty] = track.tan[0], nx = -ty, ny = tx, sq = 2;
    for (let a = 0; a < 2; a++) for (let b = -F.HALF_W + 1; b < F.HALF_W - 1; b += sq) {
      g.fillStyle = (a + Math.round(b / sq)) % 2 ? '#111' : '#fff';
      g.save(); g.translate(x0 + nx * b + tx * a * sq, y0 + ny * b + ty * a * sq); g.rotate(Math.atan2(ty, tx));
      g.fillRect(0, 0, sq, sq); g.restore();
    }
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 0.8;
    for (let k = 1; k <= 4; k++) {
      const side = k % 2 ? 1 : -1, cx = x0 - tx * 16 * k + nx * 5 * side, cy = y0 - ty * 16 * k + ny * 5 * side;
      g.beginPath(); g.moveTo(cx + nx * 3.5, cy + ny * 3.5); g.lineTo(cx - nx * 3.5, cy - ny * 3.5); g.stroke();
    }
  }

  // 레이싱 라인: 속도에 따라 빨강(느림) → 흰색(빠름)
  function paintLine(g, w) {
    const b = ev.bestLap;
    if (!b) return;
    const t = b.trace, n = t.length / K;
    let lo = 1e9, hi = 0;
    for (let i = 0; i < n; i++) { lo = Math.min(lo, t[i * K + 3]); hi = Math.max(hi, t[i * K + 3]); }
    g.lineWidth = w; g.lineCap = 'round';
    for (let i = 2; i < n; i += 2) {
      const k = (t[i * K + 3] - lo) / Math.max(1, hi - lo);
      g.strokeStyle = `rgb(${Math.round(232 + 23 * k)},${Math.round(55 + 200 * k)},${Math.round(44 + 211 * k)})`;
      g.beginPath(); g.moveTo(t[(i - 2) * K], t[(i - 2) * K + 1]); g.lineTo(t[i * K], t[i * K + 1]); g.stroke();
    }
  }

  let S = 1, dpr = 1, bg = null, lineLayer = null;
  function layer(paint) {
    const c = document.createElement('canvas');
    c.width = cv.width; c.height = cv.height;
    const g = c.getContext('2d');
    g.setTransform(dpr * S, 0, 0, dpr * S, 0, 0);
    paint(g);
    return c;
  }
  function resize() {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    S = w / WW;
    bg = layer(paintWorld);
    lineLayer = null;
  }

  // 위에서 본 포뮬러 카 (길이 약 13m로 과장해서 그림)
  function drawCar(g, x, y, th, col, alpha, ring) {
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y); g.rotate(th); g.scale(0.7, 0.7);
    if (ring) { g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fill(); }
    g.fillStyle = '#121416';
    g.fillRect(-7.5, -5.6, 4.4, 2.6); g.fillRect(-7.5, 3, 4.4, 2.6);
    g.fillRect(4, -5.2, 3.6, 2.3); g.fillRect(4, 2.9, 3.6, 2.3);
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(-8, -2.4); g.lineTo(-2.5, -3.2); g.lineTo(2, -2.2); g.lineTo(9.5, -0.8);
    g.lineTo(9.5, 0.8); g.lineTo(2, 2.2); g.lineTo(-2.5, 3.2); g.lineTo(-8, 2.4); g.closePath(); g.fill();
    g.fillRect(8.4, -4.8, 1.6, 9.6);
    g.fillStyle = '#121416'; g.fillRect(-9.6, -4.2, 1.8, 8.4);
    g.fillStyle = '#ffd23a'; g.beginPath(); g.arc(-0.6, 0, 1.4, 0, 7); g.fill();
    g.restore();
  }
  function drawRays(g, car, scale) {
    g.save();
    g.strokeStyle = 'rgba(255,255,255,.8)'; g.fillStyle = '#fff'; g.lineWidth = 1.2 / scale;
    for (const a of F.RAYS) {
      const d = track.ray(car.x, car.y, car.th + a);
      const ex = car.x + Math.cos(car.th + a) * d, ey = car.y + Math.sin(car.th + a) * d;
      g.beginPath(); g.moveTo(car.x, car.y); g.lineTo(ex, ey); g.stroke();
      g.beginPath(); g.arc(ex, ey, 3 / scale, 0, 7); g.fill();
    }
    g.restore();
  }
  function traceCar(t, i) {
    const n = t.length / K;
    i = Math.max(0, Math.min(n - 1, i)) * K;
    return { x: t[i], y: t[i + 1], th: t[i + 2], v: t[i + 3], steer: t[i + 4], pedal: t[i + 5], prog: t[i + 6], hit: t[i + 7], grass: t[i + 8] };
  }

  // 지금 화면이 따라갈 차
  function focusCar() {
    if (st.mode === 'train' && st.lead) return st.lead;
    if (st.mode === 'replay' && rp && ev.bestLap) return traceCar(ev.bestLap.trace, rp.i);
    if (st.mode === 'drive' && hc) return hc.car;
    return { x: P[0][0], y: P[0][1] };
  }
  const cam = { x: P[0][0], y: P[0][1] };
  const ZOOM = 3.4;

  function draw() {
    const best = ev.bestLap;
    let scale = S, ox = 0, oy = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (st.zoom) {
      const f = focusCar();
      cam.x += (f.x - cam.x) * 0.2; cam.y += (f.y - cam.y) * 0.2;
      scale = S * ZOOM;
      const vw = cv.clientWidth / scale, vh = cv.clientHeight / scale;
      ox = Math.max(0, Math.min(WW - vw, cam.x - vw / 2));
      oy = Math.max(0, Math.min(WH - vh, cam.y - vh / 2));
      ctx.setTransform(dpr * scale, 0, 0, dpr * scale, -ox * dpr * scale, -oy * dpr * scale);
      paintWorld(ctx, { x0: ox, y0: oy, x1: ox + vw, y1: oy + vh });
      if (st.line && st.mode !== 'drive') paintLine(ctx, 2.5 / scale * 1.4);
    } else {
      if (bg) ctx.drawImage(bg, 0, 0);
      if (st.line && best && st.mode !== 'drive') {
        if (!lineLayer) lineLayer = layer(g => paintLine(g, 2.6 / S));
        ctx.drawImage(lineLayer, 0, 0);
      }
      ctx.setTransform(dpr * S, 0, 0, dpr * S, 0, 0);
    }
    if (st.mode === 'train' && heat) {
      let lead = null;
      for (const c of heat.cars) if ((c.car.alive || c.car.finished) && (!lead || c.car.prog > lead.car.prog)) lead = c;
      heat.cars.forEach((c, i) => {
        if (c !== lead) drawCar(ctx, c.car.x, c.car.y, c.car.th, LIVERY[i % LIVERY.length], c.car.alive ? 0.9 : 0.3, false);
      });
      if (lead) {
        if (st.rays && lead.car.alive) drawRays(ctx, lead.car, scale);
        drawCar(ctx, lead.car.x, lead.car.y, lead.car.th, '#e8372c', 1, true);
        st.lead = lead.car;
      }
    } else if (st.mode === 'replay' && rp && best) {
      const c = traceCar(best.trace, rp.i);
      if (st.rays) drawRays(ctx, c, scale);
      drawCar(ctx, c.x, c.y, c.th, '#e8372c', 1, true);
    } else if (st.mode === 'drive' && hc) {
      if (best && hc.started) {
        const g = traceCar(best.trace, hc.car.frames);
        drawCar(ctx, g.x, g.y, g.th, '#f4f4f2', 0.55, false);
      }
      if (st.rays) drawRays(ctx, hc.car, scale);
      drawCar(ctx, hc.car.x, hc.car.y, hc.car.th, '#e8372c', 1, true);
    } else {
      const c = F.newCar(track);
      drawCar(ctx, c.x, c.y, c.th, '#e8372c', 1, false);
    }
    if (st.cursor !== null && best && st.mode !== 'replay') {
      const c = traceCar(best.trace, st.cursor);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5 / scale;
      ctx.beginPath(); ctx.arc(c.x, c.y, 12, 0, 7); ctx.stroke();
      drawCar(ctx, c.x, c.y, c.th, '#e8372c', 1, false);
    }
  }

  // ---------- 학습 ----------
  function tickTrain() {
    if (!heat) heat = ev.startHeat();
    if (!heat.tick()) {
      const r = ev.finishHeat(heat);
      st.lastFin = `${r.finishers}/${heat.cars.length}`;
      heat = ev.startHeat();
      if (r.record) onRecord();
    }
  }
  function onRecord() {
    const b = ev.bestLap;
    st.log.unshift({ gen: b.gen, frames: b.frames, hits: b.hits });
    lineLayer = null;
    flash(`신기록! ${lap(b.frames)}`, `세대 ${b.gen} · 최고 ${kmh(b.top)} km/h · 벽 충돌 ${b.hits}번`);
    renderTele(); renderLog(); renderLap();
  }

  // ---------- 리플레이 ----------
  let rp = null;
  function tickReplay() {
    const n = ev.bestLap.trace.length / K;
    if (rp.i < n - 1) { rp.i++; rp.hold = 0; }
    else if (++rp.hold > 60) rp.i = 0;
  }

  // ---------- 직접 달리기 ----------
  const keys = { l: false, r: false, g: false, b: false };
  let hc = null;
  function newDrive() {
    const car = F.newCar(track);
    car.human = true;
    hc = { car, steer: 0, started: false, over: 0 };
  }
  function tickDrive() {
    if (hc.over) { if (++hc.over > 90) newDrive(); return; }
    if (!hc.started) { if (!(keys.l || keys.r || keys.g || keys.b)) return; hc.started = true; }
    const target = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
    hc.steer += (target - hc.steer) * 0.2;
    const pedal = keys.b ? -1 : keys.g ? 1 : 0;
    F.stepCar(track, hc.car, hc.steer, pedal);
    const c = hc.car;
    if (c.finished) {
      const rec = !st.human || c.frames < st.human;
      if (rec) st.human = c.frames;
      const b = ev.bestLap;
      flash(`${rec ? '내 신기록! ' : ''}${lap(c.frames)}`, b ? `AI 베스트보다 ${c.frames < b.frames ? '−' : '+'}${(Math.abs(c.frames - b.frames) / 60).toFixed(3)}초` : '완주!');
      hc.over = 1; renderLap();
    } else if (!c.alive) {
      flash('시간 초과', '150초 안에 들어와야 해요');
      hc.over = 1;
    }
  }

  // ---------- 텔레메트리 ----------
  const SV = 'http://www.w3.org/2000/svg';
  const VTOP = 350;
  let tele = null;
  function el(tag, attrs, parent) {
    const e = document.createElementNS(SV, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  const css = v => getComputedStyle(document.body).getPropertyValue(v).trim();
  function renderTele() {
    const b = ev.bestLap;
    $('teleEmpty').hidden = !!b; $('teleBox').hidden = !b;
    if (!b) { tele = null; renderSectors(); return; }
    const t = b.trace, n = t.length / K;
    const s1 = $('chSpeed'), s2 = $('chPedal');
    const W = s1.clientWidth || 600, L = 40, R = 10;
    const x = p => L + Math.min(1, Math.max(0, p) / N) * (W - L - R);
    const grid = css('--line');
    s1.textContent = '';
    const H1 = 200, T1 = 22, B1 = 24, y1 = v => T1 + (1 - Math.min(VTOP, v) / VTOP) * (H1 - T1 - B1);
    // 잔디 구간 배경
    for (let i = 0; i < n; i++) {
      if (!t[i * K + 8]) continue;
      let j = i; while (j < n - 1 && t[(j + 1) * K + 8]) j++;
      el('rect', { x: x(t[i * K + 6]), y: T1, width: Math.max(1.5, x(t[j * K + 6]) - x(t[i * K + 6])), height: H1 - T1 - B1, fill: 'rgba(88,163,94,.35)' }, s1);
      i = j;
    }
    for (const v of [0, 100, 200, 300]) {
      el('line', { x1: L, x2: W - R, y1: y1(v), y2: y1(v), stroke: grid, 'stroke-width': 1 }, s1);
      el('text', { x: L - 6, y: y1(v) + 4, 'text-anchor': 'end', fill: 'var(--mute)', 'font-size': 12 }, s1).textContent = v;
    }
    for (const p of [0, 25, 50, 75, 100]) {
      el('text', { x: x(p / 100 * N), y: H1 - 6, 'text-anchor': p === 0 ? 'start' : p === 100 ? 'end' : 'middle', fill: 'var(--mute)', 'font-size': 12 }, s1).textContent = p + '%';
    }
    let line = '';
    for (let i = 0; i < n; i++) line += (i ? 'L' : 'M') + x(t[i * K + 6]).toFixed(1) + ' ' + y1(t[i * K + 3] * F.KMH).toFixed(1);
    el('path', { d: line + `L${x(N)} ${y1(0)}L${x(0)} ${y1(0)}Z`, fill: 'rgba(232,55,44,.10)' }, s1);
    el('path', { d: line, fill: 'none', stroke: '#e8372c', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, s1);
    // 최고 속도 표시
    let mi = 0; for (let i = 1; i < n; i++) if (t[i * K + 3] > t[mi * K + 3]) mi = i;
    const mx = x(t[mi * K + 6]), my = y1(t[mi * K + 3] * F.KMH);
    el('circle', { cx: mx, cy: my, r: 4, fill: '#e8372c', stroke: css('--deep'), 'stroke-width': 2 }, s1);
    el('text', { x: mx, y: my - 9, 'text-anchor': 'middle', fill: 'var(--ink)', 'font-size': 12 }, s1).textContent = `최고 ${kmh(t[mi * K + 3])}`;
    // 섹터 경계
    for (const k of [1, 2]) {
      el('line', { x1: x(k * N / 3), x2: x(k * N / 3), y1: T1, y2: H1 - B1, stroke: 'var(--mute)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, s1);
    }
    ['섹터 1', '섹터 2', '섹터 3'].forEach((s, k) => el('text', { x: x((k + 0.5) * N / 3), y: 12, 'text-anchor': 'middle', fill: 'var(--mute)', 'font-size': 12 }, s1).textContent = s);
    // 벽 충돌 표시 (위쪽 삼각형)
    for (let i = 0; i < n; i++) {
      if (t[i * K + 7] <= 0) continue;
      const hx = x(t[i * K + 6]);
      el('path', { d: `M${hx - 5} ${T1 - 3}L${hx + 5} ${T1 - 3}L${hx} ${T1 + 5}Z`, fill: 'var(--ink)' }, s1);
    }
    // 페달 그래프
    s2.textContent = '';
    const H2 = 110, T2 = 6, B2 = 8, mid = (H2 + T2 - B2) / 2, amp = (H2 - T2 - B2) / 2;
    el('line', { x1: L, x2: W - R, y1: mid, y2: mid, stroke: grid, 'stroke-width': 1 }, s2);
    let up = `M${x(0)} ${mid}`, dn = `M${x(0)} ${mid}`;
    for (let i = 0; i < n; i++) {
      const px = x(t[i * K + 6]).toFixed(1), p = t[i * K + 5];
      up += `L${px} ${(mid - Math.max(0, p) * amp).toFixed(1)}`;
      dn += `L${px} ${(mid - Math.min(0, p) * amp).toFixed(1)}`;
    }
    const xe = x(t[(n - 1) * K + 6]);
    el('path', { d: up + `L${xe} ${mid}Z`, fill: '#3fa7d6' }, s2);
    el('path', { d: dn + `L${xe} ${mid}Z`, fill: '#e8372c' }, s2);
    el('text', { x: L - 6, y: mid - amp + 10, 'text-anchor': 'end', fill: 'var(--mute)', 'font-size': 12 }, s2).textContent = '가속';
    el('text', { x: L - 6, y: mid + amp - 2, 'text-anchor': 'end', fill: 'var(--mute)', 'font-size': 12 }, s2).textContent = '감속';
    for (const k of [1, 2]) el('line', { x1: x(k * N / 3), x2: x(k * N / 3), y1: T2, y2: H2 - B2, stroke: 'var(--mute)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, s2);
    const ch1 = el('line', { y1: T1, y2: H1 - B1, stroke: 'var(--ink)', 'stroke-width': 1, opacity: 0 }, s1);
    const dot = el('circle', { r: 5, fill: '#e8372c', stroke: css('--deep'), 'stroke-width': 2, opacity: 0 }, s1);
    const ch2 = el('line', { y1: T2, y2: H2 - B2, stroke: 'var(--ink)', 'stroke-width': 1, opacity: 0 }, s2);
    const xs = []; for (let i = 0; i < n; i++) xs.push(x(t[i * K + 6]));
    tele = { n, xs, y1, ch1, ch2, dot };
    renderSectors();
    if (st.cursor !== null) setCursor(st.cursor, false);
  }

  function setCursor(i, tip) {
    st.cursor = i;
    if (!tele || i === null) return;
    const c = traceCar(ev.bestLap.trace, i), px = tele.xs[Math.min(i, tele.n - 1)];
    for (const l of [tele.ch1, tele.ch2]) { l.setAttribute('x1', px); l.setAttribute('x2', px); l.setAttribute('opacity', 1); }
    tele.dot.setAttribute('cx', px); tele.dot.setAttribute('cy', tele.y1(c.v * F.KMH)); tele.dot.setAttribute('opacity', 1);
    const tp = $('tip');
    if (!tip) { tp.style.opacity = 0; return; }
    tp.textContent = '';
    const row = (strong, label) => {
      const d = document.createElement('div');
      const b1 = document.createElement('b'); b1.textContent = strong;
      const s = document.createElement('span'); s.textContent = label ? ' ' + label : '';
      d.append(b1, s); tp.appendChild(d);
    };
    row(`${kmh(c.v)} km/h`, `랩 ${Math.round(c.prog / N * 100)}% · ${lap(i)}`);
    row(c.pedal >= 0 ? `가속 ${Math.round(c.pedal * 100)}%` : `브레이크 ${Math.round(-c.pedal * 100)}%`, '');
    row(Math.abs(c.steer) < 0.05 ? '핸들 직진' : `핸들 ${c.steer < 0 ? '왼쪽' : '오른쪽'} ${Math.round(Math.abs(c.steer) * 100)}%`, c.grass ? '· 잔디 위' : '');
    const box = $('teleBox').getBoundingClientRect(), svg = $('chSpeed').getBoundingClientRect();
    const left = svg.left - box.left + px;
    tp.style.left = Math.max(0, Math.min(left + 12, box.width - tp.offsetWidth)) + 'px';
    tp.style.top = (svg.top - box.top + 26) + 'px';
    tp.style.opacity = 1;
  }
  function hideCursor() {
    st.cursor = null;
    $('tip').style.opacity = 0;
    if (tele) for (const e of [tele.ch1, tele.ch2, tele.dot]) e.setAttribute('opacity', 0);
  }
  function nearestFrame(clientX, svg) {
    const r = svg.getBoundingClientRect(), px = clientX - r.left, xs = tele.xs;
    let lo = 0, hi = xs.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (xs[m] < px) lo = m + 1; else hi = m; }
    return lo;
  }
  ['chSpeed', 'chPedal'].forEach(id => {
    const svg = $(id);
    svg.addEventListener('pointermove', e => { if (tele && st.mode !== 'replay') setCursor(nearestFrame(e.clientX, svg), true); });
    svg.addEventListener('pointerleave', () => { if (st.mode !== 'replay') hideCursor(); });
  });
  $('chSpeed').addEventListener('keydown', e => {
    if (!tele || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const step = Math.round(tele.n / 50) * (e.key === 'ArrowLeft' ? -1 : 1);
    setCursor(Math.max(0, Math.min(tele.n - 1, (st.cursor ?? 0) + step)), true);
  });
  $('chSpeed').addEventListener('blur', () => { if (st.mode !== 'replay') hideCursor(); });

  function renderSectors() {
    const tb = $('sectors').tBodies[0];
    const b = ev.bestLap;
    if (!b) { tb.innerHTML = '<tr><td colspan="6" class="empty">기록 없음</td></tr>'; return; }
    const t = b.trace, n = t.length / K, cut = [0];
    for (const k of [1, 2]) { let i = 0; while (i < n - 1 && t[i * K + 6] < k * N / 3) i++; cut.push(i); }
    cut.push(n);
    const rows = [0, 1, 2].map(s => {
      let hi = 0, lo = 1e9, hits = 0, grass = 0;
      for (let i = cut[s]; i < cut[s + 1]; i++) {
        hi = Math.max(hi, t[i * K + 3]); lo = Math.min(lo, t[i * K + 3]);
        if (t[i * K + 7] > 0) hits++;
        grass += t[i * K + 8];
      }
      return [`섹터 ${s + 1}`, lap(cut[s + 1] - cut[s]), kmh(hi), kmh(lo), hits, (grass / 60).toFixed(1) + '초'];
    });
    rows.push(['한 바퀴', lap(b.frames), kmh(b.top), '', b.hits, (b.grass / 60).toFixed(1) + '초']);
    tb.innerHTML = rows.map(r => `<tr>${r.map(v => `<td>${v}</td>`).join('')}</tr>`).join('');
  }
  function renderLog() {
    const box = $('log');
    if (!st.log.length) { box.textContent = ''; return; }
    const max = st.log[st.log.length - 1].frames;
    box.innerHTML = '<h3 style="margin:0 0 4px">신기록 갱신</h3>' + st.log.slice(0, 10).map(r =>
      `<div class="r"><span>세대 ${r.gen}</span><div class="bar"><i style="width:${(r.frames / max * 100).toFixed(1)}%"></i></div><b class="t">${lap(r.frames)}</b></div>`).join('');
  }

  // ---------- 화면 글자 ----------
  let bannerUntil = 0;
  function flash(big, small) {
    const b = $('banner');
    b.textContent = big;
    const s = document.createElement('small'); s.textContent = small; b.appendChild(s);
    b.classList.add('on');
    bannerUntil = performance.now() + 1600;
  }
  function renderLap() {
    const b = ev.bestLap;
    $('lapAi').textContent = b ? lap(b.frames) : '–';
    $('lapMe').textContent = st.human ? lap(st.human) : '–';
    $('lapGen').textContent = b ? `세대 ${b.gen} · 최고 ${kmh(b.top)} km/h · 벽 충돌 ${b.hits}번` : '1초 = 60프레임';
  }
  function renderStats() {
    $('stGen').textContent = ev.gen;
    let fin = st.lastFin ?? '–', spd = 0;
    if (st.mode === 'train' && heat) {
      fin = `${heat.cars.filter(c => c.car.finished).length}/${heat.cars.length}`;
      spd = st.lead ? kmh(st.lead.v) : 0;
    } else if (st.mode === 'replay' && rp) spd = kmh(traceCar(ev.bestLap.trace, rp.i).v);
    else if (st.mode === 'drive' && hc) spd = kmh(hc.car.v);
    $('stFin').textContent = fin;
    $('stSpd').textContent = spd;
    const m = $('hudMode'), info = $('hudInfo'), clock = $('clock');
    m.classList.toggle('hot', st.mode === 'train');
    let t = 0;
    if (st.mode === 'train') {
      m.textContent = '학습 중';
      info.textContent = heat ? `세대 ${ev.gen + 1} · 남은 차 ${heat.alive}/${heat.cars.length}` : `세대 ${ev.gen + 1}`;
      t = heat ? heat.frames : 0;
    } else if (st.mode === 'replay' && rp) {
      m.textContent = '베스트 랩 리플레이';
      info.textContent = `세대 ${ev.bestLap.gen}의 주행`;
      t = rp.i;
    } else if (st.mode === 'drive' && hc) {
      m.textContent = '내가 달리기';
      info.textContent = hc.started ? (ev.bestLap ? '흰 차가 AI 고스트예요' : '아직 AI 기록이 없어요') : '↑ 가속 ↓ 브레이크 ← → 핸들. 누르면 출발';
      t = hc.car.frames;
    } else {
      m.textContent = ev.gen ? '일시정지' : '대기 중';
      info.textContent = `한 바퀴 ${(track.length / 1000).toFixed(2)}km`;
    }
    clock.textContent = lap(t);
    $('spdNow').textContent = `${spd} km/h`;
  }
  function renderButtons() {
    $('train').textContent = st.mode === 'train' ? '일시정지' : ev.gen ? '학습 계속' : 'AI 학습 시작';
    $('replay').disabled = !ev.bestLap;
    $('replay').textContent = st.mode === 'replay' ? '리플레이 멈춤' : '베스트 랩 리플레이';
    $('drive').textContent = st.mode === 'drive' ? '그만 달리기' : '내가 달리기';
    $('pad').hidden = st.mode !== 'drive';
    ['sp1', 'sp8', 'spT'].forEach(id => $(id).setAttribute('aria-pressed', $(id).dataset.speed === st.speed));
  }
  function renderWalls() {
    [0, 1, 2].forEach(k => {
      const e = track.wallE[k];
      $('wv' + k).textContent = `${wallName(e)} ${e.toFixed(2)}`;
      $('ws' + k).style.background = wallColor(e);
      $('w' + k).value = e;
    });
  }

  // ---------- 모드 ----------
  function setMode(m) {
    st.mode = m; rp = null; hc = null;
    hideCursor();
    if (m === 'replay') rp = { i: 0, hold: 0 };
    if (m === 'drive') {
      newDrive(); document.activeElement?.blur();
      if (!st.zoom) { st.zoom = true; $('zoom').checked = true; }
    }
    renderButtons();
  }
  function clearRecords() {
    ev.bestLap = null; heat = null; st.log = []; st.lastFin = null; st.human = null; lineLayer = null;
    renderTele(); renderLog(); renderLap(); renderButtons();
  }
  function resetAll() { ev = makeEv(); clearRecords(); }

  $('train').onclick = () => setMode(st.mode === 'train' ? 'idle' : 'train');
  $('replay').onclick = () => setMode(st.mode === 'replay' ? 'idle' : 'replay');
  $('drive').onclick = () => setMode(st.mode === 'drive' ? 'idle' : 'drive');
  $('reset').onclick = () => { resetAll(); setMode('idle'); };
  ['sp1', 'sp8', 'spT'].forEach(id => $(id).onclick = () => { st.speed = $(id).dataset.speed; renderButtons(); });
  $('line').onchange = e => { st.line = e.target.checked; };
  $('rays').onchange = e => { st.rays = e.target.checked; };
  $('zoom').onchange = e => { st.zoom = e.target.checked; const f = focusCar(); cam.x = f.x; cam.y = f.y; };
  $('sigma').oninput = e => { st.sigma = +e.target.value; ev.sigma = st.sigma; $('sigmaV').textContent = st.sigma.toFixed(2); };
  $('size').oninput = e => { st.size = +e.target.value; ev.size = st.size; $('sizeV').textContent = st.size; };
  [0, 1, 2].forEach(k => {
    const s = $('w' + k);
    s.oninput = () => { const e = +s.value; $('wv' + k).textContent = `${wallName(e)} ${e.toFixed(2)}`; $('ws' + k).style.background = wallColor(e); };
    s.onchange = () => {
      track.wallE[k] = +s.value;
      bg = layer(paintWorld);
      if (st.mode === 'replay') setMode('idle');
      clearRecords();
      flash('벽 탄성이 바뀌었어요', '물리가 달라져서 기록을 새로 재요. 두뇌는 그대로 이어서 배워요');
    };
  });

  const keyMap = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'g', KeyW: 'g', ArrowDown: 'b', KeyS: 'b', Space: 'b' };
  addEventListener('keydown', e => { const k = keyMap[e.code]; if (st.mode !== 'drive' || !k) return; e.preventDefault(); keys[k] = true; });
  addEventListener('keyup', e => { const k = keyMap[e.code]; if (!k) return; keys[k] = false; if (st.mode === 'drive') e.preventDefault(); });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  [['padL', 'l'], ['padR', 'r'], ['padB', 'b'], ['padG', 'g']].forEach(([id, k]) => {
    const b = $(id);
    b.addEventListener('pointerdown', e => { e.preventDefault(); keys[k] = true; b.setPointerCapture?.(e.pointerId); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => b.addEventListener(t, () => { keys[k] = false; }));
    b.addEventListener('contextmenu', e => e.preventDefault());
  });

  // ---------- 메인 루프 (고정 1/60초 단위) ----------
  let prev = performance.now(), acc = 0;
  function frame(now) {
    acc = Math.min(acc + (now - prev) / 1000, 0.25);
    prev = now;
    let ticks = 0;
    while (acc >= FRAME) { acc -= FRAME; ticks++; }
    if (st.mode === 'train') {
      if (st.speed === 'turbo') {
        const until = performance.now() + 26;
        while (performance.now() < until) for (let i = 0; i < 10; i++) tickTrain();
      } else {
        const n = ticks * (st.speed === '8' ? 8 : 1);
        for (let i = 0; i < n; i++) tickTrain();
      }
    } else if (st.mode === 'replay' && rp) {
      for (let i = 0; i < ticks; i++) tickReplay();
      setCursor(rp.i, false);
    } else if (st.mode === 'drive' && hc) for (let i = 0; i < ticks; i++) tickDrive();
    if (bannerUntil && now > bannerUntil) { $('banner').classList.remove('on'); bannerUntil = 0; }
    draw();
    renderStats();
    if (st.mode === 'train') renderButtons();
    requestAnimationFrame(frame);
  }

  function start(saved) {
    if (saved && typeof saved === 'object') {
      if (['1', '8', 'turbo'].includes(saved.speed)) st.speed = saved.speed;
      for (const k of ['line', 'rays', 'zoom']) if (typeof saved[k] === 'boolean') st[k] = saved[k];
      if (saved.sigma >= 0.02 && saved.sigma <= 0.8) st.sigma = saved.sigma;
      if ([10, 20, 30, 40, 50, 60, 70, 80, 90, 100].includes(saved.size)) st.size = saved.size;
      if (Array.isArray(saved.wallE) && saved.wallE.length === 3 && saved.wallE.every(e => e >= 0 && e <= 1)) track.wallE.splice(0, 3, ...saved.wallE);
    }
    $('line').checked = st.line; $('rays').checked = st.rays; $('zoom').checked = st.zoom;
    $('sigma').value = st.sigma; $('sigmaV').textContent = st.sigma.toFixed(2);
    $('size').value = st.size; $('sizeV').textContent = st.size;
    renderWalls();
    resetAll();
    const roCanvas = new ResizeObserver(resize); roCanvas.observe(cv);
    const roTele = new ResizeObserver(() => renderTele()); roTele.observe($('teleBox').parentElement);
    resize();
    requestAnimationFrame(t => { prev = t; frame(t); });
  }

  window.claude?.hot?.snapshot?.(() => ({ speed: st.speed, line: st.line, rays: st.rays, zoom: st.zoom, sigma: st.sigma, size: st.size, wallE: track.wallE.slice() }));
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
