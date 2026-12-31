import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game.js';

function arena() {
  const g = new Game(42);
  g.landmarks=[]; g.asteroids=[]; g.pickups=[]; g.freighters=[]; g.cargo=[];
  g.spawnEnemy=g.spawnAsteroid=60;
  Object.assign(g.boss,{x:41200,px:41200,y:30000,py:30000,angle:Math.PI,fire:0});
  g.enemies=[g.enemy(41000,30300,true,true,{x:200,y:300})];
  g.enemies[0].angle=Math.atan2(-300,-1000);
  g.reindex();
  return g;
}
function hit(g,target,enemy=false) {
  g.bullets=[{x:target.x,y:target.y,px:target.x,py:target.y,r:2,enemy}];
  g.collide();
  g.bullets=[];
}

for (const target of ['escort','flagship']) test(`distant ${target} hit alerts the group and survives save/load`,()=>{
  const g=arena();
  hit(g,target==='escort'?g.enemies[0]:g.boss);
  assert.equal(g.escortsAlerted,true);
  assert.equal(g.boss.hp,1000); // Escorts still protect the flagship.
  if(target==='escort')assert.equal(g.enemies[0].shield,1); // Even the first elite shield hit provokes.
  const loaded=Game.load(g.save());
  const bossX=loaded.boss.x, escortX=loaded.enemies[0].x;
  for(let i=0;i<60;i++)loaded.update(1/60);
  assert.equal(loaded.escortsAlerted,true);
  assert.equal(loaded.enemies[0].pursuing,true);
  assert.ok(loaded.enemies[0].x<escortX);
  assert.ok(loaded.boss.x<bossX);
  assert.ok(loaded.bullets.some(b=>b.enemy&&b.r===6));
});

test('unprovoked flagship keeps patrolling and enemy bullets do not alert it',()=>{
  const g=arena();
  hit(g,g.boss,true);
  assert.equal(g.escortsAlerted,false);
  g.update(1/60);
  assert.equal(g.escortsAlerted,false);
  assert.equal(g.bullets.filter(b=>b.enemy).length,0);
  assert.equal(g.enemies[0].pursuing,undefined);
});

test('a distant mine kill alerts the flagship and surviving escorts',()=>{
  const g=arena(), target=g.enemies[0];
  const survivor=g.enemy(41500,30300,false,true,{x:300,y:-300});
  g.enemies.push(survivor);
  g.mines=[{...target,r:8,ttl:60}];
  g.update(1/60);
  assert.equal(target.dead,true);
  assert.equal(g.mineKills,1);
  assert.equal(g.mines.length,0);
  assert.equal(g.escortsAlerted,true);
  assert.equal(g.boss.hp,1000);
  const restored=Game.load(g.save());
  restored.update(1/60);
  assert.equal(restored.enemies.length,1);
  assert.equal(restored.enemies[0].pursuing,true);
  assert.ok(restored.bullets.some(b=>b.enemy&&b.r===6));
});

test('mine damage to an unshielded flagship alerts it',()=>{
  const g=arena();
  g.enemies=[];
  g.mines=[{...g.boss,r:8,ttl:60}];
  g.update(1/60);
  assert.equal(g.boss.hp,990);
  assert.equal(g.escortsAlerted,true);
  assert.equal(g.mines.length,0);
});

test('ordinary mine kills and uncredited escort deaths do not alert the flagship',()=>{
  const g=arena();
  const e=g.enemy(40500,30000);
  g.enemies.push(e);
  g.mines=[{...e,r:8,ttl:60}];
  g.update(1/60);
  assert.equal(e.dead,true);
  assert.equal(g.escortsAlerted,false);
  g.killEnemy(g.enemies.find(e=>e.escort),false);
  assert.equal(g.escortsAlerted,false);
});
