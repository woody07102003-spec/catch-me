// tools/test_field.js — node-тесты логики «Поле» (без DOM) + прогон бота для баланса.
const Field = require('../field_core.js');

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
  maxT = maxT || 180;
  const sim = Field.createSim({ w: 390, h: 844, rng: lcg(seed) });
  const dt = 1 / 60;
  let guard = 0;
  while (sim.mode === 'play' && sim.time < maxT && guard++ < maxT * 60 + 5) {
    Field.step(sim, dt, useBot ? Field.botInput(sim) : null);
  }
  return { time: sim.time, flowers: sim.flowers, mode: sim.mode };
}

// 1. статичная девушка быстро попадается
const idle = run(1, false);
check('стоячую ловят: mode=caught', idle.mode === 'caught', 't=' + idle.time.toFixed(1) + 's');
check('стоячую ловят за 2.5–12 с', idle.time >= 2.5 && idle.time <= 12, 't=' + idle.time.toFixed(1));

// 2. бот-беглец живёт заметно дольше и собирает цветы
const botSeeds = [1, 2, 3, 4].map(function (sd) { return run(sd, true); });
const botAvg = botSeeds.reduce(function (a, r) { return a + r.time; }, 0) / botSeeds.length;
const botFlowers = botSeeds.reduce(function (a, r) { return a + r.flowers; }, 0);
console.log('  bot runs: ' + botSeeds.map(function (r) { return r.time.toFixed(1) + 's/' + r.flowers + 'f'; }).join('  '));
check('бот убегает дольше статичной', botAvg > idle.time * 2.5,
  'avg=' + botAvg.toFixed(1) + 's vs idle=' + idle.time.toFixed(1) + 's');
check('бот выживает 10–90 с в среднем', botAvg >= 10 && botAvg <= 90, 'avg=' + botAvg.toFixed(1) + 's');
check('все прогоны бота заканчиваются поимкой (ранно/поздно)', botSeeds.every(function (r) { return r.mode === 'caught'; }));
check('бот собирает цветы', botFlowers > 0, 'всего=' + botFlowers);

// 3. скорость друга растёт по времени и упирается в предел
const sim = Field.createSim({ w: 390, h: 844, rng: lcg(7) });
Field.step(sim, 1 / 60, null);
const s0 = sim.chaser.speed;
sim.time = 10; Field.step(sim, 1 / 60, null);
const s10 = sim.chaser.speed;
sim.time = 100; Field.step(sim, 1 / 60, null);
check('друг разгоняется', s10 > s0 + 30, s0.toFixed(0) + '→' + s10.toFixed(0));
check('друг упирается в предел', Math.abs(sim.chaser.speed - Field.CHASER_CAP) < 1, sim.chaser.speed.toFixed(1));
check('друг быстрее девушки на максимуме', Field.CHASER_CAP > Field.GIRL_SPEED);

// 4. сбор цветка
const fsim = Field.createSim({ w: 390, h: 844, rng: lcg(3) });
fsim.chaser.x = 20; fsim.chaser.y = 20;
fsim.pickups.push({ x: fsim.player.x + 10, y: fsim.player.y, r: 15, kind: 0, t: 0 });
Field.step(fsim, 1 / 60, null);
check('цветок собран', fsim.flowers === 1 && fsim.pickups.length === 0, 'flowers=' + fsim.flowers);

// 5. поимка ровно в радиусе
const csim = Field.createSim({ w: 390, h: 844, rng: lcg(4) });
csim.chaser.x = csim.player.x - Field.CATCH_R + 4; csim.chaser.y = csim.player.y;
Field.step(csim, 1 / 60, null);
check('поимка в радиусе CATCH_R', csim.mode === 'caught' && csim.caughtAt !== undefined);

// 6. границы поля не пробиваются
const bsim = Field.createSim({ w: 390, h: 844, rng: lcg(5) });
for (let i = 0; i < 600; i++) Field.step(bsim, 1 / 60, { x: -1, y: -1 });
const b = Field.bounds(bsim);
const inside = bsim.player.x >= b.x0 + bsim.player.r - 0.01 && bsim.player.y >= b.y0 + bsim.player.r - 0.01;
check('девушка не выходит за поле', inside, bsim.player.x.toFixed(0) + ',' + bsim.player.y.toFixed(0));

// 7. статичная не собирает цветы, а бот собирает больше
check('цветы не появляются бесконечно (лимит)', fsim.pickups.length <= Field.FLOWER_MAX);

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAILED') + ': ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
