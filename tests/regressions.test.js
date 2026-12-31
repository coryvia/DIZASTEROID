import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, collisionTime, POPULATION, distance } from '../src/game.js';

function arena() {
  const game = new Game(42);
  Object.assign(game, { landmarks: [], pickups: [], asteroids: [], enemies: [], boss: null });
  game.reindex();
  return game;
}
function rock(game, x, y = 30000, size = 1) {
  return Object.assign(game.asteroid(size, x, y), { r: 3, vx: 0, vy: 0 });
}
function shot(x, y = 30000, enemy = false) {
  return { px: x, py: y, x: x + 100, y, r: 2, enemy };
}

test('first contact accounts for moving targets, tangency, overlap, and misses', () => {
  const bullet = { px: 0, py: 0, x: 100, y: 0, r: 2 };
  assert.equal(collisionTime(bullet, { x: 50, y: 0, r: 8 }), .4);
  assert.equal(collisionTime(bullet, { px: 100, py: 0, x: 0, y: 0, r: 8 }), .45);
  assert.equal(collisionTime(bullet, { x: 50, y: 10, r: 8 }), .5);
  assert.equal(collisionTime(bullet, { x: 0, y: 0, r: 8 }), 0);
  assert.equal(collisionTime(bullet, { x: -50, y: 0, r: 8 }), null);
  assert.equal(collisionTime(bullet, { x: 50, y: 11, r: 8 }), null);
  assert.equal(collisionTime({ x: 0, y: 0, r: 1 }, { x: 10, y: 0, r: 1 }), null);
});

test('an asteroid blocks a player shot before an enemy, regardless of target category', () => {
  const g = arena(), a = rock(g, 40120), e = g.enemy(40170, 30000);
  g.asteroids = [a]; g.enemies = [e]; g.bullets = [shot(40100)];
  g.collide();
  assert.equal(a.dead, true);
  assert.equal(e.shield, 1);
});

test('nearest same-kind target wins even when array order is reversed', () => {
  const g = arena(), near = rock(g, 40120), far = rock(g, 40170);
  g.asteroids = [far, near]; g.bullets = [shot(40100)];
  g.collide();
  assert.equal(near.dead, true);
  assert.equal(far.dead, undefined);
});

test('a canister blocks a shot before an enemy', () => {
  const g = arena(), canister = { x: 40120, y: 30000, r: 3, kind: 'boost_canister', hp: 4 };
  const e = g.enemy(40170, 30000);
  g.pickups = [canister]; g.reindex(); g.enemies = [e]; g.bullets = [shot(40100)];
  g.collide();
  assert.equal(canister.hp, 3);
  assert.equal(e.shield, 1);
});

test('an asteroid blocks an enemy shot before it reaches the player', () => {
  const g = arena(), a = rock(g, 39940);
  g.asteroids = [a]; g.bullets = [shot(39900, 30000, true)]; g.timers.shield = 0;
  g.collide();
  assert.equal(a.dead, true);
  assert.equal(g.lives, 5);
  assert.equal(g.score, 0);
});

test('a defeated boss no longer absorbs subsequent bullets in the same frame', () => {
  const g = arena();
  g.boss = { ...g.ship, x: 40120, px: 40120, r: 3, kind: 'boss', hp: 10 };
  const e = g.enemy(40170, 30000);
  g.enemies = [e]; g.bullets = [shot(40100), shot(40100)];
  g.collide();
  assert.equal(g.bossDefeated, true);
  assert.equal(e.shield, 0);
});

test('spawned objects are offscreen and inside both counting and retention zones', () => {
  for (const [w, h] of [[1280, 720], [3840, 2160]]) {
    const g = arena(); g.view = { w: w * 2, h: h * 2 };
    for (const location of [{ x: 40000, y: 30000 }, { x: 150, y: 150 }]) {
      Object.assign(g.ship, location);
      const zones = g.populationZones();
      for (const zone of Object.values(zones)) {
        for (let i = 0; i < 20; i++) {
          const p = g.nearby(220, zone.spawnRadius);
          assert.ok(p);
          assert.ok(Math.abs(p.x - g.ship.x) >= g.view.w / 2 + 220 || Math.abs(p.y - g.ship.y) >= g.view.h / 2 + 220);
          assert.ok(distance(p, g.ship) <= zone.countRadius);
          assert.ok(zone.countRadius < zone.despawnRadius);
          assert.ok(p.x >= 150 && p.y >= 150 && p.x <= 79850 && p.y <= 59850);
        }
      }
    }
  }
});

test('repeated replenishment stops at targets and reserves room for all fragments', () => {
  const g = arena(); g.view = { w: 7680, h: 4320 };
  for (let i = 0; i < 100; i++) { g.spawnAsteroid = g.spawnEnemy = 0; g.populate(); }
  assert.equal(g.asteroids.length, 28);
  assert.equal(g.enemies.length, 12);
  while (g.asteroids.some(a => a.size > 1)) {
    for (const a of [...g.asteroids]) if (a.size > 1) g.split(a);
    g.asteroids = g.asteroids.filter(a => !a.dead);
  }
  assert.ok(g.asteroids.length <= POPULATION.asteroidFragments);
  assert.ok(g.asteroids.length >= 112);
});

