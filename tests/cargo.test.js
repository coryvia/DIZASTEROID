import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, distance } from '../src/game.js';

const shoot = (g, c, enemy = false) => {
  g.bullets = [{x:c.x+70, y:c.y, px:c.x-70, py:c.y, r:2, enemy}];
  g.collide();
};

test('cargo generates twelve repeatable, separated containers in open space', () => {
  for (const seed of [0, 1, 42, 2026, 4294967295]) {
    const g = new Game(seed);
    assert.equal(g.cargo.length, 12);
    assert.deepEqual(g.cargo, new Game(seed).cargo);
    assert.equal(new Set(g.cargo.map(c => `${Math.floor(c.x/20000)},${Math.floor(c.y/20000)}`)).size, 12);
    for (const c of g.cargo) for (const l of g.landmarks) assert.ok(distance(c,l) >= c.r+l.r+200);
  }
});

test('player hits award 2 points then 152 on break, once, without kill credit', () => {
  const g = new Game(42), c = g.cargo[0];
  g.asteroids=[]; g.enemies=[]; g.boss=null; g.pickups=[]; g.reindex();
  shoot(g,c,true);
  assert.equal(c.hp,500);
  assert.equal(g.score,0);
  for (let i=0;i<49;i++) {
    g.popups=[];
    shoot(g,c);
    assert.equal(g.popups.at(-1).text,'+2');
  }
  assert.equal(c.hp,10);
  assert.equal(g.score,98);
  shoot(g,c);
  assert.equal(g.popups.at(-1).text,'+152');
  assert.equal(g.score,250);
  assert.equal(c.dead,true);
  assert.equal(g.kills,0);
  assert.equal(g.events.filter(e=>e.type==='explode').length,1);
  assert.ok(g.particles.length>0);
  shoot(g,c);
  assert.equal(g.score,250);
  g.cullDistant();
  assert.equal(g.cargo.length,12);
});

test('cargo damage and opened containers survive saving; legacy saves gain cargo', () => {
  const g = new Game(42);
  g.damageCargo(g.cargo[0]);
  for(let i=0;i<50;i++)g.damageCargo(g.cargo[1]);
  const loaded = Game.load(g.save());
  assert.equal(loaded.save(),g.save());
  loaded.damageCargo(loaded.cargo[1]);
  assert.equal(loaded.score,g.score);
  const data=JSON.parse(g.save());
  delete data.state.cargo;
  const legacy=Game.load(JSON.stringify(data));
  assert.equal(legacy.cargo.length,12);
  assert.equal(legacy.rng.state,data.rng);
  data.state.cargo=JSON.parse(g.save()).state.cargo;
  data.state.cargo[0].hp=501;
  assert.throws(()=>Game.load(JSON.stringify(data)),/cargo/);
});

test('cargo can be flown through safely', () => {
  const g=new Game(42), c=g.cargo[0];
  g.asteroids=[];g.enemies=[];g.boss=null;g.timers.shield=0;
  g.ship.x=g.ship.px=c.x;g.ship.y=g.ship.py=c.y;
  g.collide();
  assert.equal(g.lives,5);
  assert.equal(c.hp,500);
});

test('cargo objective tracks opened containers, persists, and gates sector completion', () => {
  const g = new Game(42);
  const objective = game => game.objectives().find(([label]) => label.startsWith('Open all cargo containers'));
  assert.deepEqual(objective(g), ['Open all cargo containers (0/12)', false]);
  g.damageCargo(g.cargo[0]);
  assert.deepEqual(objective(g), ['Open all cargo containers (0/12)', false]);
  for (let i = 0; i < 49; i++) g.damageCargo(g.cargo[0]);
  assert.deepEqual(objective(Game.load(g.save())), ['Open all cargo containers (1/12)', false]);
  g.kills = 50; g.boosts = 20; g.mineKills = 20;
  g.powerUses = {shield:20, rapid:20, spread:20};
  g.discovered = g.landmarks.filter(l => l.kind === 'planet').map(l => l.id);
  g.bossDefeated = true; g.boss = null;
  assert.equal(g.completeSector(), false);
  for (const c of g.cargo.slice(1)) for (let i = 0; i < 50; i++) g.damageCargo(c);
  assert.deepEqual(objective(g), ['Open all cargo containers (12/12)', true]);
  assert.equal(g.completeSector(), true);
  assert.equal(g.completeSector(), false);
});
