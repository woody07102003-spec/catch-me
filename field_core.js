// field_core.js — логика игры «Поле» (погоня на лужайке), без DOM и canvas.
// Браузер: window.FieldCore, node: require('./field_core.js')
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FieldCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const GIRL_SPEED = 214;      // px/s — скорость девушки
  const CHASER_BASE = 90;      // px/s — друг на старте
  const CHASER_RAMP = 5.6;     // px/s прибавляет каждую секунду
  const CHASER_CAP = 232;      // px/s — предел (быстрее девушки)
  const CATCH_R = 32;          // дистанция между центрами, на которой «поймал»
  const FLOWER_PICK = 27;
  const FLOWER_R = 15;
  const FLOWER_EVERY = 1.15;   // сек между цветами
  const FLOWER_MAX = 5;        // одновременно на поле

  function createSim(opts) {
    opts = opts || {};
    const w = opts.w || 390;
    const h = opts.h || 844;
    return {
      w: w, h: h,
      rng: opts.rng || Math.random,
      padTop: opts.padTop !== undefined ? opts.padTop : 84,
      padBottom: opts.padBottom !== undefined ? opts.padBottom : 96,
      padSide: opts.padSide !== undefined ? opts.padSide : 26,
      time: 0,
      mode: 'play',                // play | caught
      flowers: 0,
      caughtAt: undefined,
      flowerT: 0.35,
      player: { x: w * 0.5, y: h * 0.58, r: 13, dirX: 0, dirY: -1 },
      chaser: { x: w * 0.24, y: h * 0.26, r: 19, dirX: 0, dirY: 1, speed: CHASER_BASE },
      pickups: [],
      particles: [],
    };
  }

  function bounds(s) {
    return { x0: s.padSide, x1: s.w - s.padSide, y0: s.padTop, y1: s.h - s.padBottom };
  }

  function clampPos(s, x, y, r) {
    const b = bounds(s);
    return {
      x: Math.max(b.x0 + r, Math.min(b.x1 - r, x)),
      y: Math.max(b.y0 + r, Math.min(b.y1 - r, y)),
    };
  }

  function spawnFlower(s) {
    const b = bounds(s);
    for (let tryN = 0; tryN < 14; tryN++) {
      const x = b.x0 + 24 + s.rng() * Math.max(1, (b.x1 - b.x0 - 48));
      const y = b.y0 + 24 + s.rng() * Math.max(1, (b.y1 - b.y0 - 48));
      if (Math.hypot(x - s.player.x, y - s.player.y) < 70) continue;
      if (Math.hypot(x - s.chaser.x, y - s.chaser.y) < 70) continue;
      let near = false;
      for (const f of s.pickups) if (Math.hypot(x - f.x, y - f.y) < 64) near = true;
      if (near) continue;
      s.pickups.push({ x: x, y: y, r: FLOWER_R, kind: Math.floor(s.rng() * 3), t: 0 });
      return true;
    }
    return false;
  }

  function burst(s, x, y, color, n) {
    for (let i = 0; i < (n || 6); i++) {
      const a = s.rng() * Math.PI * 2;
      const sp = 70 + s.rng() * 150;
      s.particles.push({
        x: x, y: y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0.4 + s.rng() * 0.25, maxLife: 0.65,
        color: color,
      });
    }
  }

  // input = {x, y} — направление джойстика, |v| <= 1 (или null — девушка стоит)
  function step(s, dt, input) {
    if (s.mode !== 'play') return;
    s.time += dt;
    const p = s.player, c = s.chaser;

    // ── девушка ─────────────────────────────────────────────────────
    let ix = input ? (input.x || 0) : 0;
    let iy = input ? (input.y || 0) : 0;
    const il = Math.hypot(ix, iy);
    if (il > 1) { ix /= il; iy /= il; }
    if (il > 0.06) { p.dirX = ix / il; p.dirY = iy / il; }
    const np = clampPos(s, p.x + ix * GIRL_SPEED * dt, p.y + iy * GIRL_SPEED * dt, p.r);
    p.x = np.x; p.y = np.y;

    // ── цветы: появляются и собираются ──────────────────────────────
    s.flowerT -= dt;
    if (s.flowerT <= 0 && s.pickups.length < FLOWER_MAX) {
      spawnFlower(s);
      s.flowerT = FLOWER_EVERY;
    }
    for (let i = s.pickups.length - 1; i >= 0; i--) {
      const f = s.pickups[i];
      f.t += dt;
      if (Math.hypot(f.x - p.x, f.y - p.y) < FLOWER_PICK) {
        s.pickups.splice(i, 1);
        s.flowers++;
        burst(s, f.x, f.y, '#ff5c8a', 8);
      }
    }

    // ── друг: идёт прямо на девушку и постепенно разгоняется ────────
    c.speed = Math.min(CHASER_CAP, CHASER_BASE + CHASER_RAMP * s.time);
    const dx = p.x - c.x, dy = p.y - c.y;
    const d = Math.hypot(dx, dy) || 1;
    c.dirX = dx / d; c.dirY = dy / d;
    // маленькая фора: друг «замечает» девушку через 0.7 с после старта
    if (s.time > 0.7 && d > CATCH_R * 0.6) {
      const move = Math.min(c.speed * dt, Math.max(0, d - CATCH_R * 0.6));
      c.x += c.dirX * move; c.y += c.dirY * move;
    }
    const nc = clampPos(s, c.x, c.y, c.r);
    c.x = nc.x; c.y = nc.y;

    // ── частицы ─────────────────────────────────────────────────────
    for (let i = s.particles.length - 1; i >= 0; i--) {
      const q = s.particles[i];
      q.life -= dt;
      q.x += q.vx * dt; q.y += q.vy * dt;
      q.vx *= 0.93; q.vy *= 0.93;
      if (q.life <= 0) s.particles.splice(i, 1);
    }

    // ── поймал? ─────────────────────────────────────────────────────
    if (Math.hypot(p.x - c.x, p.y - c.y) <= CATCH_R) {
      s.mode = 'caught';
      s.caughtAt = s.time;
      burst(s, p.x, p.y, '#ff5c8a', 16);
    }
  }

  function nearestPickup(s, maxDist) {
    let best = null, bestD = (maxDist || 1e9);
    for (const f of s.pickups) {
      const d = Math.hypot(f.x - s.player.x, f.y - s.player.y);
      if (d < bestD) { bestD = d; best = f; }
    }
    return best;
  }

  // Бот для теста баланса: перебирает направления «куда шагнуть» и выбирает
  // то, что дальше всего от друга; когда друг далеко — идёт за цветком.
  function botInput(s) {
    const p = s.player, c = s.chaser, b = bounds(s);
    const R = 70, cands = 16;
    let best = null;
    for (let i = 0; i < cands; i++) {
      const a = (i / cands) * Math.PI * 2;
      const tx = p.x + Math.cos(a) * R;
      const ty = p.y + Math.sin(a) * R;
      const nx = Math.max(b.x0 + p.r, Math.min(b.x1 - p.r, tx));
      const ny = Math.max(b.y0 + p.r, Math.min(b.y1 - p.r, ty));
      const d = Math.hypot(nx - c.x, ny - c.y);
      const moved = Math.hypot(nx - p.x, ny - p.y);
      let score = d + moved * 0.2;
      if (d < 140) score -= 260;
      if (!best || score > best.score) best = { score: score, dx: nx - p.x, dy: ny - p.y };
    }

    const dc = Math.hypot(p.x - c.x, p.y - c.y);
    if (dc > 250) {
      const f = nearestPickup(s, 1e9);
      if (f && Math.hypot(f.x - p.x, f.y - p.y) < dc - 60 && Math.hypot(f.x - c.x, f.y - c.y) > dc * 0.6) {
        const fx = f.x - p.x, fy = f.y - p.y;
        const fl = Math.hypot(fx, fy) || 1;
        return { x: fx / fl, y: fy / fl };
      }
    }
    const l = Math.hypot(best.dx, best.dy) || 1;
    return { x: best.dx / l, y: best.dy / l };
  }

  return {
    GIRL_SPEED: GIRL_SPEED,
    CHASER_BASE: CHASER_BASE,
    CHASER_RAMP: CHASER_RAMP,
    CHASER_CAP: CHASER_CAP,
    CATCH_R: CATCH_R,
    FLOWER_R: FLOWER_R,
    FLOWER_PICK: FLOWER_PICK,
    FLOWER_MAX: FLOWER_MAX,
    createSim: createSim,
    step: step,
    bounds: bounds,
    nearestPickup: nearestPickup,
    botInput: botInput,
  };
});
