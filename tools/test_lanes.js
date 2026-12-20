// tools/test_lanes.js — node-тесты логики «Три полосы» (без DOM) + бот для баланса.
const Lanes = require('../lanes_core.js');

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('PASS  ' + name + (extra ? '  [' + extra + ']' : '')); }
  else { fail++; console.log('FAIL  ' + name + (extra ? '  [' + extra + ']' : '')); }
}
function lcg(seed) {
  let s = seed >>> 0;
  return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function run(seed, useBot, maxT) {
  maxT = maxT || 300;
  const sim = Lanes.createSim({ rng: lcg(seed), viewW: 390 });
  const dt = 1 / 60;
  let guard = 0;
  while (sim.mode === 'play' && sim.time < maxT && guard++ < maxT * 60 + 5) {
    if (useBot) {
      const dir = Lanes.botInput(sim);
      if (dir) Lanes.swipe(sim, dir);
    }
    Lanes.step(sim, dt);
  }
  return { time: sim.time, meters: sim.meters, flowers: sim.flowers, stumbles: sim.stumbles, mode: sim.mode };
}

// 1. свайп и границы полос
{
  const s = Lanes.createSim({ rng: lcg(1) });
  check('старт в средней полосе', s.player.lane === 1 && s.player.targetLane === 1);
  check('свайп вверх → полоса 0', Lanes.swipe(s, -1) && s.player.targetLane === 0);
  check('выше 0 не уйти', Lanes.swipe(s, -1) === false && s.player.targetLane === 0);
  Lanes.step(s, 0.05);
  check('полоса едет плавно (не телепорт)', s.player.lane > 0.5 && s.player.lane < 0.99, 'lane=' + s.player.lane.toFixed(2));
  Lanes.swipe(s, 1); Lanes.swipe(s, 1); Lanes.swipe(s, 1);
  check('ниже 2 не уйти', s.player.targetLane === 2);
}

// 2. препятствия и букеты появляются; третья полоса всегда свободна
{
  const s = Lanes.createSim({ rng: lcg(2), viewW: 390 });
  for (let i = 0; i < 60 * 25; i++) { Lanes.step(s, 1 / 60); }
  // смотрим на снимок: у каждого x-окна перекрыто не больше 2 полос
  let worst = 0;
  for (const o of s.obstacles) {
    let blocked = 0;
    for (let l = 0; l < Lanes.LANES; l++) {
      if (s.obstacles.some(function (q) { return q.lane === l && Math.abs(q.x - o.x) < 60; })) blocked++;
    }
    if (blocked > worst) worst = blocked;
  }
  check('препятствия спавнятся', s.obstacles.length > 0 || s.time > 25, 'obs=' + s.obstacles.length);
  check('не бывает перекрыты все три полосы', worst <= 2, 'worst=' + worst);
}

// 3. столкновение → спотыкание и друг ближе
{
  const s = Lanes.createSim({ rng: lcg(3), viewW: 390 });
  Lanes.step(s, 1 / 60);
  const g0 = s.gap;
  s.obstacles.push({ x: s.player.x + 10, lane: 1, kind: 'bush', hw: 22, hit: false });
  Lanes.step(s, 1 / 60);
  check('спотыкание от препятствия', s.stumbles === 1 && s.player.stumbleT > 0);
  for (let i = 0; i < 50; i++) Lanes.step(s, 1 / 60);
  check('во время спотыкания друг приближается быстрее', g0 - s.gap > 100, 'Δgap=' + (g0 - s.gap).toFixed(0));
}

// 4. букет увеличивает просвет
{
  const s = Lanes.createSim({ rng: lcg(4), viewW: 390 });
  Lanes.step(s, 1 / 60);
  const g0 = s.gap;
  s.pickups.push({ x: s.player.x + 12, lane: 1, taken: false });
  Lanes.step(s, 1 / 60);
  check('букет собран и друг отвлёкся', s.flowers === 1 && s.gap > g0 + 30, 'Δgap=+' + (s.gap - g0).toFixed(0));
}

// 5. поимка при пустом просвете
{
  const s = Lanes.createSim({ rng: lcg(5), viewW: 390 });
  s.gap = Lanes.CATCH_GAP - 1;
  Lanes.step(s, 1 / 60);
  check('поймана при gap <= CATCH_GAP', s.mode === 'caught' && s.caughtAt !== undefined);
}

// 6. дистанция и скорость растут
{
  const s = Lanes.createSim({ rng: lcg(6), viewW: 390 });
  for (let i = 0; i < 60 * 10; i++) Lanes.step(s, 1 / 60);
  check('метры считаются', s.meters > 50, s.meters + ' м за 10 с');
  check('скорость растёт', s.speed > Lanes.SPEED_BASE + 40, s.speed.toFixed(0));
}

// 7. тупой бот (не свайпает) быстро ловится; умный — живёт долго
const dumb = run(1, false);
check('без свайпов ловят быстро', dumb.mode === 'caught' && dumb.time < 25 && dumb.meters < 200,
  't=' + dumb.time.toFixed(1) + 's, ' + dumb.meters + ' м');

const smart = [1, 2, 3, 4].map(function (sd) { return run(sd, true); });
console.log('  bot runs: ' + smart.map(function (r) {
  return r.time.toFixed(1) + 's/' + r.meters + 'м/' + r.flowers + 'f/' + r.stumbles + 's';
}).join('  '));
const avgM = smart.reduce(function (a, r) { return a + r.meters; }, 0) / smart.length;
const avgT = smart.reduce(function (a, r) { return a + r.time; }, 0) / smart.length;
const avgS = smart.reduce(function (a, r) { return a + r.stumbles; }, 0) / smart.length;
check('умный бот пробегает в разы больше тупого', avgM > dumb.meters * 3 && avgM > 300, 'avg=' + avgM.toFixed(0) + ' м vs dumb ' + dumb.meters + ' м');
check('умный бот живёт 20–100 с', avgT >= 20 && avgT <= 100, 'avg=' + avgT.toFixed(1) + 's');
check('умный бот не безупречен (спотыкается иногда)', avgS > 0 && avgS < 4, 'avg stumbles=' + avgS.toFixed(1));
check('все забеги заканчиваются поимкой', smart.every(function (r) { return r.mode === 'caught'; }));

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAILED') + ': ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
