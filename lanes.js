// lanes.js — отрисовка и ввод «Три полосы». Логика в lanes_core.js (LanesCore).
(function () {
  'use strict';

  // ── видимая ошибка на телефоне ────────────────────────────────────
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
  const Core = window.LanesCore;

  const BEST_KEY = 'catch-me-lanes-best';
  const state = {
    w: 0, h: 0, dpr: 1, safeTop: 0, safeBottom: 0,
    sim: null,
    laneY: [0, 0, 0],
    horizon: 0, pathTop: 0, pathBot: 0, girlX: 0,
    sw: { down: false, x: 0, y: 0, fired: false },
    best: 0,
    sprite: null, spriteReady: false,
    runT: 0, shake: 0,
    popups: [],
    chaserLane: 1,
    caughtAtNow: undefined,
  };

  function loadBest() {
    try { state.best = parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0; } catch (e) { state.best = 0; }
  }
  function saveBest(v) {
    try { localStorage.setItem(BEST_KEY, String(v)); } catch (e) {}
  }

  function calcLayout() {
    const w = state.w, h = state.h;
    state.horizon = h * 0.50;
    state.pathTop = h * 0.545;
    state.pathBot = h * 0.885;
    state.laneY = [h * 0.635, h * 0.715, h * 0.795];
    state.girlX = w * 0.52;
  }

  function reset() {
    state.sim = Core.createSim({ viewW: state.w });
    state.popups = [];
    state.shake = 0;
    state.runT = 0;
    state.chaserLane = 1;
    state.sw.down = false; state.sw.fired = false;
    state.caughtAtNow = undefined;
    if (hint) hint.classList.remove('off');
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
    calcLayout();
    if (state.sim) state.sim.viewW = state.w;
  }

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

  // ── ввод: свайп вверх/вниз ────────────────────────────────────────
  function pointerPos(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function onDown(e) {
    e.preventDefault();
    const p = pointerPos(e);
    state.sw.down = true; state.sw.x = p.x; state.sw.y = p.y; state.sw.fired = false;
  }
  function onMove(e) {
    if (!state.sw.down) return;
    e.preventDefault();
    const p = pointerPos(e);
    const dx = p.x - state.sw.x, dy = p.y - state.sw.y;
    if (!state.sw.fired && Math.abs(dy) > 24 && Math.abs(dy) > Math.abs(dx)) {
      const dir = dy < 0 ? -1 : 1;
      if (Core.swipe(state.sim, dir)) {
        state.sw.fired = true;
        if (hint) hint.classList.add('off');
      }
    }
  }
  function onUp(e) {
    e.preventDefault();
    const p = pointerPos(e);
    const wasTap = state.sw.down && !state.sw.fired && Math.hypot(p.x - state.sw.x, p.y - state.sw.y) < 14;
    state.sw.down = false;
    if (wasTap && state.sim.mode === 'caught' && state.caughtAtNow !== undefined &&
        performance.now() - state.caughtAtNow > 400) reset();
  }
  canvas.addEventListener('pointerdown', onDown, { passive: false });
  canvas.addEventListener('pointermove', onMove, { passive: false });
  canvas.addEventListener('pointerup', onUp, { passive: false });
  canvas.addEventListener('pointercancel', onUp, { passive: false });
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);

  // ── утилиты ───────────────────────────────────────────────────────
  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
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
  function laneYAt(lane) {
    const l = Math.max(0, Math.min(2, lane));
    const i = Math.floor(l), f = l - i;
    return state.laneY[i] + (state.laneY[Math.min(2, i + 1)] - state.laneY[i]) * f;
  }
  function drawFlower(x, y, kind, s, bob) {
    const petal = kind === 0 ? '#ffffff' : '#ff8fb8';
    ctx.save();
    ctx.translate(x, y + (bob || 0));
    ctx.scale(s, s);
    ctx.strokeStyle = '#3f8f3a';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, 16); ctx.stroke();
    ctx.fillStyle = '#4fa545';
    ctx.beginPath(); ctx.ellipse(4.5, 10, 4.5, 2.2, 0.5, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.fillStyle = petal;
      ctx.arc(Math.cos(a) * 6.5, Math.sin(a) * 6.5, 4.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.fillStyle = '#ffd23f';
    ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // ── фон ───────────────────────────────────────────────────────────
  function drawSky() {
    const w = state.w, h = state.h;
    const g = ctx.createLinearGradient(0, 0, 0, state.horizon + 40);
    g.addColorStop(0, '#7fc8ff');
    g.addColorStop(0.6, '#bfe6ff');
    g.addColorStop(1, '#ffe9cf');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, state.horizon + 40);

    // солнце
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,244,180,0.9)';
    ctx.arc(w * 0.82, state.safeTop + 86, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = 'rgba(255,244,180,0.25)';
    ctx.arc(w * 0.82, state.safeTop + 86, 56, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawClouds(camX) {
    const w = state.w;
    const span = w + 360;
    for (let i = 0; i < 5; i++) {
      const worldX = i * 430 + 140;
      let sx = (worldX - camX * 0.22) % span;
      if (sx < 0) sx += span;
      sx -= 180;
      const y = 56 + (i % 3) * 42 + state.safeTop * 0.25;
      const s = 0.8 + (i % 3) * 0.22;
      ctx.fillStyle = 'rgba(255,255,255,0.86)';
      ctx.beginPath(); ctx.ellipse(sx, y, 46 * s, 17 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(sx - 30 * s, y + 5 * s, 28 * s, 12 * s, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(sx + 30 * s, y + 6 * s, 30 * s, 12 * s, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawHills(camX) {
    const w = state.w, hz = state.horizon;
    // дальние
    ctx.beginPath();
    ctx.moveTo(0, hz + 30);
    for (let x = 0; x <= w + 16; x += 16) {
      const wx = x + camX * 0.4;
      const y = hz - 34 - 26 * Math.sin(wx * 0.0042) - 12 * Math.sin(wx * 0.011 + 1.3);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, hz + 30);
    ctx.closePath();
    ctx.fillStyle = '#a7dba4';
    ctx.fill();
    // ближние
    ctx.beginPath();
    ctx.moveTo(0, hz + 30);
    for (let x = 0; x <= w + 16; x += 16) {
      const wx = x + camX * 0.58;
      const y = hz - 12 - 22 * Math.sin(wx * 0.0055 + 0.6) - 10 * Math.sin(wx * 0.013 + 2.1);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, hz + 30);
    ctx.closePath();
    ctx.fillStyle = '#8ccf8b';
    ctx.fill();
  }

  function drawTown(camX) {
    const hz = state.horizon;
    const far = camX * 0.72;
    const i0 = Math.floor((far - 140) / 230), i1 = Math.floor((far + state.w + 140) / 230);
    const walls = ['#ffd9a0', '#cfe6ff', '#ffc4d6', '#d9f0c2', '#f6e2b8'];
    const roofs = ['#c96a4a', '#8a6fb0', '#5f8fa8', '#d07a5a', '#7a9a5a'];
    // деревья за домами
    for (let i = i0; i <= i1; i++) {
      const tx = i * 230 + 70 - far;
      const th = 40 + hash(i * 3 + 1) * 26;
      ctx.fillStyle = '#8a6a45';
      ctx.fillRect(tx - 3, hz - th * 0.45, 6, th * 0.45);
      ctx.fillStyle = '#5fae62';
      ctx.beginPath(); ctx.arc(tx, hz - th * 0.62, 18 + hash(i * 7) * 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#74bd6f';
      ctx.beginPath(); ctx.arc(tx - 9, hz - th * 0.52, 12, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = i0; i <= i1; i++) {
      const hx = i * 230 + 150 - far;
      const hv = hash(i * 11 + 5);
      const wall = walls[Math.floor(hv * walls.length)];
      const roof = roofs[Math.floor(hash(i * 13 + 2) * roofs.length)];
      const hw = 62 + hv * 22, bh = 44 + hash(i * 17) * 20;
      const x0 = hx, yb = hz + 20, yt = yb - bh;
      // стена
      ctx.fillStyle = wall;
      ctx.fillRect(x0, yt, hw, bh);
      // крыша
      ctx.beginPath();
      ctx.moveTo(x0 - 8, yt + 2);
      ctx.lineTo(x0 + hw / 2, yt - 30);
      ctx.lineTo(x0 + hw + 8, yt + 2);
      ctx.closePath();
      ctx.fillStyle = roof;
      ctx.fill();
      // дверь и окна
      ctx.fillStyle = 'rgba(110,70,45,0.85)';
      ctx.fillRect(x0 + hw * 0.42, yb - 24, 12, 24);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(x0 + 9, yt + 10, 12, 12);
      ctx.fillRect(x0 + hw - 21, yt + 10, 12, 12);
    }
  }

  function drawPath(camX) {
    const w = state.w;
    // трава под/вокруг
    ctx.fillStyle = '#7ecb5e';
    ctx.fillRect(0, state.horizon + 20, w, state.h - state.horizon);
    // дорожка
    ctx.fillStyle = '#efe0c2';
    ctx.fillRect(0, state.pathTop, w, state.pathBot - state.pathTop);
    ctx.fillStyle = '#dbc9a6';
    ctx.fillRect(0, state.pathTop, w, 4);
    ctx.fillRect(0, state.pathBot - 4, w, 4);

    // пунктирные границы полос
    ctx.strokeStyle = 'rgba(186,150,95,0.5)';
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 26]);
    ctx.lineDashOffset = -(camX % 42);
    const y1 = (state.laneY[0] + state.laneY[1]) / 2 + 8;
    const y2 = (state.laneY[1] + state.laneY[2]) / 2 + 8;
    ctx.beginPath();
    ctx.moveTo(0, y1); ctx.lineTo(w, y1);
    ctx.moveTo(0, y2); ctx.lineTo(w, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // камушки на дорожке (параллакс 1)
    for (let i = Math.floor((camX - 60) / 90); i <= Math.floor((camX + w + 60) / 90); i++) {
      const sx = i * 90 + hash(i) * 50 - camX;
      const sy = state.pathTop + 16 + hash(i * 3 + 1) * (state.pathBot - state.pathTop - 32);
      ctx.fillStyle = 'rgba(180,155,115,0.28)';
      ctx.beginPath(); ctx.ellipse(sx, sy, 4 + hash(i * 5) * 4, 2, 0, 0, Math.PI * 2); ctx.fill();
    }

    // трава внизу: травинки
    ctx.strokeStyle = 'rgba(55,120,42,0.55)';
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    for (let i = Math.floor((camX - 40) / 34); i <= Math.floor((camX + w + 40) / 34); i++) {
      const sx = i * 34 + hash(i * 2) * 20 - camX;
      const sy = state.pathBot + 16 + hash(i * 7) * (state.h - state.pathBot - 30);
      const hgt = 6 + hash(i * 9) * 6;
      ctx.beginPath();
      ctx.moveTo(sx, sy); ctx.lineTo(sx - 3, sy - hgt);
      ctx.moveTo(sx, sy); ctx.lineTo(sx, sy - hgt - 2);
      ctx.moveTo(sx, sy); ctx.lineTo(sx + 3, sy - hgt);
      ctx.stroke();
      if (hash(i * 11) < 0.25) {
        ctx.fillStyle = hash(i * 13) < 0.5 ? '#ff9ec0' : '#ffffff';
        ctx.beginPath(); ctx.arc(sx, sy - hgt - 5, 2.6, 0, Math.PI * 2); ctx.fill();
      }
    }

    // заборчик по краю дорожки
    const fy = state.pathTop - 1;
    const off = -((camX * 0.9) % 24);
    ctx.fillStyle = '#fffaf0';
    ctx.strokeStyle = 'rgba(160,140,110,0.45)';
    ctx.lineWidth = 1;
    for (let sx = off - 24; sx < w + 24; sx += 24) {
      ctx.fillRect(sx, fy - 18, 7, 20);
      ctx.strokeRect(sx, fy - 18, 7, 20);
    }
    ctx.fillStyle = '#fff3e2';
    ctx.fillRect(0, fy - 11, w, 4);
  }

  // ── объекты ───────────────────────────────────────────────────────
  function drawObstacle(o, sx) {
    const y = state.laneY[o.lane];
    ellipse(sx, y + 2, o.hw + 8, 7, 'rgba(80,60,30,0.18)');
    if (o.kind === 'cone') {
      ctx.fillStyle = '#ff8a3d';
      ctx.beginPath();
      ctx.moveTo(sx, y - 40);
      ctx.lineTo(sx + 16, y);
      ctx.lineTo(sx - 16, y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff3e0';
      ctx.beginPath();
      ctx.moveTo(sx - 9, y - 14); ctx.lineTo(sx + 9, y - 14);
      ctx.lineTo(sx + 12, y - 8); ctx.lineTo(sx - 12, y - 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e06f25';
      ctx.fillRect(sx - 19, y - 3, 38, 5);
    } else if (o.kind === 'bush') {
      ctx.fillStyle = '#3f8f3a';
      ctx.beginPath(); ctx.arc(sx - 16, y - 16, 17, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(sx + 15, y - 15, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#55a84d';
      ctx.beginPath(); ctx.arc(sx, y - 27, 21, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff9ec0';
      ctx.beginPath(); ctx.arc(sx - 10, y - 26, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(sx + 9, y - 32, 3.4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(sx + 17, y - 20, 3.2, 0, Math.PI * 2); ctx.fill();
    } else if (o.kind === 'bench') {
      ctx.fillStyle = '#7a4b29';
      ctx.fillRect(sx - 27, y - 20, 5, 20);
      ctx.fillRect(sx + 22, y - 20, 5, 20);
      ctx.fillStyle = '#b5763f';
      ctx.fillRect(sx - 32, y - 34, 64, 7);       // спинка
      ctx.fillRect(sx - 32, y - 24, 64, 8);       // сиденье
      ctx.fillStyle = '#9a5f31';
      ctx.fillRect(sx - 32, y - 27, 64, 2);
      ctx.fillStyle = '#7a4b29';
      ctx.fillRect(sx - 30, y - 18, 5, 18);
      ctx.fillRect(sx + 25, y - 18, 5, 18);
    } else {
      // puddle
      ctx.fillStyle = '#8fd0f5';
      ctx.beginPath(); ctx.ellipse(sx, y - 2, 28, 9, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath(); ctx.ellipse(sx - 8, y - 5, 9, 2.4, -0.1, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(110,170,215,0.6)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(sx + 6, y, 12, 3.4, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }

  // девушка в профиль, бежит вправо. (x, y) — точка под ногами
  function drawGirlRun(x, y, phase, stumble) {
    const sw = Math.sin(phase * 13);
    const bob = Math.abs(Math.sin(phase * 13)) * 3.4;
    ctx.save();
    ctx.translate(x, y);
    ellipse(0, 2, 23, 6.5, 'rgba(60,45,30,0.2)');
    ctx.translate(0, -bob);
    if (stumble) ctx.rotate(-0.16);
    ctx.scale(1.08, 1.08);

    // задняя нога
    ctx.strokeStyle = '#e8b896';
    ctx.lineWidth = 6.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-2, -30);
    ctx.lineTo(-6 + sw * 15, -2 - Math.max(0, -sw) * 7);
    ctx.stroke();
    // задняя туфелька
    ctx.fillStyle = '#bf3d60';
    ctx.beginPath(); ctx.ellipse(-6 + sw * 15, -1 - Math.max(0, -sw) * 7, 6.5, 3.6, 0, 0, Math.PI * 2); ctx.fill();

    // волосы (хвост назад)
    ctx.strokeStyle = '#5b3a29';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-7, -76);
    ctx.quadraticCurveTo(-24, -70, -27 + Math.sin(phase * 13 + 1) * 4, -52);
    ctx.stroke();

    // платье
    ctx.beginPath();
    ctx.moveTo(2, -62);
    ctx.lineTo(-8, -61);
    ctx.lineTo(-19, -26);
    ctx.lineTo(12, -26);
    ctx.lineTo(9, -52);
    ctx.closePath();
    ctx.fillStyle = '#ff5c8a';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-1, -30.5);
    ctx.lineTo(11.2, -30.5);
    ctx.lineTo(12, -26);
    ctx.lineTo(-19, -26);
    ctx.closePath();
    ctx.fillStyle = '#ff86aa';
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath(); ctx.arc(-6, -46, 2.1, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(3, -40, 1.8, 0, Math.PI * 2); ctx.fill();

    // передняя нога
    ctx.strokeStyle = '#f7c9a6';
    ctx.lineWidth = 6.2;
    ctx.beginPath();
    ctx.moveTo(3, -30);
    ctx.lineTo(4 - sw * 15, -2 - Math.max(0, sw) * 7);
    ctx.stroke();
    ctx.fillStyle = '#d94a70';
    ctx.beginPath(); ctx.ellipse(4 - sw * 15, -1 - Math.max(0, sw) * 7, 6.5, 3.6, 0, 0, Math.PI * 2); ctx.fill();

    // рука
    ctx.strokeStyle = '#f7c9a6';
    ctx.lineWidth = 4.8;
    ctx.beginPath();
    ctx.moveTo(0, -55);
    ctx.lineTo(2 - sw * 11, -38 + Math.abs(sw) * 3);
    ctx.stroke();

    // голова
    ctx.fillStyle = '#5b3a29';
    ctx.beginPath(); ctx.arc(-2, -77, 13.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f9d3b4';
    ctx.beginPath(); ctx.arc(4, -75, 10.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5b3a29';
    ctx.beginPath();
    ctx.arc(3.4, -78.5, 11, Math.PI * 1.02, Math.PI * 1.95);
    ctx.quadraticCurveTo(6, -81, 3.4, -78.5);
    ctx.fill();
    ctx.fillStyle = '#3a2233';
    ctx.beginPath(); ctx.arc(9, -75, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#c2536a';
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(8, -71.5, 2.4, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,140,0.45)';
    ctx.beginPath(); ctx.arc(8.6, -70, 2.1, 0, Math.PI * 2); ctx.fill();
    // бантик
    ctx.fillStyle = '#ffe15c';
    ctx.beginPath(); ctx.arc(0, -88, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(-5, -86, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffb703';
    ctx.beginPath(); ctx.arc(-2.4, -87, 1.6, 0, Math.PI * 2); ctx.fill();

    ctx.restore();
  }

  // запасной друг в профиль (если фото ещё нет)
  function drawGuyRun(x, y, phase, s) {
    s = s || 1;
    const sw = Math.sin(phase * 12);
    const bob = Math.abs(Math.sin(phase * 12)) * 3.6;
    ctx.save();
    ctx.translate(x, y);
    ellipse(0, 2, 26 * s, 7 * s, 'rgba(60,45,30,0.2)');
    ctx.translate(0, -bob);
    ctx.scale(s, s);

    // ноги
    ctx.strokeStyle = '#33415c';
    ctx.lineWidth = 8.5;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-2, -32); ctx.lineTo(-6 + sw * 16, -3 - Math.max(0, -sw) * 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3, -32); ctx.lineTo(4 - sw * 16, -3 - Math.max(0, sw) * 7); ctx.stroke();
    ctx.fillStyle = '#f4f4f4';
    ctx.beginPath(); ctx.ellipse(-6 + sw * 16, -1 - Math.max(0, -sw) * 7, 7.5, 4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(4 - sw * 16, -1 - Math.max(0, sw) * 7, 7.5, 4, 0, 0, Math.PI * 2); ctx.fill();

    // рука
    ctx.strokeStyle = '#4f8fd6';
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.moveTo(2, -70); ctx.lineTo(4 - sw * 13, -48); ctx.stroke();
    ctx.fillStyle = '#f2c29b';
    ctx.beginPath(); ctx.arc(4 - sw * 13, -46, 4.4, 0, Math.PI * 2); ctx.fill();

    // футболка
    ctx.beginPath();
    ctx.moveTo(-10, -76);
    ctx.lineTo(13, -76);
    ctx.lineTo(15, -32);
    ctx.lineTo(-12, -32);
    ctx.closePath();
    ctx.fillStyle = '#4f8fd6';
    ctx.fill();

    // голова
    ctx.fillStyle = '#f2c29b';
    ctx.beginPath(); ctx.arc(4, -89, 12.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3d2a20';
    ctx.beginPath();
    ctx.arc(3.2, -92, 13, Math.PI * 1.02, Math.PI * 1.95);
    ctx.quadraticCurveTo(6, -95, 3.2, -92);
    ctx.fill();
    ctx.fillStyle = '#3a2233';
    ctx.beginPath(); ctx.arc(10, -89, 1.7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7a2a35';
    ctx.beginPath(); ctx.arc(9, -85, 4.4, 0.08 * Math.PI, 0.92 * Math.PI); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(9, -84.2, 2.7, 0.12 * Math.PI, 0.88 * Math.PI); ctx.closePath(); ctx.fill();

    ctx.restore();
  }

  function drawHearts(cx, cy, t) {
    for (let i = 0; i < 3; i++) {
      const hx = cx + Math.sin(t * 2.2 + i * 2.1) * 15 + (i - 1) * 8;
      const hy = cy - 118 + Math.cos(t * 2 + i * 1.7) * 5 - i * 7;
      ctx.globalAlpha = 0.55 + 0.35 * Math.sin(t * 3 + i);
      heart(hx, hy, 5.2 + (i % 2) * 2);
      ctx.fillStyle = '#ff4f87';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawChaser(camX) {
    const sim = state.sim, t = sim.time;
    const gap = sim.gap;
    const cx = state.girlX - 30 - gap * 0.26;
    const cy = laneYAt(state.chaserLane);
    const stumbleSlow = state.chaserLane;

    ellipse(cx, cy + 3, 28, 8, 'rgba(60,45,30,0.2)');
    ellipse(cx, cy + 3, 18, 5, 'rgba(60,45,30,0.2)');

    if (state.spriteReady) {
      const img = state.sprite;
      const hgt = 132;
      const wid = hgt * (img.width / img.height);
      const bob = Math.abs(Math.sin(t * 11)) * 4;
      ctx.save();
      ctx.translate(cx, cy + 4 - bob);
      ctx.rotate(-0.05 + Math.sin(t * 11) * 0.02);
      ctx.drawImage(img, -wid / 2, -hgt, wid, hgt);
      ctx.restore();
    } else {
      drawGuyRun(cx, cy, t, 1.05);
    }
    drawHearts(cx, cy, t);
  }

  function drawPickups(camX) {
    const sim = state.sim;
    for (const f of sim.pickups) {
      if (f.taken) continue;
      const sx = f.x - camX;
      if (sx < -50 || sx > state.w + 50) continue;
      const y = state.laneY[f.lane];
      const bob = Math.sin(sim.time * 3 + f.x * 0.01) * 3;
      ctx.beginPath();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.arc(sx, y - 20 + bob, 24, 0, Math.PI * 2);
      ctx.fill();
      drawFlower(sx, y - 26 + bob, f.lane % 2, 1.5, 0);
    }
  }

  function drawPopups(dt) {
    for (let i = state.popups.length - 1; i >= 0; i--) {
      const p = state.popups[i];
      p.t += dt;
      if (p.t > 1.0) { state.popups.splice(i, 1); continue; }
      const k = p.t / 1.0;
      ctx.globalAlpha = 1 - k;
      txt(p.text, p.x, p.y - k * 46, '800 18px -apple-system, system-ui, sans-serif', p.color, 'center', 'rgba(50,30,20,0.6)', 4);
      ctx.globalAlpha = 1;
    }
  }

  function drawHud() {
    const sim = state.sim;
    const top = state.safeTop + 26;
    const stroke = 'rgba(45,55,85,0.55)';

    txt(sim.meters + ' м', 18, top, '800 30px -apple-system, system-ui, sans-serif', '#ffffff', 'left', stroke, 5);
    drawFlower(27, top + 34, 1, 1.0, 0);
    txt('× ' + sim.flowers, 44, top + 35, '700 19px -apple-system, system-ui, sans-serif', '#ffffff', 'left', stroke, 4);

    txt('рекорд', state.w - 18, top - 4, '500 12px -apple-system, system-ui, sans-serif', 'rgba(255,255,255,0.92)', 'right', stroke, 3);
    txt(state.best + ' м', state.w - 18, top + 18, '700 20px -apple-system, system-ui, sans-serif', '#ffffff', 'right', stroke, 4);

    // полоска «насколько он близко»
    const bw = 110, bh = 9;
    const bx = (state.w - bw) / 2, by = top + 4;
    const frac = Math.max(0, Math.min(1, sim.gap / Core.GAP_MAX));
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, 5) : ctx.rect(bx, by, bw, bh);
    ctx.fill();
    ctx.fillStyle = sim.gap < 130 ? (Math.sin(sim.time * 14) > 0 ? '#ff2d55' : '#ff6b8b') : '#ff5c8a';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(bx, by, Math.max(8, bw * frac), bh, 5) : ctx.rect(bx, by, Math.max(8, bw * frac), bh);
    ctx.fill();
    heart(bx - 14, by + bh / 2, 6); ctx.fillStyle = '#ff5c8a'; ctx.fill();

    if (sim.gap < 130 && sim.mode === 'play') {
      ctx.globalAlpha = 0.6 + 0.4 * Math.sin(sim.time * 10);
      txt('он почти догнал!', state.w / 2, top + 36, '700 14px -apple-system, system-ui, sans-serif', '#ffffff', 'center', 'rgba(160,30,60,0.75)', 4);
      ctx.globalAlpha = 1;
    }
  }

  function drawCaught() {
    const sim = state.sim;
    const w = state.w, h = state.h;
    if (sim.caughtAt === undefined) sim.caughtAt = sim.time;
    if (state.caughtAtNow === undefined) state.caughtAtNow = performance.now();

    ctx.fillStyle = 'rgba(40,18,46,0.68)';
    ctx.fillRect(0, 0, w, h);

    const isRecord = sim.meters >= state.best - 0 && sim.meters > 0;
    if (isRecord) { state.best = sim.meters; saveBest(state.best); }

    const cy = Math.max(h * 0.21, state.safeTop + 200);
    if (state.spriteReady) {
      const img = state.sprite;
      const hgt = 180;
      const wid = hgt * (img.width / img.height);
      ctx.drawImage(img, w / 2 - wid / 2, cy - hgt + 48, wid, hgt);
    } else {
      drawGuyRun(w / 2, cy + 46, sim.time, 1.45);
    }

    const ty = h * 0.44;
    txt('ПОЙМАНА!', w / 2, ty, '800 40px -apple-system, system-ui, sans-serif', '#ffffff', 'center', '#b81f5c', 7);
    heart(w / 2 - 132, ty - 4, 12); ctx.fillStyle = '#ff7aa5'; ctx.fill();
    heart(w / 2 + 132, ty - 4, 12); ctx.fillStyle = '#ff7aa5'; ctx.fill();

    const pw = Math.min(280, w - 40);
    panel(w / 2 - pw / 2, ty + 26, pw, 86, 16, 'rgba(24,10,26,0.38)');
    txt('пробежала ' + sim.meters + ' м', w / 2, ty + 44,
      '600 18px -apple-system, system-ui, sans-serif', '#ffffff', 'center');
    txt('букетов: ' + sim.flowers, w / 2, ty + 70,
      '500 15px -apple-system, system-ui, sans-serif', 'rgba(255,255,255,0.8)', 'center');
    txt('рекорд: ' + state.best + ' м' + (isRecord ? ' — новый!' : ''), w / 2, ty + 96,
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
      state.runT += dt;
      Core.step(sim, dt);
      // события симуляции → всплывашки/тряска
      for (const ev of sim.events) {
        if (ev.type === 'stumble') {
          state.shake = 0.3;
          state.popups.push({ text: 'ой!', x: state.girlX, y: laneYAt(ev.lane) - 120, t: 0, color: '#ffffff' });
        } else if (ev.type === 'flower') {
          state.popups.push({ text: '+ букет', x: state.girlX, y: laneYAt(ev.lane) - 120, t: 0, color: '#ffd0e0' });
        }
      }
      sim.events.length = 0;
    }
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);

    // друг догоняет по полосе плавно
    const cl = state.chaserLane;
    const dl = sim.player.lane - cl;
    state.chaserLane = cl + Math.max(-dt * 4.5, Math.min(dt * 4.5, dl));

    const camX = sim.player.x - state.girlX;

    ctx.save();
    if (state.shake > 0) {
      const k = state.shake / 0.3;
      ctx.translate(Math.sin(sim.time * 70) * 4 * k, Math.cos(sim.time * 55) * 3 * k);
    }

    drawSky();
    drawClouds(camX);
    drawHills(camX);
    drawTown(camX);
    drawPath(camX);

    // препятствия (сортируем по полосе: дальние раньше)
    const ordered = sim.obstacles.slice().sort(function (a, b) { return a.lane - b.lane; });
    for (const o of ordered) {
      const sx = o.x - camX;
      if (sx < -70 || sx > state.w + 70) continue;
      drawObstacle(o, sx);
    }
    drawPickups(camX);
    drawChaser(camX);

    // девушка
    const gy = laneYAt(sim.player.lane);
    drawGirlRun(state.girlX, gy, state.runT, sim.player.stumbleT > 0);

    drawPopups(dt);
    ctx.restore();

    drawHud();
    if (sim.mode === 'caught') drawCaught();

    requestAnimationFrame(frame);
  }

  window.__lanes = { state: state, Core: Core, reset: reset };
  window.__state = function () {
    const s = state.sim;
    return {
      mode: s.mode, time: s.time, gap: s.gap, meters: s.meters, flowers: s.flowers,
      stumbles: s.stumbles, lane: s.player.lane, targetLane: s.player.targetLane,
      speed: s.speed, spriteReady: state.spriteReady, best: state.best,
      obstacles: s.obstacles.length, pickups: s.pickups.length,
    };
  };

  loadBest();
  resize();
  reset();
  loadSprite();
  requestAnimationFrame(frame);
})();