test('three-minute stationary runs stay bounded at small and 4K viewports', () => {
  for (const [w, h] of [[1280, 720], [3840, 2160]]) {
    const g = new Game(123, { w: w * 2, h: h * 2 }); g.god = true;
    let maximum = 0;
    for (let i = 0; i < 10800; i++) {
      // Include a resize without resetting the world or populations.
      if (i === 5400) g.view = { w: h * 2, h: w * 2 };
      g.update(1 / 60); g.events = [];
      maximum = Math.max(maximum, g.asteroids.length);
      assert.ok(g.asteroids.length <= POPULATION.asteroidFragments);
      assert.ok(g.enemies.filter(e => !e.escort).length <= POPULATION.regularEnemies);
    }
    assert.ok(maximum < 150, `Unexpected accumulation at ${w}x${h}: ${maximum}`);
  }
});

test('damaged entity data is rejected during loading, not on the next update', () => {
  const original = new Game(42).save();
  const invalid = [
    s => { s.landmarks = [null]; },
    s => { s.ship.vx = 'fast'; },
    s => { s.ship.x = 1e99; },
    s => { s.stock.shield = -1; },
    s => { delete s.timers.fire; },
    s => { s.view.w = 1e99; },
    s => { s.enemies[0].offset = null; },
    s => { s.asteroids[0].shape = [[0, null], [1, 1], [0, 2]]; },
    s => { s.pickups[0].kind = 'unknown'; },
    s => { s.pickups[0].r = 9000; },
    s => { s.pickups[0].px = 1e99; },
    s => { s.boss.route = []; },
    s => { s.boss.index = 999; },
    s => { s.freighters[0].to = null; },
    s => { s.discovered = [9999]; },
    s => { s.beacons = [{ x: 10, y: 10, id: 9999, code: 'AB-23' }]; },
    s => { s.bullets = [null]; },
    s => { s.mines = [null]; },
    s => { s.popups = [null]; },
    s => { s.particles = [null]; }
  ];
  for (const mutate of invalid) {
    const data = JSON.parse(original); mutate(data.state);
    assert.throws(() => Game.load(JSON.stringify(data)), /Invalid save/);
  }
  assert.throws(() => Game.load('null'), /Invalid save/);
});

test('older version-one saves load without a shield-size flag and cannot shadow methods', () => {
  const data = JSON.parse(new Game(42).save());
  delete data.state.spawnShield;
  data.state.update = 'invalid override';
  data.state.__proto__ = null;
  const loaded = Game.load(JSON.stringify(data));
  assert.equal(loaded.spawnShield, true);
  assert.equal(typeof loaded.update, 'function');
  loaded.update(1 / 60);
});

test('valid saves retain pickups inside hazards and round-trip dead pickups and effects', () => {
  const g = new Game(42);
  assert.ok(g.pickups.some(p => g.landmarks.some(l => distance(p, l) < p.r + l.r)));
  g.pickups[0].dead = true;
  g.pickups[1].kind = 'boost'; g.pickups[1].hp = 0;
  g.burst(g.ship, '#fff'); g.popup(g.ship, '+1 SHIELD', '#78c8ff');
  g.stock.mine = 1; g.activate('mine');
  const planet = g.landmarks.find(l => l.kind === 'planet');
  g.ship.x = g.ship.px = planet.x; g.ship.y = g.ship.py = planet.y;
  g.discover();
  const loaded = Game.load(g.save());
  assert.equal(loaded.save(), g.save());
  loaded.update(1 / 60);
});


test('a waiting respawn survives save/load, with no time spent on the new shield', () => {
  const g = new Game(42); g.timers.shield = 0;
  g.die('planet');
  const restored = Game.load(g.save());
  assert.equal(restored.pendingRespawn, true);
  assert.equal(restored.death, 'planet');
  const snapshot = restored.save();
  restored.update(10, { fire: true });
  assert.equal(restored.save(), snapshot);
  assert.equal(restored.respawn(), true);
  assert.equal(restored.timers.shield, 10);
  restored.update(1 / 60);
  assert.ok(restored.timers.shield > 9.9);
});

test('simultaneous fatal hits cost one life and stop the current collision pass', () => {
  const g = arena(); g.timers.shield = 0;
  g.bullets = [shot(39950, 30000, true), shot(39950, 30000, true)];
  g.collide();
  assert.equal(g.lives, 4);
  assert.equal(g.pendingRespawn, true);
  assert.equal(g.bullets[0].dead, true);
  assert.equal(g.bullets[1].dead, undefined);
});

test('final death stays game over and cannot respawn', () => {
  const g = new Game(42); g.lives = 1; g.timers.shield = 0;
  g.die('enemy bullet');
  assert.equal(g.lives, 0);
  assert.equal(g.pendingRespawn, false);
  assert.equal(g.respawn(), false);
  const snapshot = g.save();
  g.update(1); g.die('asteroid');
  assert.equal(g.save(), snapshot);
  assert.equal(Game.load(snapshot).lives, 0);
});
