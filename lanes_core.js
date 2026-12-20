// lanes_core.js — логика игры «Три полосы» (раннер вбок), без DOM и canvas.
// Браузер: window.LanesCore, node: require('./lanes_core.js')
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LanesCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LANES = 3;
  const SPEED_BASE = 230;     // px/s в начале забега
  const SPEED_RAMP = 5.5;     // px/s за секунду
  const SPEED_CAP = 440;
  const GAP_START = 470;      // px между девушкой и другом
  const GAP_MAX = 640;
  const GAP_DRAIN = 9.5;      // px/s — он чуть быстрее и подбирается
  const CATCH_GAP = 26;       // на этом просвете — поймал
  const STUMBLE_T = 0.85;     // сек спотыкания
  const STUMBLE_FACTOR = 0.3; // доля скорости во время спотыкания
  const FLOWER_GAP = 42;      // букет добавляет просвет (он засмотрелся)
  const LANE_RATE = 5.5;      // полос в секунду при перестроении
  const M_PER_PX = 1 / 32;    // пиксели → метры

  const OBSTACLES = [
    { kind: 'cone', hw: 13 },
    { kind: 'bush', hw: 22 },
    { kind: 'bench', hw: 28 },
    { kind: 'puddle', hw: 24 },
  ];

  function createSim(opts) {
    opts = opts || {};
    return {
      rng: opts.rng || Math.random,
      viewW: opts.viewW || 390,
      time: 0,
      speed: SPEED_BASE,
      mode: 'play',              // play | caught
      caughtAt: undefined,
      gap: GAP_START,
      meters: 0,
      flowers: 0,
      stumbles: 0,
      player: { x: 0, lane: 1, targetLane: 1, stumbleT: 0, hitT: 0 },
      obstacles: [],
      pickups: [],
      events: [],
      obsT: 0.5,
      flowerT: 1.1,
    };
  }

  function pushEvent(s, ev) {
    s.events.push(ev);
    if (s.events.length > 30) s.events.splice(0, s.events.length - 30);
  }

  function laneBusy(s, lane, x, halfWindow) {
    for (const o of s.obstacles) {
      if (o.lane === lane && Math.abs(o.x - x) < halfWindow) return true;
    }
    return false;
  }

  function spawnObstacle(s, ahead) {
    if (ahead === undefined) ahead = s.player.x + s.viewW + 150;
    const win = 200;
    const free = [];
    for (let l = 0; l < LANES; l++) if (!laneBusy(s, l, ahead, win)) free.push(l);
    if (!free.length) return null;
    const lane = free[Math.floor(s.rng() * free.length)];
    const t = OBSTACLES[Math.floor(s.rng() * OBSTACLES.length)];
    s.obstacles.push({ x: ahead, lane: lane, kind: t.kind, hw: t.hw, hit: false });
    return ahead;
  }

  function spawnPickup(s) {
    const ahead = s.player.x + s.viewW + 170 + s.rng() * 140;
    const free = [];
    for (let l = 0; l < LANES; l++) {
      if (!laneBusy(s, l, ahead, 130) && !laneBusy(s, l, ahead + 120, 110)) free.push(l);
    }
    if (!free.length) return false;
    s.pickups.push({ x: ahead, lane: free[Math.floor(s.rng() * free.length)], taken: false });
    return true;
  }

  // Свайп: dir = -1 (вверх, дальняя полоса) или +1 (вниз, ближняя полоса)
  function swipe(s, dir) {
    if (s.mode !== 'play') return false;
    const p = s.player;
    const next = Math.max(0, Math.min(LANES - 1, p.targetLane + (dir < 0 ? -1 : 1)));
    if (next === p.targetLane) return false;
    p.targetLane = next;
    return true;
  }

  function step(s, dt) {
    if (s.mode !== 'play') return;
    s.time += dt;
    const p = s.player;

    s.speed = Math.min(SPEED_CAP, SPEED_BASE + SPEED_RAMP * s.time);

    // перестроение между полосами
    const dl = p.targetLane - p.lane;
    const mv = LANE_RATE * dt;
    p.lane += Math.max(-mv, Math.min(mv, dl));

    // скорость и просвет до друга
    let factor = 1;
    if (p.stumbleT > 0) {
      p.stumbleT = Math.max(0, p.stumbleT - dt);
      factor = STUMBLE_FACTOR;
    }
    p.hitT = Math.max(0, p.hitT - dt);

    const cur = s.speed * factor;
    p.x += cur * dt;

    if (factor < 1) s.gap -= s.speed * (1 - factor) * dt;
    else s.gap -= GAP_DRAIN * dt;
    if (s.gap > GAP_MAX) s.gap = GAP_MAX;

    // спавн препятствий
    s.obsT -= dt;
    if (s.obsT <= 0) {
      const ahead = spawnObstacle(s);
      // иногда впереди перекрыты две полосы из трёх (третья всегда свободна)
      if (ahead !== null && s.time > 12 && s.rng() < Math.min(0.5, (s.time - 12) / 90)) {
        spawnObstacle(s, ahead);
      }
      s.obsT = Math.max(0.62, 1.05 - s.time * 0.006);
    }
    // спавн букетов
    s.flowerT -= dt;
    if (s.flowerT <= 0) {
      spawnPickup(s);
      s.flowerT = 1.7;
    }

    // столкновения с препятствиями
    for (const o of s.obstacles) {
      if (o.hit) continue;
      if (Math.abs(o.x - p.x) < o.hw + 10 && Math.abs(o.lane - p.lane) < 0.42 && p.hitT <= 0) {
        o.hit = true;
        p.stumbleT = STUMBLE_T;
        p.hitT = 1.0;
        s.stumbles++;
        pushEvent(s, { type: 'stumble', x: o.x, lane: o.lane });
      }
    }

    // сбор букетов
    for (const f of s.pickups) {
      if (f.taken) continue;
      if (Math.abs(f.x - p.x) < 28 && Math.abs(f.lane - p.lane) < 0.45) {
        f.taken = true;
        s.flowers++;
        s.gap = Math.min(GAP_MAX, s.gap + FLOWER_GAP);
        pushEvent(s, { type: 'flower', x: f.x, lane: f.lane });
      }
    }

    // чистка позади
    s.obstacles = s.obstacles.filter(function (o) { return o.x > p.x - 260; });
    s.pickups = s.pickups.filter(function (f) { return !f.taken && f.x > p.x - 120; });

    s.meters = Math.floor(p.x * M_PER_PX);

    if (s.gap <= CATCH_GAP) {
      s.gap = CATCH_GAP;
      s.mode = 'caught';
      s.caughtAt = s.time;
      pushEvent(s, { type: 'caught' });
    }
  }

  function obstacleBusy(s, lane, fromX, toX) {
    const px = s.player.x;
    for (const o of s.obstacles) {
      const d = o.x - px;
      if (o.lane === lane && d > fromX && d < toX) return true;
    }
    return false;
  }

  // Бот для теста баланса: перестраивается, если в его полосе впереди препятствие.
  // Возвращает -1/+1 (свайп) или 0.
  function botInput(s) {
    const p = s.player;
    if (p.targetLane !== p.lane) return 0;
    if (!obstacleBusy(s, p.targetLane, -20, 270)) return 0;
    const opts = [];
    if (p.targetLane > 0) opts.push(p.targetLane - 1);
    if (p.targetLane < LANES - 1) opts.push(p.targetLane + 1);
    let best = null;
    for (const l of opts) {
      if (obstacleBusy(s, l, -30, 300)) continue;
      let score = 0;
      for (const f of s.pickups) {
        if (f.lane === l && f.x - p.x > 0 && f.x - p.x < 320) score++;
      }
      if (!best || score > best.score) best = { lane: l, score: score };
    }
    if (best) return best.lane - p.targetLane;
    return 0;
  }

  return {
    LANES: LANES,
    SPEED_BASE: SPEED_BASE,
    SPEED_RAMP: SPEED_RAMP,
    SPEED_CAP: SPEED_CAP,
    GAP_START: GAP_START,
    GAP_MAX: GAP_MAX,
    GAP_DRAIN: GAP_DRAIN,
    CATCH_GAP: CATCH_GAP,
    STUMBLE_T: STUMBLE_T,
    FLOWER_GAP: FLOWER_GAP,
    OBSTACLES: OBSTACLES,
    createSim: createSim,
    step: step,
    swipe: swipe,
    botInput: botInput,
  };
});
