/* AI 스피드러너: 게임 + 강화학습(Q-learning) 엔진
 * 브라우저(<script src>)와 Node(require) 양쪽에서 돌아갑니다.
 *
 * 1. 게임: 칸 단위 플랫포머. 한 번의 step = 1프레임.
 * 2. 에이전트: 표 기반 Q-learning. 보상은 프레임마다 -1이라서
 *    Q값은 곧 "골까지 남은 프레임 수"의 음수가 됩니다.
 * 3. BFS: 게임이 결정론적이라 모든 경우를 다 따져서 이론상 최고기록을 구할 수 있어요.
 *    (실제 TAS도 이렇게 '무차별 탐색'을 많이 씁니다.)
 */
(function (root) {
  'use strict';

  // 맵: # 벽/바닥, ^ 가시, S 출발, G 골, . 빈칸
  const LEVEL = [
    '################################',
    '#..............................#',
    '#..............................#',
    '#..............................#',
    '#..............................#',
    '#..............................#',
    '#.S...#.........^^.............#',
    '###########################....#',
    '#..............................#',
    '#..............................#',
    '#..............................#',
    '#....^^.......#........^^......#',
    '#...############################',
    '#..............................#',
    '#..............................#',
    '#..............................#',
    '#..............................#',
    '#.......^^^..........^^......G.#',
    '################################',
    '################################',
  ];

  // 행동 6가지 = 패드 입력 조합
  const ACTIONS = [
    { dx: 0, j: 0, key: '·' },
    { dx: -1, j: 0, key: '←' },
    { dx: 1, j: 0, key: '→' },
    { dx: 0, j: 1, key: 'J' },
    { dx: -1, j: 1, key: '←J' },
    { dx: 1, j: 1, key: '→J' },
  ];
  const NA = ACTIONS.length;
  const JUMP = 2;            // 점프 순간 위로 2칸/프레임
  const VMIN = -2, VMAX = 3; // 세로 속도 범위 (아래가 +)
  const NV = VMAX - VMIN + 1;
  const MAX_FRAMES = 200;    // 이 안에 못 들어오면 타임아웃
  const R_STEP = -1;         // 프레임마다 -1 → 빨리 끝낼수록 이득
  const R_DEATH = -300;      // 죽으면 큰 벌점

  function makeGame(rows) {
    const H = rows.length, W = rows[0].length;
    let start = null;
    rows.forEach((r, y) => {
      const x = r.indexOf('S');
      if (x >= 0) start = { x, y, vy: 0 };
    });
    const cell = (x, y) => (y < 0 || x < 0 || x >= W) ? '#' : (y >= H ? '.' : rows[y][x]);
    const solid = (x, y) => cell(x, y) === '#';
    const nStates = W * H * NV;
    const encode = s => (s.y * W + s.x) * NV + (s.vy - VMIN);

    // 한 프레임 진행. bug=true면 '얇은 바닥 뚫기' 버그가 살아 있음
    function step(s, a, bug) {
      let x = s.x, y = s.y, vy = s.vy, clip = false;
      const A = ACTIONS[a];
      const touch = () => {
        if (y >= H) return 'dead'; // 화면 밖으로 떨어짐
        const c = cell(x, y);
        return c === '^' ? 'dead' : c === 'G' ? 'goal' : null;
      };
      const end = ev => ({ x, y, vy, ev, clip });

      // 1) 좌우로 1칸
      if (A.dx && !solid(x + A.dx, y)) {
        x += A.dx;
        const ev = touch();
        if (ev) return end(ev);
      }
      // 2) 점프는 발밑이 바닥일 때만
      if (A.j && solid(x, y + 1)) vy = -JUMP;
      // 3) 위아래 이동
      if (bug && vy === VMAX && !solid(x, y + vy)) {
        // 버그! 최대 낙하 속도에서는 '도착 칸'만 검사한다.
        // 그래서 사이에 얇은 바닥이 있어도 그냥 통과해 버린다.
        for (let k = 1; k < vy; k++) if (solid(x, y + k)) clip = true;
        y += vy;
        const ev = touch();
        if (ev) return end(ev);
      } else {
        const d = Math.sign(vy);
        for (let k = 0; k < Math.abs(vy); k++) {
          if (solid(x, y + d)) { vy = 0; break; } // 착지하거나 천장에 박음
          y += d;
          const ev = touch();
          if (ev) return end(ev);
        }
      }
      // 4) 중력
      vy = solid(x, y + 1) ? 0 : Math.min(vy + 1, VMAX);
      return end(null);
    }

    // BFS: 가능한 모든 입력을 다 따져서 최단 프레임을 구한다
    function solve(bug) {
      const prev = new Int32Array(nStates).fill(-2);
      const how = new Int8Array(nStates);
      const i0 = encode(start);
      prev[i0] = -1;
      let frontier = [start];
      for (let depth = 1; depth <= MAX_FRAMES && frontier.length; depth++) {
        const next = [];
        for (const s of frontier) {
          const si = encode(s);
          for (let a = 0; a < NA; a++) {
            const r = step(s, a, bug);
            if (r.ev === 'goal') {
              const inputs = [a];
              for (let i = si; prev[i] !== -1; i = prev[i]) inputs.unshift(how[i]);
              return { frames: depth, inputs };
            }
            if (r.ev) continue;
            const ni = encode(r);
            if (prev[ni] !== -2) continue;
            prev[ni] = si;
            how[ni] = a;
            next.push(r);
          }
        }
        frontier = next;
      }
      return null;
    }

    // 입력 기록을 그대로 다시 재생 (TAS 무비 파일처럼)
    function replay(inputs, bug) {
      let s = start, clips = 0, ev = null;
      const path = [{ x: s.x, y: s.y }];
      for (const a of inputs) {
        s = step(s, a, bug);
        path.push({ x: s.x, y: s.y });
        if (s.clip) clips++;
        if (s.ev) { ev = s.ev; break; }
      }
      return { path, clips, ev };
    }

    return { rows, W, H, start, cell, solid, nStates, encode, step, solve, replay };
  }

  function makeAgent(game) {
    // Q표. 0으로 시작 = '아직 안 해본 건 좋을지도 몰라'라는 낙관적 초기값 → 알아서 탐험함
    const Q = new Float32Array(game.nStates * NA);
    const tried = new Uint8Array(game.nStates * NA); // 한 번이라도 눌러 본 (상태, 버튼)

    function maxQ(si) {
      let m = -Infinity;
      for (let a = 0; a < NA; a++) m = Math.max(m, Q[si * NA + a]);
      return m;
    }
    function greedy(si) {
      let best = -Infinity, pick = 0, ties = 0;
      for (let a = 0; a < NA; a++) {
        const q = Q[si * NA + a];
        if (q > best) { best = q; pick = a; ties = 1; }
        else if (q === best && Math.random() * ++ties < 1) pick = a;
      }
      return pick;
    }

    // 한 에피소드를 한 프레임씩 진행시키는 러너
    function begin(opt) {
      const ep = {
        s: game.start, frames: 0, inputs: [], path: [{ x: game.start.x, y: game.start.y }],
        clips: 0, result: null, done: false,
      };
      ep.tick = function () {
        const s = ep.s, si = game.encode(s);
        const a = Math.random() < opt.eps ? (Math.random() * NA) | 0 : greedy(si);
        tried[si * NA + a] = 1;
        const n = game.step(s, a, opt.bug);
        ep.frames++;
        ep.inputs.push(a);
        ep.path.push({ x: n.x, y: n.y });
        if (n.clip) ep.clips++;
        const r = R_STEP + (n.ev === 'dead' ? R_DEATH : 0);
        if (opt.learn) {
          // Q-learning 업데이트: Q(s,a) ← Q(s,a) + α·[r + max Q(s′,·) − Q(s,a)]
          const target = r + (n.ev ? 0 : maxQ(game.encode(n)));
          Q[si * NA + a] += opt.alpha * (target - Q[si * NA + a]);
        }
        ep.s = n;
        if (n.ev) { ep.result = n.ev; ep.done = true; }
        else if (ep.frames >= MAX_FRAMES) { ep.result = 'timeout'; ep.done = true; }
        return n;
      };
      return ep;
    }
    function episode(opt) {
      const ep = begin(opt);
      while (!ep.done) ep.tick();
      return ep;
    }

    // 칸마다 'AI가 생각하는 골까지 남은 프레임' (눌러 본 버튼만 따짐, 가본 적 없으면 null)
    function valueMap() {
      const out = [];
      for (let y = 0; y < game.H; y++) for (let x = 0; x < game.W; x++) {
        let v = null;
        for (let k = 0; k < NV; k++) {
          const si = (y * game.W + x) * NV + k;
          for (let a = 0; a < NA; a++) {
            if (tried[si * NA + a]) v = v === null ? Q[si * NA + a] : Math.max(v, Q[si * NA + a]);
          }
        }
        out.push(v === null ? null : -v);
      }
      return out;
    }

    function reset() { Q.fill(0); tried.fill(0); }
    return { Q, begin, episode, greedy, valueMap, reset };
  }

  const api = { LEVEL, ACTIONS, MAX_FRAMES, R_DEATH, makeGame, makeAgent };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Speedrun = api;
})(this);
