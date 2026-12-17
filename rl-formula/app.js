/* 화면, 버튼, 학습 루프, 텔레메트리 */
{
  const F = window.Formula;
  const track = F.makeTrack(F.POINTS);
  const $ = id => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  const K = F.TRACE, N = track.N, FRAME = 1 / 60;
  const sec = f => (f / 60).toFixed(3);
  const kmh = v => Math.round(v * F.KMH);

  const st = { mode: 'idle', speed: '8', line: true, rays: false, sigma: 0.25, size: 50, human: null, cursor: null, log: [], lastFin: null };
  let ev = makeEv();
  let heat = null;
  function makeEv() {
    return F.makeEvolution(track, { seed: (Math.random() * 2147483647) | 1, size: st.size, sigma: st.sigma });
  }

  // ---------- 서킷 그리기 ----------
  let S = 1, dpr = 1, bg = null, lineLayer = null;
  const C = {
    grass: '#3f8a4a', grass2: '#46944f', tree: '#2a6a35', treeHi: '#3c8045', asphalt: '#4b5056', edge: '#f4f4f2',
    kerbR: '#e8372c', kerbW: '#f4f4f2', stand: '#2c3135', roof: '#c9ced2', pit: '#d9dcdf', pitDoor: '#2c3135',
  };
  const LIVERY = ['#2f7de1', '#f2b705', '#f4f4f2', '#1fb59a', '#ff8a3d', '#8a6cf0', '#00a6d6', '#c8ccd0'];

  function resize() {
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
    S = w / F.WORLD_W;
    bg = buildBg();
    lineLayer = buildLine();
  }
  function layer() {
    const c = document.createElement('canvas');
    c.width = cv.width; c.height = cv.height;
    const g = c.getContext('2d');
    g.setTransform(dpr * S, 0, 0, dpr * S, 0, 0); // 월드 좌표로 그리기
    return [c, g];
  }
  function strokePath(g, pts, close) {
    g.beginPath();
    pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
    if (close) g.closePath();
    g.stroke();
  }
  function centerDist(x, y) {
    let m = 1e9;
    for (const p of track.pts) m = Math.min(m, Math.hypot(p[0] - x, p[1] - y));
    return m;
  }

  function buildBg() {
    const [c, g] = layer();
    const W = F.WORLD_W, H = F.WORLD_H, HW = F.HALF_W, P = track.pts;
    // 잔디 + 깎은 줄무늬
    g.fillStyle = C.grass; g.fillRect(0, 0, W, H);
    g.fillStyle = C.grass2;
    for (let x = -H; x < W; x += 60) {
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 30, 0); g.lineTo(x + 30 + H, H); g.lineTo(x + H, H); g.fill();
    }
    // 관중석 (메인 스트레이트 아래)
    g.fillStyle = C.stand; g.fillRect(262, 566, 470, 30);
    g.fillStyle = C.roof; g.fillRect(262, 590, 470, 10);
    for (let x = 268; x < 728; x += 5) for (let y = 571; y < 588; y += 5) {
      g.fillStyle = LIVERY[(x * 7 + y * 13) % LIVERY.length]; g.globalAlpha = 0.75;
      g.fillRect(x, y, 2.6, 2.6);
    }
    g.globalAlpha = 1;
    // 피트 건물 (스트레이트 안쪽)
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(484, 470, 290, 28);
    g.fillStyle = C.pit; g.fillRect(480, 464, 290, 28);
    g.fillStyle = C.pitDoor;
    for (let x = 488; x < 760; x += 27) g.fillRect(x, 480, 19, 12);
    // 나무 (트랙에서 충분히 먼 곳에만)
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 260; i++) {
      const x = 12 + rnd() * (W - 24), y = 12 + rnd() * (H - 24), r = 7 + rnd() * 6;
      if (centerDist(x, y) < HW + r + 16) continue;
      if (x > 250 && x < 745 && y > 555) continue;
      if (x > 470 && x < 780 && y > 455 && y < 500) continue;
      g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.arc(x + 3, y + 3, r, 0, 7); g.fill();
      g.fillStyle = C.tree; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = C.treeHi; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, 7); g.fill();
    }
    // 트랙: 흰 테두리 → 아스팔트
    g.lineJoin = 'round'; g.lineCap = 'round';
    g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = HW * 2 + 6; g.save(); g.translate(2, 3); strokePath(g, P, true); g.restore();
    g.strokeStyle = C.edge; g.lineWidth = HW * 2; strokePath(g, P, true);
    g.strokeStyle = C.asphalt; g.lineWidth = HW * 2 - 3; strokePath(g, P, true);
    // 연석: 급한 코너의 양쪽 가장자리
    g.lineCap = 'butt'; g.lineWidth = 3.4;
    for (let i = 0; i < N; i++) {
      if (Math.abs(track.curv[i]) < 1 / 120) continue;
      const j = (i + 1) % N, [tx, ty] = track.tan[i];
      for (const side of [-1, 1]) {
        const o = (HW - 1.7) * side;
        g.strokeStyle = Math.floor(i / 2) % 2 ? C.kerbR : C.kerbW;
        g.beginPath();
        g.moveTo(P[i][0] - ty * o, P[i][1] + tx * o);
        g.lineTo(P[j][0] - track.tan[j][1] * o, P[j][1] + track.tan[j][0] * o);
        g.stroke();
      }
    }
    // 출발선 체커 무늬
    const [x0, y0] = P[0], [tx, ty] = track.tan[0], nx = -ty, ny = tx, sq = 3;
    for (let a = 0; a < 2; a++) for (let b = -HW + 1.5; b < HW - 1.5; b += sq) {
      g.fillStyle = (a + Math.round(b / sq)) % 2 ? '#111' : '#fff';
      g.save(); g.translate(x0 + nx * b + tx * a * sq, y0 + ny * b + ty * a * sq); g.rotate(Math.atan2(ty, tx));
      g.fillRect(0, 0, sq, sq); g.restore();
    }
    // 그리드 박스
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 1.2;
    for (let k = 1; k <= 3; k++) {
      const side = k % 2 ? 1 : -1, cx = x0 - tx * 22 * k + nx * 9 * side, cy = y0 - ty * 22 * k + ny * 9 * side;
      g.beginPath(); g.moveTo(cx + nx * 5, cy + ny * 5); g.lineTo(cx - nx * 5, cy - ny * 5); g.stroke();
    }
    return c;
  }

  // 레이싱 라인: 속도에 따라 빨강(느림) → 흰색(빠름)
  function buildLine() {
    const b = ev.bestLap;
    if (!b) return null;
    const [c, g] = layer();
    const t = b.trace, n = t.length / K;
    let lo = 1e9, hi = 0;
    for (let i = 0; i < n; i++) { lo = Math.min(lo, t[i * K + 3]); hi = Math.max(hi, t[i * K + 3]); }
    g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 1; i < n; i++) {
      const k = (t[i * K + 3] - lo) / Math.max(1, hi - lo);
      g.strokeStyle = `rgb(${Math.round(232 + 23 * k)},${Math.round(55 + 200 * k)},${Math.round(44 + 211 * k)})`;
      g.beginPath(); g.moveTo(t[(i - 1) * K], t[(i - 1) * K + 1]); g.lineTo(t[i * K], t[i * K + 1]); g.stroke();
    }
    return c;
  }

  // 위에서 본 포뮬러 카. 월드 좌표, 길이 약 18
  function drawCar(x, y, th, col, alpha, ring) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y); ctx.rotate(th);
    if (ring) { ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.arc(0, 0, 13, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#121416';
    ctx.fillRect(-7.5, -5.6, 4.4, 2.6); ctx.fillRect(-7.5, 3, 4.4, 2.6);
    ctx.fillRect(4, -5.2, 3.6, 2.3); ctx.fillRect(4, 2.9, 3.6, 2.3);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-8, -2.4); ctx.lineTo(-2.5, -3.2); ctx.lineTo(2, -2.2); ctx.lineTo(9.5, -0.8);
    ctx.lineTo(9.5, 0.8); ctx.lineTo(2, 2.2); ctx.lineTo(-2.5, 3.2); ctx.lineTo(-8, 2.4); ctx.closePath(); ctx.fill();
    ctx.fillRect(8.4, -4.8, 1.6, 9.6);              // 앞날개
    ctx.fillStyle = '#121416'; ctx.fillRect(-9.6, -4.2, 1.8, 8.4); // 뒷날개
    ctx.fillStyle = '#ffd23a'; ctx.beginPath(); ctx.arc(-0.6, 0, 1.4, 0, 7); ctx.fill(); // 헬멧
    ctx.restore();
  }

  function drawRays(car) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.fillStyle = '#fff'; ctx.lineWidth = 1 / S;
    for (const a of F.RAYS) {
      const d = track.ray(car.x, car.y, car.th + a);
      const ex = car.x + Math.cos(car.th + a) * d, ey = car.y + Math.sin(car.th + a) * d;
      ctx.beginPath(); ctx.moveTo(car.x, car.y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.beginPath(); ctx.arc(ex, ey, 2.2, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function traceCar(t, i) {
    const n = t.length / K;
    i = Math.max(0, Math.min(n - 1, i)) * K;
    return { x: t[i], y: t[i + 1], th: t[i + 2], v: t[i + 3], steer: t[i + 4], pedal: t[i + 5], prog: t[i + 6] };
  }

  function draw() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (bg) ctx.drawImage(bg, 0, 0);
    if (st.line && lineLayer && st.mode !== 'drive') ctx.drawImage(lineLayer, 0, 0);
    ctx.setTransform(dpr * S, 0, 0, dpr * S, 0, 0);
    const best = ev.bestLap;
    if (st.mode === 'train' && heat) {
      let lead = null;
      heat.cars.forEach((c, i) => {
        if (!c.car.alive && !c.car.finished) return;
        if (!lead || c.car.prog > lead.car.prog) lead = c;
      });
      heat.cars.forEach((c, i) => {
        if (c === lead) return;
        drawCar(c.car.x, c.car.y, c.car.th, LIVERY[i % LIVERY.length], c.car.alive ? 0.9 : 0.35, false);
      });
      if (lead) {
        if (st.rays && lead.car.alive) drawRays(lead.car);
        drawCar(lead.car.x, lead.car.y, lead.car.th, '#e8372c', 1, true);
        st.lead = lead.car;
      }
    } else if (st.mode === 'replay' && rp && best) {
      const c = traceCar(best.trace, rp.i);
      if (st.rays) drawRays(c);
      drawCar(c.x, c.y, c.th, '#e8372c', 1, true);
    } else if (st.mode === 'drive' && hc) {
      if (best && hc.started) {
        const g = traceCar(best.trace, hc.car.frames);
        drawCar(g.x, g.y, g.th, '#f4f4f2', 0.5, false);
      }
      if (st.rays) drawRays(hc.car);
      drawCar(hc.car.x, hc.car.y, hc.car.th, '#e8372c', 1, true);
    } else {
      const c = F.newCar(track);
      drawCar(c.x, c.y, c.th, '#e8372c', 1, false);
    }
    if (st.cursor !== null && best) {
      const c = traceCar(best.trace, st.cursor);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5 / S;
      ctx.beginPath(); ctx.arc(c.x, c.y, 11, 0, 7); ctx.stroke();
      drawCar(c.x, c.y, c.th, '#e8372c', 1, false);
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
    st.log.unshift({ gen: b.gen, frames: b.frames });
    lineLayer = buildLine();
    flash(`신기록! ${sec(b.frames)}초`, `세대 ${b.gen}`);
    renderTele(); renderLog();
  }

  // ---------- 리플레이 ----------
  let rp = null;
  function tickReplay() {
    const n = ev.bestLap.trace.length / K;
    if (rp.i < n - 1) { rp.i++; rp.hold = 0; }
    else if (++rp.hold > 60) rp.i = 0;
    setCursor(rp.i, false);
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
    if (hc.over) { if (++hc.over > 60) newDrive(); return; }
    if (!hc.started) { if (!(keys.l || keys.r || keys.g || keys.b)) return; hc.started = true; }
    const target = (keys.r ? 1 : 0) - (keys.l ? 1 : 0);
    hc.steer += (target - hc.steer) * 0.25;
    const pedal = keys.b ? -1 : keys.g ? 1 : 0;
    F.stepCar(track, hc.car, hc.steer, pedal);
    const c = hc.car;
    if (c.finished) {
      const rec = !st.human || c.frames < st.human;
      if (rec) st.human = c.frames;
      const b = ev.bestLap;
      flash(`${rec ? '내 신기록! ' : ''}${sec(c.frames)}초`, b ? `AI 베스트보다 ${c.frames < b.frames ? '' : '+'}${((c.frames - b.frames) / 60).toFixed(3)}초` : '완주!');
      hc.over = 1; renderLap();
    } else if (!c.alive) {
      flash(c.result === 'crash' ? '코스 이탈!' : '시간 초과', '잠시 뒤 다시 출발해요');
      hc.over = 1;
    }
  }

  // ---------- 텔레메트리 ----------
  const SV = 'http://www.w3.org/2000/svg';
  const VTOP = 350; // km/h 축 최대
  let tele = null; // { n, xs[], frames } 좌표 캐시
  function el(tag, attrs, parent) {
    const e = document.createElementNS(SV, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function renderTele() {
    const b = ev.bestLap;
    $('teleEmpty').hidden = !!b; $('teleBox').hidden = !b;
    if (!b) { tele = null; renderSectors(); return; }
    const t = b.trace, n = t.length / K;
    const s1 = $('chSpeed'), s2 = $('chPedal');
    const W = s1.clientWidth || 600, L = 40, R = 10;
    const x = p => L + Math.min(1, p / N) * (W - L - R);
    const grid = getComputedStyle(document.body).getPropertyValue('--line').trim();
    // 속도 그래프
    s1.textContent = '';
    const H1 = 190, T1 = 14, B1 = 24, y1 = v => T1 + (1 - Math.min(VTOP, v) / VTOP) * (H1 - T1 - B1);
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
    // 섹터 경계 (기준선)
    for (const k of [1, 2]) {
      const sx = x(k * N / 3);
      el('line', { x1: sx, x2: sx, y1: T1 - 4, y2: H1 - B1, stroke: 'var(--mute)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, s1);
    }
    ['섹터 1', '섹터 2', '섹터 3'].forEach((s, k) => el('text', { x: x((k + 0.5) * N / 3), y: T1 - 2, 'text-anchor': 'middle', fill: 'var(--mute)', 'font-size': 12 }, s1).textContent = s);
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
    up += `L${x(t[(n - 1) * K + 6])} ${mid}Z`; dn += `L${x(t[(n - 1) * K + 6])} ${mid}Z`;
    el('path', { d: up, fill: '#3fa7d6' }, s2);
    el('path', { d: dn, fill: '#e8372c' }, s2);
    el('text', { x: L - 6, y: mid - amp + 10, 'text-anchor': 'end', fill: 'var(--mute)', 'font-size': 12 }, s2).textContent = '가속';
    el('text', { x: L - 6, y: mid + amp - 2, 'text-anchor': 'end', fill: 'var(--mute)', 'font-size': 12 }, s2).textContent = '감속';
    for (const k of [1, 2]) el('line', { x1: x(k * N / 3), x2: x(k * N / 3), y1: T2, y2: H2 - B2, stroke: 'var(--mute)', 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }, s2);
    // 십자선
    const ch1 = el('line', { y1: T1, y2: H1 - B1, stroke: 'var(--ink)', 'stroke-width': 1, opacity: 0 }, s1);
    const dot = el('circle', { r: 5, fill: '#e8372c', stroke: getComputedStyle(document.body).getPropertyValue('--deep').trim(), 'stroke-width': 2, opacity: 0 }, s1);
    const ch2 = el('line', { y1: T2, y2: H2 - B2, stroke: 'var(--ink)', 'stroke-width': 1, opacity: 0 }, s2);
    const xs = []; for (let i = 0; i < n; i++) xs.push(x(t[i * K + 6]));
    tele = { n, xs, x, y1, ch1, ch2, dot, L, W, R };
    renderSectors();
    if (st.cursor !== null) setCursor(st.cursor, false);
  }

  function setCursor(i, tip) {
    st.cursor = i;
    if (!tele || i === null) return;
    const b = ev.bestLap, c = traceCar(b.trace, i), px = tele.xs[Math.min(i, tele.n - 1)];
    for (const l of [tele.ch1, tele.ch2]) { l.setAttribute('x1', px); l.setAttribute('x2', px); l.setAttribute('opacity', 1); }
    tele.dot.setAttribute('cx', px); tele.dot.setAttribute('cy', tele.y1(c.v * F.KMH)); tele.dot.setAttribute('opacity', 1);
    const tp = $('tip');
    if (!tip) { tp.style.opacity = 0; return; }
    tp.textContent = '';
    const row = (strong, label) => {
      const d = document.createElement('div');
      const b1 = document.createElement('b'); b1.textContent = strong;
      const s = document.createElement('span'); s.textContent = ' ' + label;
      d.append(b1, s); tp.appendChild(d);
    };
    row(`${kmh(c.v)} km/h`, `랩 ${Math.round(c.prog / N * 100)}% · ${sec(i)}초`);
    row(c.pedal >= 0 ? `가속 ${Math.round(c.pedal * 100)}%` : `브레이크 ${Math.round(-c.pedal * 100)}%`, '');
    row(Math.abs(c.steer) < 0.05 ? '핸들 직진' : `핸들 ${c.steer < 0 ? '왼쪽' : '오른쪽'} ${Math.round(Math.abs(c.steer) * 100)}%`, '');
    const box = $('teleBox').getBoundingClientRect(), svg = $('chSpeed').getBoundingClientRect();
    const left = svg.left - box.left + px;
    tp.style.left = Math.max(0, Math.min(left + 12, box.width - tp.offsetWidth)) + 'px';
    tp.style.top = (svg.top - box.top + 8) + 'px';
    tp.style.opacity = 1;
  }
  function hideCursor() {
    st.cursor = null;
    $('tip').style.opacity = 0;
    if (tele) for (const e of [tele.ch1, tele.ch2, tele.dot]) e.setAttribute('opacity', 0);
  }
  function nearestFrame(clientX, svg) {
    const r = svg.getBoundingClientRect(), px = clientX - r.left;
    const xs = tele.xs;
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
    if (!b) { tb.innerHTML = '<tr><td colspan="4" class="empty">기록 없음</td></tr>'; return; }
    const t = b.trace, n = t.length / K, cut = [0];
    for (const k of [1, 2]) { let i = 0; while (i < n - 1 && t[i * K + 6] < k * N / 3) i++; cut.push(i); }
    cut.push(n);
    const rows = [0, 1, 2].map(s => {
      let hi = 0, lo = 1e9;
      for (let i = cut[s]; i < cut[s + 1]; i++) { hi = Math.max(hi, t[i * K + 3]); lo = Math.min(lo, t[i * K + 3]); }
      return [`섹터 ${s + 1}`, sec(cut[s + 1] - cut[s]), kmh(hi), kmh(lo)];
    });
    rows.push(['한 바퀴', sec(b.frames), '', '']);
    tb.innerHTML = rows.map(r => `<tr>${r.map(v => `<td>${v}</td>`).join('')}</tr>`).join('');
  }
  function renderLog() {
    const box = $('log');
    if (!st.log.length) { box.textContent = ''; return; }
    const max = st.log[st.log.length - 1].frames;
    box.innerHTML = '<h3 style="margin:0 0 4px">신기록 갱신</h3>' + st.log.slice(0, 12).map(r =>
      `<div class="r"><span>세대 ${r.gen}</span><div class="bar"><i style="width:${(r.frames / max * 100).toFixed(1)}%"></i></div><b class="t">${sec(r.frames)}</b></div>`).join('');
  }

  // ---------- 화면 글자 ----------
  let bannerUntil = 0;
  function flash(big, small) {
    const b = $('banner');
    b.textContent = big;
    const s = document.createElement('small'); s.textContent = small; b.appendChild(s);
    b.classList.add('on');
    bannerUntil = performance.now() + 1500;
  }
  function renderLap() {
    $('lapAi').textContent = ev.bestLap ? sec(ev.bestLap.frames) : '–';
    $('lapMe').textContent = st.human ? sec(st.human) : '–';
    $('lapGen').textContent = ev.bestLap ? `세대 ${ev.bestLap.gen}의 기록 · ${ev.bestLap.frames}프레임` : '초 단위, 1초 = 60프레임';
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
    if (st.mode === 'train') {
      m.textContent = '학습 중';
      info.textContent = heat ? `세대 ${ev.gen + 1} · 남은 차 ${heat.alive}/${heat.cars.length}` : `세대 ${ev.gen + 1}`;
      clock.textContent = heat ? sec(heat.frames) : '0.000';
    } else if (st.mode === 'replay' && rp) {
      m.textContent = '베스트 랩 리플레이';
      info.textContent = `세대 ${ev.bestLap.gen}의 주행`;
      clock.textContent = sec(rp.i);
    } else if (st.mode === 'drive' && hc) {
      m.textContent = '내가 달리기';
      info.textContent = hc.started ? (ev.bestLap ? '흰 차가 AI 고스트예요' : '아직 AI 기록이 없어요') : '↑ 가속 ↓ 브레이크 ← → 핸들. 누르면 출발';
      clock.textContent = sec(hc.car.frames);
    } else {
      m.textContent = ev.gen ? '일시정지' : '대기 중';
      info.textContent = '출발선에서 한 바퀴 돌아오는 시간';
      clock.textContent = '0.000';
    }
  }
  function renderButtons() {
    $('train').textContent = st.mode === 'train' ? '일시정지' : ev.gen ? '학습 계속' : 'AI 학습 시작';
    $('replay').disabled = !ev.bestLap;
    $('replay').textContent = st.mode === 'replay' ? '리플레이 멈춤' : '베스트 랩 리플레이';
    $('drive').textContent = st.mode === 'drive' ? '그만 달리기' : '내가 달리기';
    $('pad').hidden = st.mode !== 'drive';
    ['sp1', 'sp8', 'spT'].forEach(id => $(id).setAttribute('aria-pressed', $(id).dataset.speed === st.speed));
  }

  // ---------- 모드 ----------
  function setMode(m) {
    st.mode = m; rp = null; hc = null;
    hideCursor();
    if (m === 'replay') rp = { i: 0, hold: 0 };
    if (m === 'drive') { newDrive(); document.activeElement?.blur(); }
    renderButtons();
  }
  function resetAll() {
    ev = makeEv(); heat = null; st.log = []; st.lastFin = null;
    lineLayer = null;
    renderTele(); renderLog(); renderLap();
  }

  $('train').onclick = () => setMode(st.mode === 'train' ? 'idle' : 'train');
  $('replay').onclick = () => setMode(st.mode === 'replay' ? 'idle' : 'replay');
  $('drive').onclick = () => setMode(st.mode === 'drive' ? 'idle' : 'drive');
  $('reset').onclick = () => { resetAll(); setMode('idle'); };
  ['sp1', 'sp8', 'spT'].forEach(id => $(id).onclick = () => { st.speed = $(id).dataset.speed; renderButtons(); });
  $('line').onchange = e => { st.line = e.target.checked; };
  $('rays').onchange = e => { st.rays = e.target.checked; };
  $('sigma').oninput = e => { st.sigma = +e.target.value; ev.sigma = st.sigma; $('sigmaV').textContent = st.sigma.toFixed(2); };
  $('size').oninput = e => { st.size = +e.target.value; ev.size = st.size; $('sizeV').textContent = st.size; };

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
        const until = performance.now() + 22;
        while (performance.now() < until) for (let i = 0; i < 20; i++) tickTrain();
      } else {
        const n = ticks * (st.speed === '8' ? 8 : 1);
        for (let i = 0; i < n; i++) tickTrain();
      }
    } else if (st.mode === 'replay' && rp) for (let i = 0; i < ticks; i++) tickReplay();
    else if (st.mode === 'drive' && hc) for (let i = 0; i < ticks; i++) tickDrive();
    if (bannerUntil && now > bannerUntil) { $('banner').classList.remove('on'); bannerUntil = 0; }
    draw();
    renderStats();
    if (st.mode === 'train') { renderLap(); renderButtons(); }
    requestAnimationFrame(frame);
  }

  function start(saved) {
    if (saved && typeof saved === 'object') {
      if (['1', '8', 'turbo'].includes(saved.speed)) st.speed = saved.speed;
      if (typeof saved.line === 'boolean') st.line = saved.line;
      if (typeof saved.rays === 'boolean') st.rays = saved.rays;
      if (saved.sigma >= 0.02 && saved.sigma <= 0.8) st.sigma = saved.sigma;
      if ([10, 20, 30, 40, 50, 60, 70, 80, 90, 100].includes(saved.size)) st.size = saved.size;
      if (Number.isFinite(saved.human)) st.human = saved.human;
    }
    $('line').checked = st.line; $('rays').checked = st.rays;
    $('sigma').value = st.sigma; $('sigmaV').textContent = st.sigma.toFixed(2);
    $('size').value = st.size; $('sizeV').textContent = st.size;
    resetAll();
    renderButtons();
    const roCanvas = new ResizeObserver(resize); roCanvas.observe(cv);
    const roTele = new ResizeObserver(() => renderTele()); roTele.observe($('teleBox').parentElement);
    resize();
    requestAnimationFrame(t => { prev = t; frame(t); });
  }

  window.claude?.hot?.snapshot?.(() => ({ speed: st.speed, line: st.line, rays: st.rays, sigma: st.sigma, size: st.size, human: st.human }));
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
