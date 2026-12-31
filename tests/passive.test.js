import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';

function flight() {
  const g = new Game(42);
  Object.assign(g, { passive: true, score: 125, landmarks: [], pickups: [],
    asteroids: [], enemies: [], freighters: [], cargo: [], boss: null,
    spawnAsteroid: 60, spawnEnemy: 60 });
  g.timers.shield = 0;
  g.reindex();
  return g;
}

test('passive collisions deduct at most 50 once per second without losing lives', () => {
  const g = flight();
  g.landmarks = [{ ...g.ship, kind: 'moon', r: 100, id: 100, parent: 0 }];
  g.update(1 / 60);
  assert.equal(g.score, 75);
  assert.equal(g.popups.at(-1).text, '−50');
  for (let i = 0; i < 59; i++) g.update(1 / 60);
  assert.equal(g.score, 75);
  g.update(1 / 60);
  assert.equal(g.score, 25);
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  assert.equal(g.score, 0);
  assert.equal(g.popups.at(-1).text, '−25');
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  assert.equal(g.score, 0);
  assert.equal(g.popups.at(-1).text, 'HIT');
  assert.equal(g.lives, 5);
  assert.equal(g.pendingRespawn, false);
});

test('passive shield charges protect score, expire, and count toward objectives', () => {
  const g = flight();
  g.stock.shield = 2;
  assert.equal(g.activate('shield'), true);
  assert.equal(g.stock.shield, 1);
  assert.equal(g.powerUses.shield, 1);
  assert.equal(g.timers.shield, 8);
  g.die('asteroid');
  g.update(4);
  assert.equal(g.timers.shield, 4);
  g.die('planet');
  assert.equal(g.score, 125);
  g.update(4);
  g.die('enemy');
  assert.equal(g.score, 75);
  assert.equal(g.activate('shield'), true);
  g.update(1);
  g.die('enemy bullet');
  assert.equal(g.score, 75);
});

test('hostile bullets are consumed and penalize passive players only once', () => {
  const g = flight();
  for (let i = 0; i < 2; i++) g.bullets.push({ ...g.ship, r: 2, enemy: true, ttl: 2 });
  g.update(1 / 60);
  assert.equal(g.bullets.length, 0);
  assert.equal(g.score, 75);
  assert.equal(g.lives, 5);
});

test('passive cooldown and active shield survive save/load', () => {
  const g = flight();
  g.die('asteroid');
  const restored = Game.load(g.save());
  restored.die('planet');
  assert.equal(restored.score, 75);
  assert.equal(restored.passiveHitCooldown, 1);
  restored.stock.shield = 1;
  restored.activate('shield');
  const shielded = Game.load(restored.save());
  assert.equal(shielded.timers.shield, 8);
  assert.equal(shielded.passive, true);
});

test('legacy passive saves migrate but normal starting shields remain intact', () => {
  const data = JSON.parse(new Game(42).save());
  delete data.state.passiveHitCooldown;
  assert.equal(Game.load(JSON.stringify(data)).timers.shield, 10);
  data.state.passive = true;
  const g = Game.load(JSON.stringify(data));
  assert.equal(g.timers.shield, 0);
  assert.equal(g.spawnShield, false);
  assert.equal(g.passiveHitCooldown, 0);
  g.stock.shield = 1;
  assert.equal(g.activate('shield'), true);
  for (const invalid of [-1, 2, '1', null]) {
    data.state.passiveHitCooldown = invalid;
    assert.throws(() => Game.load(JSON.stringify(data)), /passiveHitCooldown/);
  }
});

test('normal deaths and debug immunity keep their existing behavior', () => {
  const g = flight();
  g.god = true;
  g.die('planet');
  assert.equal(g.score, 125);
  g.god = false;
  g.passive = false;
  g.die('planet');
  assert.equal(g.lives, 4);
  assert.equal(g.pendingRespawn, true);
  assert.equal(g.score, 125);
});
