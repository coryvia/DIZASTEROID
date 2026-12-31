import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, PLANET_CORE, BEACON_SCAN } from '../src/game.js';

function flight() {
  const g = new Game(42);
  g.enemies = []; g.asteroids = []; g.pickups = []; g.freighters = [];
  g.spawnEnemy = g.spawnAsteroid = 60;
  g.score = 1000; g.time = 123.5;
  g.boss.hp = 10;
  g.reindex();
  return g;
}

for (const passive of [false, true]) test(`victory records final hit, bonus, time, and ${passive ? 'passive' : 'normal'} mode`, () => {
  const g = flight(); g.passive = passive;
  g.damageBoss(3);
  assert.equal(g.boss, null);
  assert.equal(g.bossDefeated, true);
  assert.equal(g.score, 3730);
  assert.deepEqual(g.runResult, { score: 3730, time: 123.5, mode: passive ? 'passive' : 'normal',
    objectivesCompleted: g.objectives().filter(([, done]) => done).length, objectivesTotal: 11 });
  g.damageBoss();
  assert.equal(g.score, 3730);
  const restored = Game.load(g.save());
  assert.deepEqual(restored.runResult, g.runResult);
  assert.equal(restored.save(), g.save());
});

test('elapsed flight time survives loading and freezes only in the finish record', () => {
  const g = flight(); g.boss.fire = 60;
  g.update(.5);
  const loaded = Game.load(g.save());
  assert.equal(loaded.time, 124);
  loaded.pendingRespawn = true;
  loaded.update(10);
  assert.equal(loaded.time, 124);
  loaded.pendingRespawn = false;
  loaded.update(.5);
  loaded.damageBoss();
  const result = { ...loaded.runResult };
  loaded.update(.5);
  assert.equal(loaded.time, 125);
  assert.equal(result.time, 124.5);
  assert.deepEqual(loaded.runResult, result);
});

test('combat, cargo, captures, and passive damage cannot change the completed score', () => {
  const g = flight(); g.passive = true;
  g.damageBoss();
  const result = { ...g.runResult };
  g.popups = [];
  g.killEnemy(g.enemy(41000, 30000), true, 3, true);
  g.split(g.asteroid(1, 41000, 30000), true, 3);
  const c = g.cargo[0];
  for (let i = 0; i < 50; i++) g.damageCargo(c);
  const planet = g.landmarks.find(p => p.kind === 'planet');
  g.ship.x = g.ship.px = planet.x; g.ship.y = g.ship.py = planet.y;
  g.scanPlanetCores(PLANET_CORE.duration);
  g.beacons = [{ x: planet.x, y: planet.y, id: planet.id, code: 'AB-23' }];
  g.scanBeacons(BEACON_SCAN.duration);
  assert.equal(planet.coreScanTime, PLANET_CORE.duration);
  assert.equal(g.beacons[0].scanTime, BEACON_SCAN.duration);
  assert.equal(c.dead, true);
  assert.equal(g.kills, 1);
  assert.equal(g.mineKills, 1);
  assert.equal(g.popups.length, 0);
  g.timers.shield = 0;
  g.die('planet');
  assert.equal(g.popups.at(-1).text, 'HIT');
  assert.equal(g.score, result.score);
  assert.deepEqual(g.runResult, result);
});

test('mine victory captures its kill credit and still allows sector completion', () => {
  const g = flight();
  g.kills = 50; g.boosts = 20; g.mineKills = 19;
  g.powerUses = { shield: 20, rapid: 20, spread: 20 };
  g.discovered = g.landmarks.filter(p => p.kind === 'planet').map(p => p.id);
  for (const c of g.cargo) { c.hp = 0; c.dead = true; }
  g.damageBoss(1, true);
  assert.equal(g.mineKills, 20);
  assert.equal(g.runResult.objectivesCompleted, 11);
  assert.equal(g.completeSector(), true);
  assert.equal(g.completeSector(), false);
  assert.equal(Game.load(g.save()).sectorComplete, true);
});

test('older completed saves retain score without fabricating a finish time', () => {
  const g = flight(); g.damageBoss();
  const data = JSON.parse(g.save());
  delete data.state.runResult;
  data.state.time = 900;
  const loaded = Game.load(JSON.stringify(data));
  assert.equal(loaded.runResult, null);
  loaded.killEnemy(loaded.enemy(41000, 30000));
  assert.equal(loaded.score, 1910);
  const unfinished = JSON.parse(flight().save());
  delete unfinished.state.runResult;
  assert.equal(Game.load(JSON.stringify(unfinished)).runResult, null);
});

test('malformed and inconsistent result snapshots are rejected', () => {
  const g = flight(); g.damageBoss();
  for (const change of [
    s => { s.runResult.time = -1; },
    s => { s.runResult.time = s.time + 1; },
    s => { s.runResult.score++; },
    s => { s.runResult.mode = 'passive'; },
    s => { s.runResult.objectivesCompleted = 12; },
    s => { s.bossDefeated = false; },
    s => { s.runResult = []; }
  ]) {
    const data = JSON.parse(g.save()); change(data.state);
    assert.throws(() => Game.load(JSON.stringify(data)), /runResult/);
  }
});
