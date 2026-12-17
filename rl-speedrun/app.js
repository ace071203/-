/* 화면, 버튼, 학습 루프 */
{
  const { LEVEL, ACTIONS, MAX_FRAMES, makeGame, makeAgent } = window.Speedrun;
  const game = makeGame(LEVEL);
  const agent = makeAgent(game);
  const $ = id => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d');
  const TICK = { watch: 55, replay: 75, play: 115 };

  const st = {
    bug: true, heat: false, eps: 0.05, alpha: 0.5, speed: 'fast',
    mode: 'idle',          // idle | train | replay | play
    episodes: 0, recent: [], last: null,
    best: null,            // { frames, inputs, path, clips, ep }
    log: [],               // 신기록 기록
    optimal: null,
    human: null,           // 내 최고 프레임
  };

  // ---------- 그리기 ----------
  let T = 20, dpr = 1, bg = null;
  const C = {
    skyTop: '#ff8a5c', skyMid: '#ffb27a', skyBot: '#ffdcaa', sun: '#fff1cf',
    hill: ['#f5a77c', '#e88a68', '#d46d55'],
    brick: '#9c4630', brickTop: '#e0874f', brickDark: '#6e2e20', mortar: '#7d3624',
    spike: '#eef3f4', spikeShade: '#7a8a91', pole: '#4a2a20', flag: '#12b5a4',
    bot: '#fff3e2', botShade: '#e6cdb4', visor: '#0f3a40', eye: '#7ff5e0', tip: '#ff6a3d',
    trail: 'rgba(15,58,64,', best: '#ff6a3d',
  };

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    T = w / game.W;
    bg = buildBackground(w, h);
  }

  function buildBackground(w, h) {
    const off = document.createElement('canvas');
    off.width = cv.width; off.height = cv.height;
    const g = off.getContext('2d');
    g.scale(dpr, dpr);
    // 하늘
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, C.skyTop); sky.addColorStop(0.55, C.skyMid); sky.addColorStop(1, C.skyBot);
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    g.fillStyle = C.sun; g.globalAlpha = 0.85;
    g.beginPath(); g.arc(w * 0.78, h * 0.2, T * 2.2, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
    // 멀리 있는 메사(언덕) 세 겹
    C.hill.forEach((col, i) => {
      const base = h * (0.42 + i * 0.2);
      g.fillStyle = col;
      g.beginPath(); g.moveTo(0, h);
      g.lineTo(0, base);
      for (let x = 0; x <= w; x += w / 8) {
        const k = Math.sin(x / w * 7 + i * 2.1) * T * 1.6 + Math.cos(x / w * 13 + i) * T * 0.6;
        g.quadraticCurveTo(x + w / 16, base - T * 1.2 + k, x + w / 8, base + k * 0.4);
      }
      g.lineTo(w, h); g.closePath(); g.fill();
    });
    // 타일
    for (let y = 0; y < game.H; y++) for (let x = 0; x < game.W; x++) {
      const c = game.cell(x, y), px = x * T, py = y * T;
      if (c === '#') drawBrick(g, x, y, px, py);
      else if (c === '^') drawSpike(g, px, py);
      else if (c === 'G') drawFlag(g, px, py);
    }
    return off;
  }

  function drawBrick(g, x, y, px, py) {
    const open = !game.solid(x, y - 1);
    g.fillStyle = C.brick; g.fillRect(px, py, T + 0.5, T + 0.5);
    g.fillStyle = C.mortar;
    g.fillRect(px, py + T / 2 - 0.5, T, 1);
    const a = (x + y) % 2 ? 0.25 : 0.75;
    g.fillRect(px + T * a, py, 1, T / 2);
    g.fillRect(px + T * (1 - a), py + T / 2, 1, T / 2);
    if (open) {
      g.fillStyle = C.brickTop; g.fillRect(px, py, T + 0.5, T * 0.24);
      g.fillStyle = 'rgba(255,240,210,.55)'; g.fillRect(px, py, T + 0.5, T * 0.07);
    }
    if (!game.solid(x, y + 1) && y + 1 < game.H) {
      g.fillStyle = C.brickDark; g.fillRect(px, py + T * 0.82, T + 0.5, T * 0.18);
    }
  }
  function drawSpike(g, px, py) {
    for (let i = 0; i < 2; i++) {
      const l = px + i * T / 2, m = l + T / 4, r = l + T / 2;
      g.fillStyle = C.spikeShade;
      g.beginPath(); g.moveTo(l, py + T); g.lineTo(m, py + T * 0.3); g.lineTo(r, py + T); g.fill();
      g.fillStyle = C.spike;
      g.beginPath(); g.moveTo(l, py + T); g.lineTo(m, py + T * 0.3); g.lineTo(m, py + T); g.fill();
    }
  }
  function drawFlag(g, px, py) {
    g.fillStyle = C.pole; g.fillRect(px + T * 0.3, py - T * 1.1, T * 0.12, T * 2.1);
    g.fillStyle = C.flag;
    g.beginPath(); g.moveTo(px + T * 0.42, py - T * 1.05);
    g.quadraticCurveTo(px + T * 1.0, py - T * 0.95, px + T * 1.25, py - T * 0.6);
    g.quadraticCurveTo(px + T * 0.9, py - T * 0.45, px + T * 0.42, py - T * 0.35);
    g.fill();
    g.fillStyle = '#fff3e2';
    g.beginPath(); g.arc(px + T * 0.36, py - T * 1.12, T * 0.12, 0, Math.PI * 2); g.fill();
  }

  // 로봇 캐릭터. (x, y)는 칸 단위 실수 좌표
  function drawBot(x, y, face, air, alpha) {
    const px = x * T, py = y * T, s = T;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(px + s / 2, py + s);
    // 그림자
    if (!air) { ctx.fillStyle = 'rgba(60,20,10,.25)'; ctx.beginPath(); ctx.ellipse(0, -1, s * 0.38, s * 0.09, 0, 0, Math.PI * 2); ctx.fill(); }
    const squash = air ? 1.08 : 1;
    ctx.scale(1 / squash, squash);
    // 다리
    ctx.fillStyle = C.visor;
    ctx.fillRect(-s * 0.26, -s * 0.2, s * 0.16, s * 0.2);
    ctx.fillRect(s * 0.1, -s * 0.2, s * 0.16, s * 0.2);
    // 몸통
    ctx.fillStyle = C.botShade; rr(-s * 0.36, -s * 0.92, s * 0.72, s * 0.76, s * 0.22); ctx.fill();
    ctx.fillStyle = C.bot; rr(-s * 0.36, -s * 0.92, s * 0.62, s * 0.7, s * 0.22); ctx.fill();
    // 바이저와 눈
    ctx.fillStyle = C.visor; rr(-s * 0.26 + face * s * 0.05, -s * 0.78, s * 0.52, s * 0.26, s * 0.12); ctx.fill();
    ctx.fillStyle = C.eye;
    ctx.fillRect(-s * 0.1 + face * s * 0.12, -s * 0.71, s * 0.08, s * 0.12);
    ctx.fillRect(s * 0.06 + face * s * 0.12, -s * 0.71, s * 0.08, s * 0.12);
    // 안테나
    ctx.strokeStyle = C.visor; ctx.lineWidth = Math.max(1, s * 0.06);
    ctx.beginPath(); ctx.moveTo(0, -s * 0.92); ctx.lineTo(-face * s * 0.1, -s * 1.12); ctx.stroke();
    ctx.fillStyle = C.tip; ctx.beginPath(); ctx.arc(-face * s * 0.1, -s * 1.14, s * 0.08, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawPath(path, color, width, dash) {
    if (!path || path.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (dash) ctx.setLineDash(dash.map(d => d * T));
    ctx.beginPath();
    path.forEach((p, i) => {
      const X = (p.x + 0.5) * T, Y = (Math.min(p.y, game.H) + 0.55) * T;
      i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
    });
    ctx.stroke();
    ctx.restore();
  }

  function drawHeat() {
    const v = agent.valueMap();
    ctx.save();
    ctx.font = `${Math.round(T * 0.42)}px "Do Hyeon", sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let y = 0; y < game.H; y++) for (let x = 0; x < game.W; x++) {
      const f = v[y * game.W + x];
      if (f === null || game.cell(x, y) === '#') continue;
      if (f > MAX_FRAMES) ctx.fillStyle = 'rgba(90,10,20,.62)';
      else {
        const k = Math.min(1, f / 90);
        ctx.fillStyle = `hsla(${172 + k * 20},${75 - k * 25}%,${52 - k * 30}%,.7)`;
      }
      ctx.fillRect(x * T, y * T, T, T);
      if (T >= 24 && f <= MAX_FRAMES) {
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.fillText(Math.round(f), (x + 0.5) * T, (y + 0.52) * T);
      }
    }
    ctx.restore();
  }

  // 화면에 보여 줄 캐릭터 애니메이션 상태
  const view = { from: null, to: null, t0: 0, dur: 1, face: 1, air: false, trails: [], dead: null };
  function moveTo(next, dur, now, dx) {
    view.from = view.to || { x: game.start.x, y: game.start.y };
    view.to = { x: next.x, y: next.y };
    view.t0 = now; view.dur = dur;
    if (dx) view.face = dx;
    view.air = !game.solid(next.x, next.y + 1);
  }
  function snap(s) { view.from = view.to = { x: s.x, y: s.y }; view.air = false; }

  function draw(now) {
    const w = cv.width / dpr, h = cv.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (bg) ctx.drawImage(bg, 0, 0, w, h);
    if (st.heat) drawHeat();
    view.trails.forEach((p, i) => drawPath(p, C.trail + (0.12 + 0.1 * i) + ')', Math.max(2, T * 0.12)));
    if (st.best && st.mode !== 'play') drawPath(st.best.path, C.best, Math.max(2, T * 0.14), [0.35, 0.3]);
    if (view.to) {
      const k = Math.min(1, (now - view.t0) / view.dur);
      const x = view.from.x + (view.to.x - view.from.x) * k;
      const y = view.from.y + (view.to.y - view.from.y) * k;
      if (y < game.H) drawBot(x, y, view.face, view.air, 1);
    }
    if (view.dead && now - view.dead.t < 700) {
      const d = view.dead, X = (d.x + 0.5) * T, Y = (Math.min(d.y, game.H - 1) + 0.5) * T, r = T * 0.45;
      ctx.strokeStyle = '#ff3b2f'; ctx.lineWidth = Math.max(2, T * 0.14); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(X - r, Y - r); ctx.lineTo(X + r, Y + r); ctx.moveTo(X + r, Y - r); ctx.lineTo(X - r, Y + r); ctx.stroke();
    }
  }

  // ---------- 학습 ----------
  let ep = null, lastTick = 0;

  function finishEpisode(e, now) {
    st.episodes++;
    st.recent.push(e.result === 'goal' ? 1 : 0);
    if (st.recent.length > 100) st.recent.shift();
    st.last = e;
    if (e.result === 'goal' && (!st.best || e.frames < st.best.frames)) {
      st.best = { frames: e.frames, inputs: e.inputs.slice(), path: e.path.slice(), clips: e.clips, ep: st.episodes };
      st.log.unshift({ ep: st.episodes, frames: e.frames, clips: e.clips });
      renderMovie(); renderLog();
      const opt = st.optimal && e.frames === st.optimal.frames;
      flash(opt ? `이론상 최적 달성! ${e.frames}프레임` : `신기록! ${e.frames}프레임`,
        e.clips ? `바닥 뚫기 ${e.clips}번 사용` : `에피소드 ${st.episodes.toLocaleString()}`, now);
    }
  }

  function trainStep(now) {
    if (st.speed === 'watch') {
      if (now - lastTick < TICK.watch) return;
      lastTick = now;
      if (!ep) { ep = agent.begin(opts()); snap(game.start); view.trails = []; }
      const n = ep.tick();
      moveTo(n, TICK.watch, now, ACTIONS[ep.inputs[ep.inputs.length - 1]].dx);
      if (ep.done) {
        if (ep.result === 'dead') view.dead = { x: n.x, y: n.y, t: now };
        view.trails = [ep.path];
        finishEpisode(ep, now);
        ep = null;
      }
    } else {
      ep = null;
      const n = st.speed === 'fast' ? 1 : 40;
      let e;
      for (let i = 0; i < n; i++) { e = agent.episode(opts()); finishEpisode(e, now); }
      view.trails.push(e.path);
      if (view.trails.length > 5) view.trails.shift();
      const p = e.path[e.path.length - 1];
      view.from = view.to = { x: p.x, y: p.y };
      view.air = false;
    }
  }
  const opts = () => ({ eps: st.eps, alpha: st.alpha, bug: st.bug, learn: true });

  // ---------- 리플레이 ----------
  let rp = null;
  function replayStep(now) {
    if (now - lastTick < TICK.replay) return;
    lastTick = now;
    if (!rp) return;
    if (rp.i >= rp.inputs.length) {
      if (now - rp.endAt > 900) { rp.i = 0; rp.s = game.start; snap(game.start); }
      return;
    }
    const a = rp.inputs[rp.i];
    rp.s = game.step(rp.s, a, st.bug);
    moveTo(rp.s, TICK.replay, now, ACTIONS[a].dx);
    rp.i++;
    if (rp.i >= rp.inputs.length) rp.endAt = now;
    markChip(rp.i - 1);
  }

  // ---------- 직접 플레이 ----------
  const keys = { l: false, r: false, j: false };
  let hp = null;
  function playStep(now) {
    if (!hp || now - lastTick < TICK.play) return;
    lastTick = now;
    if (hp.over) {
      if (now - hp.overAt > 900) newHumanRun();
      return;
    }
    const dx = keys.r && !keys.l ? 1 : keys.l && !keys.r ? -1 : 0;
    if (!hp.started) {
      if (!dx && !keys.j) return;
      hp.started = true;
    }
    const a = ACTIONS.findIndex(A => A.dx === dx && A.j === (keys.j ? 1 : 0));
    hp.s = game.step(hp.s, a, st.bug);
    hp.frames++;
    hp.path.push({ x: hp.s.x, y: hp.s.y });
    moveTo(hp.s, TICK.play, now, dx);
    if (hp.s.ev === 'goal') {
      hp.over = true; hp.overAt = now;
      const rec = !st.human || hp.frames < st.human;
      if (rec) st.human = hp.frames;
      flash(rec ? `내 신기록! ${hp.frames}프레임` : `완주! ${hp.frames}프레임`, `내 최고 ${st.human}프레임`, now);
    } else if (hp.s.ev === 'dead') {
      hp.over = true; hp.overAt = now;
      view.dead = { x: hp.s.x, y: hp.s.y, t: now };
    } else if (hp.frames >= MAX_FRAMES) {
      hp.over = true; hp.overAt = now;
      flash('시간 초과', '200프레임 안에 들어와야 해요', now);
    }
    view.trails = [hp.path];
  }
  function newHumanRun() {
    hp = { s: game.start, frames: 0, path: [{ x: game.start.x, y: game.start.y }], started: false, over: false };
    snap(game.start);
    view.trails = [];
  }

  // ---------- 화면 글자 ----------
  let bannerUntil = 0;
  function flash(big, small, now) {
    const b = $('banner');
    b.textContent = big;
    const s = document.createElement('small'); s.textContent = small; b.appendChild(s);
    b.classList.add('on');
    bannerUntil = now + 1400;
  }

  const fmt = n => n == null ? '–' : n.toLocaleString();
  const pct = f => f == null ? '0%' : Math.min(100, f / MAX_FRAMES * 100) + '%';
  function renderBoard() {
    $('recAi').textContent = st.best ? st.best.frames : '–';
    $('recOpt').textContent = st.optimal ? st.optimal.frames : '없음';
    $('recMe').textContent = st.human ?? '–';
    $('barAi').style.width = pct(st.best && st.best.frames);
    $('barOpt').style.width = pct(st.optimal && st.optimal.frames);
    $('barMe').style.width = pct(st.human);
  }
  function renderStats() {
    $('stEp').textContent = fmt(st.episodes);
    const r = st.recent.length ? st.recent.reduce((a, b) => a + b, 0) / st.recent.length : 0;
    $('stRate').textContent = Math.round(r * 100) + '%';
    const l = st.last;
    $('stLast').textContent = !l ? '–' : l.result === 'goal' ? l.frames + 'F' : l.result === 'dead' ? '사망' : '시간 초과';
    const m = $('hudMode'), info = $('hudInfo');
    m.classList.toggle('hot', st.mode === 'train');
    if (st.mode === 'train') {
      m.textContent = '학습 중';
      info.textContent = st.speed === 'watch' && ep ? `에피소드 ${fmt(st.episodes + 1)} · ${ep.frames}프레임` : `에피소드 ${fmt(st.episodes)}`;
    } else if (st.mode === 'replay' && rp) {
      m.textContent = '최고기록 리플레이';
      info.textContent = `${rp.i} / ${rp.inputs.length}프레임`;
    } else if (st.mode === 'play' && hp) {
      m.textContent = '직접 플레이';
      info.textContent = hp.started ? `${hp.frames}프레임` : '← → 이동, 스페이스 점프. 누르면 시작';
    } else {
      m.textContent = st.episodes ? '일시정지' : '대기 중';
      info.textContent = '출발 → 깃발까지 최단 프레임';
    }
  }
  function renderMovie() {
    const box = $('chips');
    if (!st.best) { box.innerHTML = '<span class="empty">아직 완주한 기록이 없어요. AI 학습을 시작해 보세요.</span>'; return; }
    box.innerHTML = st.best.inputs.map((a, i) =>
      (i % 10 === 0 ? `<span class="f">${i + 1}</span>` : '') +
      `<span class="${ACTIONS[a].j ? 'j' : ''}" data-i="${i}" title="${i + 1}프레임">${ACTIONS[a].key}</span>`).join('');
  }
  let lit = null;
  function markChip(i) {
    if (lit) lit.classList.remove('now');
    lit = $('chips').querySelector(`[data-i="${i}"]`);
    if (lit) lit.classList.add('now');
  }
  function renderLog() {
    const box = $('log');
    if (!st.log.length) { box.innerHTML = '<span class="empty">기록이 생기면 여기에 쌓여요.</span>'; return; }
    box.innerHTML = st.log.slice(0, 14).map(r =>
      `<div class="r${r.clips ? ' clip' : ''}"><span>에피소드 ${r.ep.toLocaleString()}</span><div class="bar"><i style="width:${r.frames / MAX_FRAMES * 100}%"></i></div><b>${r.frames}F</b></div>`).join('');
  }
  function renderButtons() {
    const t = $('train');
    t.textContent = st.mode === 'train' ? '일시정지' : st.episodes ? '학습 계속' : 'AI 학습 시작';
    $('replay').disabled = !st.best;
    $('replay').textContent = st.mode === 'replay' ? '리플레이 멈춤' : '최고기록 리플레이';
    $('play').textContent = st.mode === 'play' ? '플레이 그만하기' : '내가 해보기';
    $('pad').hidden = st.mode !== 'play';
    ['spWatch', 'spFast', 'spTurbo'].forEach(id => $(id).setAttribute('aria-pressed', $(id).dataset.speed === st.speed));
  }

  // ---------- 모드 전환 ----------
  function setMode(m) {
    st.mode = m;
    ep = null; rp = null; hp = null; lastTick = 0;
    if (m === 'replay') {
      rp = { inputs: st.best.inputs, i: 0, s: game.start, endAt: 0 };
      snap(game.start); view.trails = [];
    }
    if (m === 'play') { newHumanRun(); document.activeElement?.blur(); }
    if (m === 'idle' || m === 'train') { if (lit) lit.classList.remove('now'); }
    renderButtons();
  }
  function resetAgent() {
    agent.reset();
    Object.assign(st, { episodes: 0, recent: [], last: null, best: null, log: [] });
    st.optimal = game.solve(st.bug);
    view.trails = []; snap(game.start);
    renderBoard(); renderMovie(); renderLog();
  }

  $('train').onclick = () => setMode(st.mode === 'train' ? 'idle' : 'train');
  $('replay').onclick = () => setMode(st.mode === 'replay' ? 'idle' : 'replay');
  $('play').onclick = () => setMode(st.mode === 'play' ? 'idle' : 'play');
  $('reset').onclick = () => { resetAgent(); setMode('idle'); };
  ['spWatch', 'spFast', 'spTurbo'].forEach(id => $(id).onclick = () => {
    st.speed = $(id).dataset.speed; ep = null; view.trails = [];
    renderButtons();
  });
  $('bug').onchange = e => { st.bug = e.target.checked; st.human = null; resetAgent(); setMode(st.mode === 'train' ? 'train' : 'idle'); };
  $('heat').onchange = e => { st.heat = e.target.checked; };
  $('eps').oninput = e => { st.eps = +e.target.value; $('epsV').textContent = st.eps.toFixed(2); };
  $('alpha').oninput = e => { st.alpha = +e.target.value; $('alphaV').textContent = st.alpha.toFixed(2); };

  const keyMap = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', Space: 'j', ArrowUp: 'j', KeyZ: 'j', KeyW: 'j' };
  addEventListener('keydown', e => {
    const k = keyMap[e.code];
    if (st.mode !== 'play' || !k) return;
    e.preventDefault(); keys[k] = true;
  });
  addEventListener('keyup', e => {
    const k = keyMap[e.code];
    if (!k) return;
    keys[k] = false;
    if (st.mode === 'play') e.preventDefault();
  });
  addEventListener('blur', () => { keys.l = keys.r = keys.j = false; });
  [['padL', 'l'], ['padR', 'r'], ['padJ', 'j']].forEach(([id, k]) => {
    const b = $(id);
    b.addEventListener('pointerdown', e => { e.preventDefault(); keys[k] = true; b.setPointerCapture?.(e.pointerId); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => b.addEventListener(t, () => { keys[k] = false; }));
    b.addEventListener('contextmenu', e => e.preventDefault());
  });

  // ---------- 메인 루프 ----------
  function frame(now) {
    if (st.mode === 'train') trainStep(now);
    else if (st.mode === 'replay') replayStep(now);
    else if (st.mode === 'play') playStep(now);
    if (bannerUntil && now > bannerUntil) { $('banner').classList.remove('on'); bannerUntil = 0; }
    draw(now);
    renderStats();
    if (st.mode === 'train') renderBoard();
    requestAnimationFrame(frame);
  }

  function start(saved) {
    if (saved && typeof saved === 'object') {
      if (typeof saved.bug === 'boolean') st.bug = saved.bug;
      if (typeof saved.heat === 'boolean') st.heat = saved.heat;
      if (['watch', 'fast', 'turbo'].includes(saved.speed)) st.speed = saved.speed;
      if (saved.eps >= 0 && saved.eps <= 0.5) st.eps = saved.eps;
      if (saved.alpha >= 0.05 && saved.alpha <= 1) st.alpha = saved.alpha;
      if (Number.isFinite(saved.human)) st.human = saved.human;
    }
    $('bug').checked = st.bug; $('heat').checked = st.heat;
    $('eps').value = st.eps; $('epsV').textContent = st.eps.toFixed(2);
    $('alpha').value = st.alpha; $('alphaV').textContent = st.alpha.toFixed(2);
    const human = st.human;
    resetAgent();
    st.human = human;
    renderBoard(); renderButtons();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    resize();
    requestAnimationFrame(frame);
  }

  window.claude?.hot?.snapshot?.(() => ({ bug: st.bug, heat: st.heat, speed: st.speed, eps: st.eps, alpha: st.alpha, human: st.human }));
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
