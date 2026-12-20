// field.js — отрисовка и ввод «Поле». Логика в field_core.js (FieldCore).
(function () {
  'use strict';

  // ── видимая ошибка на телефоне (нет консоли) ──────────────────────
  (function errorBar() {
    function show(msg) {
      let el = document.getElementById('__errbar');
      if (!el) {
        el = document.createElement('div');
        el.id = '__errbar';
        el.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:9999;background:#c1121f;color:#fff;' +
          'font:11px/1.35 monospace;padding:6px 8px;white-space:pre-wrap;pointer-events:none;';
        (document.body || document.documentElement).appendChild(el);
      }
      el.textContent = String(msg).slice(0, 600);
    }
    window.addEventListener('error', function (e) {
      const stack = (e.error && e.error.stack ? e.error.stack.split('\n').slice(0, 4).join('\n') : '');
      show((e.message || 'error') + ' @ ' + (e.filename || '').split('/').pop() + ':' + e.lineno + ':' + e.colno + '\n' + stack);
    });
    window.addEventListener('unhandledrejection', function (e) {
      const r = e.reason;
      show('rejection: ' + (r && (r.stack || r.message) || r));
    });
  })();

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const hint = document.getElementById('hint');
  const Core = window.FieldCore;

  const BEST_KEY = 'catch-me-field-best';
  const state = {
    w: 0, h: 0, dpr: 1, safeTop: 0, safeBottom: 0,
    sim: null,
    joy: { active: false, bx: 0, by: 0, x: 0, y: 0 },
    pointer: { down: false, sx: 0, sy: 0, moved: false },
    best: 0,
    sprite: null, spriteReady: false,
    runT: 0, moving: false,
    decor: null,
    caughtAtNow: undefined,
  };

  function loadBest() {
    try { state.best = parseFloat(localStorage.getItem(BEST_KEY) || '0') || 0; } catch (e) { state.best = 0; }
  }
  function saveBest(v) {
    try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) {}
  }

  function lcg(seed) {
    let s = seed >>> 0;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // фон рисуем процедурно; раскладку генерим один раз на размер экрана
  function buildDecor() {
    const rnd = lcg(20261220);
    const w = state.w, h = state.h;
    const patches = [], tufts = [], daisies = [];
    for (let i = 0; i < 9; i++) {
      patches.push({ x: rnd() * w, y: rnd() * h, rx: 70 + rnd() * 110, ry: 45 + rnd() * 70, light: rnd() < 0.5 });
    }
    for (let i = 0; i < 64; i++) {
      tufts.push({ x: rnd() * w, y: rnd() * h, s: 0.7 + rnd() * 0.8 });
    }
    for (let i = 0; i < 16; i++) {
      daisies.push({ x: rnd() * w, y: rnd() * h, kind: Math.floor(rnd() * 3), s: 0.7 + rnd() * 0.5 });
    }
    state.decor = { patches: patches, tufts: tufts, daisies: daisies };
  }

  function reset() {
    state.sim = Core.createSim({ w: state.w, h: state.h });
    applySafeToSim();
    state.joy.active = false;
    state.joy.x = 0; state.joy.y = 0;
    state.pointer.down = false;
    state.caughtAtNow = undefined;
    if (hint) hint.classList.remove('off');
  }

  function applySafeToSim() {
    const sim = state.sim;
    if (!sim) return;
    sim.w = state.w; sim.h = state.h;
    sim.padTop = state.safeTop + 78;
    sim.padBottom = state.safeBottom + 118;
    const b = Core.bounds(sim);
    [sim.player, sim.chaser].forEach(function (o) {
      o.x = Math.max(b.x0 + o.r, Math.min(b.x1 - o.r, o.x));
      o.y = Math.max(b.y0 + o.r, Math.min(b.y1 - o.r, o.y));
    });
  }

  function resize() {
    state.dpr = Math.min(window.devicePixelRatio || 1, 3);
    state.w = window.innerWidth;
    state.h = window.innerHeight;
    const probe = document.getElementById('safe-probe');
    if (probe) {
      const cs = getComputedStyle(probe);
      state.safeTop = parseFloat(cs.paddingTop) || 0;
      state.safeBottom = parseFloat(cs.paddingBottom) || 0;
    }
    canvas.width = Math.round(state.w * state.dpr);
    canvas.height = Math.round(state.h * state.dpr);
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    buildDecor();
    applySafeToSim();
  }

  // ── спрайт друга: assets/friend-photo.png (если ещё не прислали — рисуем сами) ──
  function loadSprite() {
    if (!window.fetch || !window.__FRIEND_PHOTO) return;
    fetch('assets/friend-photo.png').then(function (r) {
      if (!r.ok) throw new Error('no sprite');
      return r.blob();
    }).then(function (b) {
      const img = new Image();
      img.onload = function () { state.sprite = img; state.spriteReady = true; };
      img.src = URL.createObjectURL(b);
    }).catch(function () {});
  }

  // ── ввод ──────────────────────────────────────────────────────────
  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function onDown(e) {
    e.preventDefault();
    const p = pointerPos(e);
    const pt = state.pointer;
    pt.down = true; pt.sx = p.x; pt.sy = p.y; pt.moved = false;
    if (state.sim.mode === 'play') {
      state.joy.active = true;
      state.joy.bx = p.x; state.joy.by = p.y;
      state.joy.x = 0; state.joy.y = 0;
    }
  }
  function onMove(e) {
    if (!state.pointer.down) return;
    e.preventDefault();
    const p = pointerPos(e);
    const pt = state.pointer;
    if (Math.hypot(p.x - pt.sx, p.y - pt.sy) > 14) pt.moved = true;
    if (state.joy.active) {
      const dx = p.x - state.joy.bx, dy = p.y - state.joy.by;
      const len = Math.hypot(dx, dy);
      if (len > 16 && hint) hint.classList.add('off');
      const max = 54;
      const k = len > max ? max / len : 1;
      state.joy.x = (dx * k) / max;
      state.joy.y = (dy * k) / max;
      if (len > max * 1.6) {
        state.joy.bx = p.x - dx * (max * 1.6 / len);
        state.joy.by = p.y - dy * (max * 1.6 / len);
      }
    }
  }
  function onUp(e) {
    e.preventDefault();
    const p = pointerPos(e);
    const wasTap = state.pointer.down && !state.pointer.moved;
    state.pointer.down = false;
    state.joy.active = false;
    state.joy.x = 0; state.joy.y = 0;
    if (wasTap && state.sim.mode === 'caught' && state.caughtAtNow !== undefined &&
        performance.now() - state.caughtAtNow > 350) reset();
  }
  canvas.addEventListener('pointerdown', onDown, { passive: false });
  canvas.addEventListener('pointermove', onMove, { passive: false });
  canvas.addEventListener('pointerup', onUp, { passive: false });
  canvas.addEventListener('pointercancel', onUp, { passive: false });
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);

  // ── рисование ─────────────────────────────────────────────────────
  function ellipse(x, y, rx, ry, color) {
    ctx.beginPath();
    ctx.fillStyle = color;
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function heart(x, y, r) {
    ctx.beginPath();
    ctx.moveTo(x, y + r * 0.95);
    ctx.bezierCurveTo(x - r * 1.45, y - r * 0.15, x - r * 0.62, y - r * 1.15, x, y - r * 0.35);
    ctx.bezierCurveTo(x + r * 0.62, y - r * 1.15, x + r * 1.45, y - r * 0.15, x, y + r * 0.95);
    ctx.closePath();
  }

  function panel(x, y, w, h, r, fill) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h);
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function txt(s, x, y, font, fill, align, stroke, lw) {
    ctx.font = font;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    if (stroke) {
      ctx.lineWidth = lw || 4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke;
      ctx.strokeText(s, x, y);
    }
    ctx.fillStyle = fill;
    ctx.fillText(s, x, y);
  }

  function drawSmallFlower(x, y, kind, s) {
    const petal = kind === 0 ? '#ffffff' : (kind === 1 ? '#ff9ec0' : '#ff5c5c');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    // стебелёк
    ctx.strokeStyle = '#3f8f3a';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, 14); ctx.stroke();
    ctx.fillStyle = '#4fa545';
    ctx.beginPath(); ctx.ellipse(4, 9, 4, 2, 0.5, 0, Math.PI * 2); ctx.fill();
    // лепестки
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.fillStyle = petal;
      ctx.arc(Math.cos(a) * 6, Math.sin(a) * 6, 4.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.fillStyle = '#ffd23f';
    ctx.arc(0, 0, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawBg() {
    const w = state.w, h = state.h, d = state.decor;
    ctx.fillStyle = '#8bd168';
    ctx.fillRect(0, 0, w, h);
    if (!d) return;
    for (const p of d.patches) {
      ctx.beginPath();
      ctx.fillStyle = p.light ? 'rgba(255,255,255,0.07)' : 'rgba(40,95,30,0.07)';
      ctx.ellipse(p.x, p.y, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(55,115,42,0.5)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (const t of d.tufts) {
      ctx.beginPath();
      ctx.moveTo(t.x, t.y); ctx.lineTo(t.x - 4 * t.s, t.y - 7 * t.s);
      ctx.moveTo(t.x, t.y); ctx.lineTo(t.x, t.y - 9 * t.s);
      ctx.moveTo(t.x, t.y); ctx.lineTo(t.x + 4 * t.s, t.y - 7 * t.s);
      ctx.stroke();
    }
    for (const f of d.daisies) drawSmallFlower(f.x, f.y, f.kind, f.s * 0.75);
  }

  function drawPickups() {
    const sim = state.sim;
    for (let i = 0; i < sim.pickups.length; i++) {
      const f = sim.pickups[i];
      const bob = Math.sin(sim.time * 2.4 + i * 1.3) * 2;
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.arc(f.x, f.y, 24, 0, Math.PI * 2);
      ctx.fill();
      drawSmallFlower(f.x, f.y - 6 + bob, f.kind, 1.5);
    }
  }

  function drawParticles() {
    const sim = state.sim;
    for (const q of sim.particles) {
      const k = Math.max(0, q.life / q.maxLife);
      ctx.globalAlpha = k;
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.arc(q.x, q.y, 2.5 + k * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // девушка: вид «чуть сверху», плоские фигуры. Ноги на земле в (x, y+30)
  function drawGirl(x, y, face, phase, moving, s) {
    s = s || 1;
    ctx.save();
    ctx.translate(x, y + 30 * s);
    const bob = moving ? Math.abs(Math.sin(phase * 13)) * 2.6 : Math.sin(phase * 2.4) * 1.1;
    ctx.translate(0, -bob * s);
    ctx.scale(face * s, s);

    // ноги
    const sw = moving ? Math.sin(phase * 13) * 6.5 : 0;
    ctx.strokeStyle = '#f7c9a6';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-5, -17); ctx.lineTo(-5 + sw, -1); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(5, -17); ctx.lineTo(5 - sw, -1); ctx.stroke();
    // туфельки
    ctx.fillStyle = '#d94a70';
    ctx.beginPath(); ctx.arc(-5 + sw, 0, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(5 - sw, 0, 4.2, 0, Math.PI * 2); ctx.fill();

    // хвостик сзади
    ctx.strokeStyle = '#5b3a29';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, -74);
    ctx.quadraticCurveTo(-23, -66, -21 - sw * 0.5, -48);
    ctx.stroke();

    // руки
    ctx.strokeStyle = '#f7c9a6';
    ctx.lineWidth = 4.6;
    ctx.beginPath(); ctx.moveTo(-8, -56); ctx.lineTo(-13, -38 + sw * 0.4); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, -56); ctx.lineTo(13 + sw * 0.5, -38 - sw * 0.4); ctx.stroke();

    // платье
    ctx.beginPath();
    ctx.moveTo(-10, -62);
    ctx.lineTo(10, -62);
    ctx.lineTo(19, -25);
    ctx.quadraticCurveTo(0, -17, -19, -25);
    ctx.closePath();
    ctx.fillStyle = '#ff5c8a';
    ctx.fill();
    // подол светлее
    ctx.beginPath();
    ctx.moveTo(-17.4, -31);
    ctx.lineTo(17.4, -31);
    ctx.lineTo(19, -25);
    ctx.quadraticCurveTo(0, -17, -19, -25);
    ctx.closePath();
    ctx.fillStyle = '#ff86aa';
    ctx.fill();
    // горошек
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(-4, -48, 2.1, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(5, -41, 1.8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-2, -34, 1.8, 0, Math.PI * 2); ctx.fill();
    // поясок
    ctx.fillStyle = '#ffd0de';
    ctx.fillRect(-10.5, -54, 21, 3.6);

    // волосы сзади
    ctx.fillStyle = '#5b3a29';
    ctx.beginPath(); ctx.arc(-1, -76, 14, 0, Math.PI * 2); ctx.fill();
    // лицо
    ctx.fillStyle = '#f9d3b4';
    ctx.beginPath(); ctx.arc(1.5, -74, 10.2, 0, Math.PI * 2); ctx.fill();
    // чёлка
    ctx.fillStyle = '#5b3a29';
    ctx.beginPath();
    ctx.arc(1.2, -77.5, 10.8, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(4, -80, 1.2, -77.5);
    ctx.fill();
    // глазки, улыбка, румянец
    ctx.fillStyle = '#3a2233';
    ctx.beginPath(); ctx.arc(-2.2, -73.5, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(5.2, -73.5, 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c2536a';
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(1.6, -70.5, 2.6, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,140,0.45)';
    ctx.beginPath(); ctx.arc(-5.4, -68.8, 2.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(7.6, -68.8, 2.2, 0, Math.PI * 2); ctx.fill();
    // бантик
    ctx.fillStyle = '#ffe15c';
    ctx.beginPath(); ctx.arc(7.2, -86, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(12, -85, 3.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb703';
    ctx.beginPath(); ctx.arc(9.6, -85.5, 1.7, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
  }

  // запасной «друг», если фото ещё не приложили: улыбчивый парень с сердечками
  function drawGuy(x, y, face, phase, moving, s) {
    s = s || 1;
    ctx.save();
    ctx.translate(x, y + 30 * s);
    const bob = moving ? Math.abs(Math.sin(phase * 11)) * 3 : Math.sin(phase * 2.2) * 1.2;
    ctx.translate(0, -bob * s);
    ctx.scale(face * s, s);

    const sw = moving ? Math.sin(phase * 11) * 8 : 0;
    ctx.strokeStyle = '#3b4a6b';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, -34); ctx.lineTo(-6 + sw, -2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, -34); ctx.lineTo(6 - sw, -2); ctx.stroke();
    ctx.fillStyle = '#2b2b38';
    ctx.beginPath(); ctx.ellipse(-6 + sw, 0, 6, 3.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6 - sw, 0, 6, 3.6, 0, 0, Math.PI * 2); ctx.fill();

    // руки
    ctx.strokeStyle = '#4f8fd6';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(-14, -70); ctx.lineTo(-18 - sw * 0.5, -46); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(14, -70); ctx.lineTo(18 + sw * 0.5, -46); ctx.stroke();
    ctx.fillStyle = '#f2c29b';
    ctx.beginPath(); ctx.arc(-18 - sw * 0.5, -44, 4, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(18 + sw * 0.5, -44, 4, 0, Math.PI * 2); ctx.fill();

    // футболка
    ctx.beginPath();
    ctx.moveTo(-15, -76);
    ctx.lineTo(15, -76);
    ctx.lineTo(13, -32);
    ctx.lineTo(-13, -32);
    ctx.closePath();
    ctx.fillStyle = '#4f8fd6';
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    heart(-1, -54, 5.2); ctx.fill();

    // голова
    ctx.fillStyle = '#f2c29b';
    ctx.beginPath(); ctx.arc(0, -90, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3d2a20';
    ctx.beginPath();
    ctx.arc(0, -93, 13.6, Math.PI * 1.02, Math.PI * 1.98);
    ctx.quadraticCurveTo(5, -97, 0, -93);
    ctx.fill();
    ctx.fillStyle = '#3a2233';
    ctx.beginPath(); ctx.arc(-4.6, -90, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(4.6, -90, 1.7, 0, Math.PI * 2); ctx.fill();
    // широкая улыбка
    ctx.fillStyle = '#7a2a35';
    ctx.beginPath(); ctx.arc(0, -85.5, 5, 0.08 * Math.PI, 0.92 * Math.PI); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, -84.6, 3.1, 0.12 * Math.PI, 0.88 * Math.PI); ctx.closePath(); ctx.fill();

    ctx.restore();
  }

  function drawChaser() {
    const sim = state.sim, c = sim.chaser, t = sim.time;
    const moving = c.speed > 1;
    ellipse(c.x, c.y + 32, 26, 8, 'rgba(30,70,25,0.25)');
    ellipse(c.x, c.y + 32, 17, 5, 'rgba(30,70,25,0.22)');

    if (state.spriteReady) {
      const img = state.sprite;
      const hgt = 126;
      const wid = hgt * (img.width / img.height);
      const bob = moving ? Math.abs(Math.sin(t * 11)) * 4 : Math.sin(t * 2.2) * 1.5;
      ctx.save();
      ctx.translate(c.x, c.y + 33 - bob);
      ctx.rotate(Math.max(-0.08, Math.min(0.08, c.dirX * 0.08)));
      ctx.drawImage(img, -wid / 2, -hgt, wid, hgt);
      ctx.restore();
    } else {
      drawGuy(c.x, c.y, c.dirX < -0.05 ? -1 : 1, t, moving, 1.12);
    }

    // сердечки над головой
    for (let i = 0; i < 3; i++) {
      const hx = c.x + Math.sin(t * 2.2 + i * 2.1) * 16 + (i - 1) * 8;
      const hy = c.y - 96 + Math.cos(t * 2 + i * 1.7) * 5 - i * 7;
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * 3 + i);
      heart(hx, hy, 5 + (i % 2) * 2);
      ctx.fillStyle = '#ff4f87';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawJoystick() {
    const j = state.joy;
    if (state.sim.mode === 'play' && !j.active) {
      // подсказка: точка покоя чуть выше центра слева
      const rx = 92, ry = state.h * 0.70;
      ctx.globalAlpha = 0.42;
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.arc(rx, ry, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.arc(rx, ry, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    if (!j.active) return;
    ctx.globalAlpha = 0.7;
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.arc(j.bx, j.by, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.arc(j.bx + j.x * 54, j.by + j.y * 54, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawHud() {
    const sim = state.sim;
    const top = state.safeTop + 24;
    const stroke = 'rgba(35,75,28,0.7)';

    txt(Math.floor(sim.time) + ' с', 18, top, '700 28px -apple-system, system-ui, sans-serif', '#ffffff', 'left', stroke, 5);
    // букеты
    drawSmallFlower(28, top + 34, 1, 1.05);
    txt('× ' + sim.flowers, 46, top + 35, '700 20px -apple-system, system-ui, sans-serif', '#ffffff', 'left', stroke, 4);

    txt('рекорд', state.w - 18, top - 4, '500 12px -apple-system, system-ui, sans-serif', 'rgba(255,255,255,0.9)', 'right', stroke, 3);
    txt(Math.floor(state.best) + ' с', state.w - 18, top + 18, '700 20px -apple-system, system-ui, sans-serif', '#ffffff', 'right', stroke, 4);
  }

  function drawCaught() {
    const sim = state.sim;
    const w = state.w, h = state.h;
    if (sim.caughtAt === undefined) sim.caughtAt = sim.time;
    if (state.caughtAtNow === undefined) state.caughtAtNow = performance.now();

    ctx.fillStyle = 'rgba(46,16,36,0.68)';
    ctx.fillRect(0, 0, w, h);

    const isRecord = sim.caughtAt >= state.best - 0.05 && sim.caughtAt > 0.2;
    if (isRecord) { state.best = sim.caughtAt; saveBest(state.best); }

    // кто поймал
    const cy = h * 0.24;
    if (state.spriteReady) {
      const img = state.sprite;
      const hgt = 170;
      const wid = hgt * (img.width / img.height);
      ctx.drawImage(img, w / 2 - wid / 2, cy - hgt + 60, wid, hgt);
    } else {
      drawGuy(w / 2, cy, 1, sim.time, false, 1.6);
    }

    // заголовок
    const ty = h * 0.44;
    txt('ПОЙМАНА!', w / 2, ty, '800 40px -apple-system, system-ui, sans-serif', '#ffffff', 'center', '#b81f5c', 7);
    heart(w / 2 - 132, ty - 4, 12); ctx.fillStyle = '#ff7aa5'; ctx.fill();
    heart(w / 2 + 132, ty - 4, 12); ctx.fillStyle = '#ff7aa5'; ctx.fill();

    const pw = Math.min(280, w - 40);
    panel(w / 2 - pw / 2, ty + 26, pw, 86, 16, 'rgba(24,10,26,0.38)');
    txt('продержалась ' + Math.floor(sim.caughtAt) + ' с', w / 2, ty + 44,
      '600 18px -apple-system, system-ui, sans-serif', '#ffffff', 'center');
    txt('букетов: ' + sim.flowers, w / 2, ty + 70,
      '500 15px -apple-system, system-ui, sans-serif', 'rgba(255,255,255,0.8)', 'center');
    const recStr = 'рекорд: ' + Math.floor(state.best) + ' с' + (isRecord ? ' — новый!' : '');
    txt(recStr, w / 2, ty + 96,
      '600 15px -apple-system, system-ui, sans-serif', '#ffd0e0', 'center');

    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(sim.time * 4);
    txt('Коснись экрана — ещё раз', w / 2, h * 0.72,
      '600 16px -apple-system, system-ui, sans-serif', '#ffffff', 'center');
    ctx.globalAlpha = 1;
  }

  // ── цикл ──────────────────────────────────────────────────────────
  let last = 0;
  function frame(now) {
    const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
    last = now;
    const sim = state.sim;

    if (sim.mode === 'play') {
      const inp = state.joy.active ? { x: state.joy.x, y: state.joy.y } : null;
      const speed = inp ? Math.hypot(inp.x, inp.y) : 0;
      state.moving = speed > 0.1;
      if (state.moving) state.runT += dt;
      Core.step(sim, dt, inp);
    } else {
      state.moving = false;
    }

    drawBg();
    drawPickups();
    drawParticles();
    drawChaser();
    drawGirl(sim.player.x, sim.player.y, sim.player.dirX < -0.05 ? -1 : 1, state.moving ? state.runT : sim.time, state.moving, 1.05);
    drawJoystick();
    drawHud();
    if (sim.mode === 'caught') drawCaught();

    requestAnimationFrame(frame);
  }

  // для проверок в браузере
  window.__field = { state: state, Core: Core, reset: reset };
  window.__state = function () {
    const s = state.sim;
    return {
      mode: s.mode, time: s.time, flowers: s.flowers,
      player: { x: s.player.x, y: s.player.y },
      chaser: { x: s.chaser.x, y: s.chaser.y },
      spriteReady: state.spriteReady, best: state.best,
    };
  };

  loadBest();
  resize();
  reset();
  loadSprite();
  requestAnimationFrame(frame);
})();
