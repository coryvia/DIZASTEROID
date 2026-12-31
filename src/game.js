import { validateSave } from './save.js';

// All simulation units and tuning originate from main.py; rendering is independent.
export const WORLD = { width: 80000, height: 60000 };
export const COLORS = { asteroid:'#f5f5f5', planet:'#78dc8c', captured:'#f5c85a', moon:'#78aaff', shield:'#78c8ff', spread:'#8cdc8c', boost:'#aa5adc', boost_canister:'#aa5adc', mine:'#dc4646', rapid:'#ffbe78', enemy:'#eb5a5a', elite:'#c850ff', boss:'#f5c85a', freighter:'#966e50', cargo:'#e8ad54' };
export const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
export const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
export const PLANET_CORE = { radius: 180, duration: 5, points: 500 };
export const BEACON_SCAN = { radius: 200, duration: 15, points: 250 };
export const ESCORT_RANGE = 500;
export const escortRadius = freighter => freighter.r + ESCORT_RANGE;

export const CARGO = { count: 12, armor: 500, damage: 10, hitPoints: 2, points: 250 };
export const POPULATION = { asteroidFragments: 256, regularEnemies: 24 };
const fragmentCost = asteroid => 2 ** (asteroid.size - 1);
const TAU = Math.PI*2;
export function turn(a,b,s) { return a+clamp(((b-a+Math.PI)%TAU+TAU)%TAU-Math.PI,-s,s); }
export class Random {
  constructor(seed) { this.state=seed>>>0; }
  next() { this.state=(this.state+0x6d2b79f5)>>>0; let t=this.state; t=Math.imul(t^(t>>>15),t|1); t^=t+Math.imul(t^(t>>>7),t|61); return ((t^(t>>>14))>>>0)/4294967296; }
  range(a,b) { return a+this.next()*(b-a); }
  pick(a) { return a[Math.floor(this.next()*a.length)]; }
}
const body = (x,y,r=12) => ({x,y,px:x,py:y,vx:0,vy:0,r,angle:0});
const heading = (a,b) => Math.atan2(b.y-a.y,b.x-a.x);
function move(o,dt) { o.px=o.x;o.py=o.y;o.x+=o.vx*dt;o.y+=o.vy*dt; }
function bounded(o) { o.x=clamp(o.x,o.r,WORLD.width-o.r);o.y=clamp(o.y,o.r,WORLD.height-o.r); }
function steer(o,angle,speed,rate,dt) { o.angle=turn(o.angle,angle,rate*dt);o.vx=Math.cos(o.angle)*speed;o.vy=Math.sin(o.angle)*speed;move(o,dt); }
// First contact during the frame, accounting for both objects' movement.
// null means no hit; zero means they already overlap at the start.
export function collisionTime(a, b, extra = 0) {
  const x = (a.px ?? a.x) - (b.px ?? b.x);
  const y = (a.py ?? a.y) - (b.py ?? b.y);
  const dx = (a.x - b.x) - x, dy = (a.y - b.y) - y;
  const radius = (a.r || 0) + (b.r || 0) + extra;
  const c = x * x + y * y - radius * radius;
  if (c <= 0) return 0;
  const speedSquared = dx * dx + dy * dy;
  const approach = x * dx + y * dy;
  if (speedSquared === 0 || approach >= 0) return null;
  const discriminant = approach * approach - speedSquared * c;
  if (discriminant < 0) return null;
  const t = c / (-approach + Math.sqrt(discriminant));
  return t <= 1 ? t : null;
}
export function hits(a, b, extra = 0) {
  return collisionTime(a, b, extra) !== null;
}
export class SpatialGrid {
  constructor(size=512) { this.size=size;this.cells=new Map(); }
  insert(o) { const s=this.size,r=o.r||0;for(let x=Math.floor((Math.min(o.px??o.x,o.x)-r)/s);x<=Math.floor((Math.max(o.px??o.x,o.x)+r)/s);x++)for(let y=Math.floor((Math.min(o.py??o.y,o.y)-r)/s);y<=Math.floor((Math.max(o.py??o.y,o.y)+r)/s);y++){const k=x+','+y;if(!this.cells.has(k))this.cells.set(k,[]);this.cells.get(k).push(o);} }
  query(x,y,r) { const out=new Set(),s=this.size;for(let i=Math.floor((x-r)/s);i<=Math.floor((x+r)/s);i++)for(let j=Math.floor((y-r)/s);j<=Math.floor((y+r)/s);j++)for(const o of this.cells.get(i+','+j)||[])out.add(o);return [...out]; }
  sweep(o,extra=0) { return this.query((o.x+(o.px??o.x))/2,(o.y+(o.py??o.y))/2,Math.hypot(o.x-(o.px??o.x),o.y-(o.py??o.y))/2+(o.r||0)+extra); }
}
export class Game {
  constructor(seed=Date.now()>>>0, view={w:2048,h:1536}) {
    this.seed=seed>>>0;this.rng=new Random(seed);this.time=0;this.score=0;this.lives=5;this.kills=0;this.boosts=0;this.powerUses={shield:0,rapid:0,spread:0};this.mineKills=0;this.bossDefeated=false;this.sectorComplete=false;this.god=false;this.passive=false;this.death='';this.events=[];
    this.ship=body(40000,30000);this.ship.angle=-Math.PI/2;
    this.passiveHitCooldown=0;
    this.runResult=null;
    this.pendingRespawn=false;this.spawnShield=true;this.stock={shield:0,boost:0,spread:0,mine:0,rapid:0};this.timers={shield:10,boost:0,spread:0,rapid:0,fire:0,mine:0};
    this.cargo=[];this.asteroids=[];this.enemies=[];this.bullets=[];this.mines=[];this.particles=[];this.popups=[];this.landmarks=[];this.pickups=[];this.freighters=[];this.discovered=[];this.beacons=[];this.spawnAsteroid=0;this.spawnEnemy=0;this.escortsAlerted=false;
    this.view={...view};this.generate();
  }
  event(type,o=this.ship) { this.events.push({type,x:o.x,y:o.y}); }
  generate() {
    const r=this.rng,planets=[];
    for(let i=0;i<12;i++)for(let attempt=0;attempt<100;attempt++){
      const radius=r.range(1760,2880),p={...body(r.range(radius,80000-radius),r.range(radius,60000-radius),radius),kind:'planet',id:i};
      if(distance(p,this.ship)<radius+1200||planets.some(q=>distance(p,q)<p.r+q.r+1000))continue;
      planets.push(p);this.landmarks.push(p);break;
    }
    for(const p of planets)for(let attempt=0;attempt<60;attempt++){
      const radius=r.range(p.r*.16,p.r*.4),a=r.range(0,TAU),d=p.r+radius+r.range(120,520),m={...body(p.x+Math.cos(a)*d,p.y+Math.sin(a)*d,radius),kind:'moon',id:100+p.id,parent:p.id};
      if(m.x<m.r||m.y<m.r||m.x>80000-m.r||m.y>60000-m.r||this.landmarks.some(q=>distance(q,m)<q.r+m.r+80))continue;
      this.landmarks.push(m);break;
    }
    for(let x=0;x<80000;x+=1720.32)for(let y=0;y<60000;y+=1290.24){
      const kind=r.pick(['shield','spread','mine','boost_canister','rapid']);this.pickups.push({...body(Math.min(79999,x+r.range(0,1720.32)),Math.min(59999,y+r.range(0,1290.24)),kind==='boost_canister'?26:24),kind,hp:4});
    }
    const moons=this.landmarks.filter(p=>p.kind==='moon');
    if(moons.length>1)for(let i=0;i<10;i++){const a=moons[i%moons.length],b=moons[(i+1)%moons.length];this.freighters.push({...body(a.x,a.y,60),from:{x:a.x,y:a.y},to:{x:b.x,y:b.y},returning:false,speed:r.range(70,110)});}
    for(let i=0;i<120;i++)this.asteroids.push(this.asteroid(r.next()<.12?4:3,r.range(0,80000),r.range(0,60000)));
    const route=[{x:900,y:900},{x:40000,y:900},{x:79100,y:900},{x:79100,y:30000},{x:79100,y:59100},{x:40000,y:59100},{x:900,y:59100},{x:900,y:30000}];
    const index=Math.floor(r.next()*8),p=route[index];this.boss={...body(p.x,p.y,72),kind:'boss',hp:1000,fire:0,route,index:(index+1)%8};
    for(let i=0;i<10;i++){const a=i/10*TAU,offset={x:Math.cos(a)*260,y:Math.sin(a)*260};this.enemies.push(this.enemy(p.x+offset.x,p.y+offset.y,i<4,true,offset));}
    this.generateCargo();
    this.reindex();
    this.cullDistant();
    // Reserve room for every initial rock to split all the way down.
    let fragments = 0;
    this.asteroids = this.asteroids.filter(a => {
      const cost = fragmentCost(a);
      if (fragments + cost > POPULATION.asteroidFragments) return false;
      fragments += cost;
      return true;
    });
    this.populate();
  }
  reindex() { this.pickupGrid=new SpatialGrid(1024);for(const p of this.pickups)if(!p.dead)this.pickupGrid.insert(p); }
  generateCargo() {
    // A separate stream preserves the existing seeded world and legacy saves.
    const r = new Random(this.seed ^ 0x43415247);
    this.cargo = [];
    for (let region = 0; region < CARGO.count; region++) {
      const start = Math.floor(r.next() * 400);
      for (let attempt = 0; attempt < 400; attempt++) {
        const cell = (start + attempt) % 400;
        const x = (region % 4) * 20000 + (cell % 20) * 1000 + 500;
        const y = Math.floor(region / 4) * 20000 + Math.floor(cell / 20) * 1000 + 500;
        const c = { ...body(x, y, 48), kind: 'cargo', hp: CARGO.armor, angle: r.range(0, TAU) };
        if (this.landmarks.some(l => distance(c, l) < l.r + c.r + 200) || distance(c, this.ship) < 1200) continue;
        this.cargo.push(c);
        break;
      }
    }
  }
  damageCargo(c) {
    if (c.dead) return;
    c.hp = Math.max(0, c.hp - CARGO.damage);
    const points = c.hp > 0 ? CARGO.hitPoints : CARGO.points - (CARGO.armor / CARGO.damage - 1) * CARGO.hitPoints;
    this.awardPoints(points, c, `+${points}`, COLORS.cargo);
    if (c.hp === 0) {
      c.dead = true;
      this.event('explode', c);
      this.burst(c, COLORS.cargo);
    }
  }
  asteroid(size,x,y) {const r=this.rng,rad=[0,10,32,60,110][size]*r.range(.75,1.35),a=r.range(0,TAU),speed=r.range(...[[0,0],[80,150],[50,110],[30,70],[20,45]][size]);return {...body(x,y,rad),kind:'asteroid',size,vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,angle:r.range(0,TAU),spin:r.range(-.7,.7),shape:Array.from({length:10},(_,i)=>{const d=rad*r.range(.65,1.2);return [Math.cos(i/10*TAU)*d,Math.sin(i/10*TAU)*d];})};}
  enemy(x,y,elite=false,escort=false,offset=null) {return {...body(x,y,elite?18:12),kind:'enemy',elite,escort,offset,shield:elite?2:1,fire:this.rng.range(0,1.4),wander:0,target:this.rng.range(0,TAU)};}
  populationZones() {
    const edge = Math.hypot(this.view.w / 2 + 220, this.view.h / 2 + 220);
    const zone = (spawn, despawn) => {
      const spawnRadius = Math.max(spawn, edge + 300);
      const countRadius = spawnRadius + 200;
      return { spawnRadius, countRadius, despawnRadius: Math.max(despawn, countRadius + 1200) };
    };
    return { asteroid: zone(2000, 6500), enemy: zone(4000, 5200) };
  }
  cullDistant(zones = this.populationZones()) {
    this.asteroids = this.asteroids.filter(a => !a.dead && distance(a, this.ship) <= zones.asteroid.despawnRadius);
    this.enemies = this.enemies.filter(e => !e.dead && (e.escort || distance(e, this.ship) <= zones.enemy.despawnRadius));
  }
  nearby(min, spawnRadius) {
    const halfW = this.view.w / 2 + 220, halfH = this.view.h / 2 + 220;
    for (let i = 0; i < 100; i++) {
      const angle = this.rng.range(0, TAU);
      const d = this.rng.range(Math.max(min, Math.min(halfW, halfH)), spawnRadius);
      const p = { x: this.ship.x + Math.cos(angle) * d, y: this.ship.y + Math.sin(angle) * d };
      if (p.x < 150 || p.y < 150 || p.x > WORLD.width - 150 || p.y > WORLD.height - 150) continue;
      if (Math.abs(p.x - this.ship.x) < halfW && Math.abs(p.y - this.ship.y) < halfH) continue;
      if (this.landmarks.some(l => distance(l, p) < l.r + 150)) continue;
      return p;
    }
    return null;
  }
  populate(zones = this.populationZones()) {
    if (this.spawnAsteroid <= 0) {
      this.spawnAsteroid = 1.2;
      const rocks = this.asteroids.filter(a => !a.dead);
      const nearby = rocks.filter(a => distance(a, this.ship) <= zones.asteroid.countRadius).length;
      let fragments = rocks.reduce((sum, a) => sum + fragmentCost(a), 0);
      for (let i = 0; i < Math.min(6, 28 - nearby); i++) {
        const size = this.rng.next() < .12 ? 4 : 3;
        const cost = fragmentCost({ size });
        if (fragments + cost > POPULATION.asteroidFragments) break;
        const p = this.nearby(220, zones.asteroid.spawnRadius);
        if (!p) continue;
        this.asteroids.push(this.asteroid(size, p.x, p.y));
        fragments += cost;
      }
    }
    if (this.spawnEnemy <= 0) {
      this.spawnEnemy = 3.2;
      const regular = this.enemies.filter(e => !e.dead && !e.escort);
      const nearby = regular.filter(e => distance(e, this.ship) <= zones.enemy.countRadius).length;
      const count = Math.min(6, 12 - nearby, POPULATION.regularEnemies - regular.length);
      for (let i = 0; i < count; i++) {
        const p = this.nearby(1800, zones.enemy.spawnRadius);
        if (p) this.enemies.push(this.enemy(p.x, p.y, (p.x < 16000 || p.x > 64000) && this.rng.next() < .6));
      }
    }
  }
  activate(kind) {
    if(!Object.hasOwn(this.stock,kind)||this.lives<=0||this.pendingRespawn||(!this.sectorComplete&&!this.stock[kind])||this.timers[kind]>0)return false;
    if(!this.sectorComplete)this.stock[kind]--;if(kind==='mine'){this.mines.push({...body(this.ship.x,this.ship.y,32),ttl:60});this.timers.mine=.5;}else this.timers[kind]=8;
    if (Object.hasOwn(this.powerUses, kind)) this.powerUses[kind]++;
    if(kind==='boost')this.boosts++;if(kind==='shield'){this.spawnShield=false;this.event('shield');}return true;
  }
  fire(o,enemy=false,angle=o.angle,boss=false) {
    const speed=enemy?(boss?380:400*(o.elite?1.2:1)):598;
    this.bullets.push({...body(o.x+Math.cos(angle)*(o.r+4),o.y+Math.sin(angle)*(o.r+4),boss?6:2),vx:Math.cos(angle)*speed+o.vx*(enemy?.2:1),vy:Math.sin(angle)*speed+o.vy*(enemy?.2:1),ttl:enemy?2:3.3,enemy});
  }
  burst(o,color) { for(let i=0;i<9&&this.particles.length<180;i++){const a=this.rng.range(0,TAU),speed=this.rng.range(30,120);this.particles.push({...body(o.x,o.y),vx:Math.cos(a)*speed,vy:Math.sin(a)*speed,ttl:1.2,angle:a,color});} }
  popup(o,text,color='#fff') { if(this.popups.length<35)this.popups.push({x:o.x,y:o.y,text:String(text),ttl:.75,color}); }
  awardPoints(points, target, text = points, color = '#fff') {
    if (this.bossDefeated) return;
    this.score += points;
    if (target) this.popup(target, text, color);
  }
  escortMultiplier(target = this.ship, contact = 1) {
    if (this.lives <= 0 || this.pendingRespawn) return 1;
    const within = (object, freighter) => {
      // Use positions at impact for shots that cross a zone boundary this frame.
      const at = (o, axis, previous) => (o[previous] ?? o[axis]) + (o[axis] - (o[previous] ?? o[axis])) * contact;
      const dx = at(object, 'x', 'px') - at(freighter, 'x', 'px');
      const dy = at(object, 'y', 'py') - at(freighter, 'y', 'py');
      return dx * dx + dy * dy <= escortRadius(freighter) ** 2;
    };
    return this.freighters.some(f => within(this.ship, f) && within(target, f)) ? 3 : 1;
  }
  split(a,scoring=false,multiplier=1) {
    if(a.dead)return;a.dead=true;if(scoring)this.event('asteroid',a);
    if(scoring){const score=10*(5-a.size)*multiplier;this.awardPoints(score,a,multiplier===3?`${score} ×3`:score,COLORS.boost);}
    if(a.size>1)for(let i=0;i<2;i++){const b=this.asteroid(a.size-1,a.x,a.y),angle=Math.atan2(a.vy,a.vx)+this.rng.range(-.9,.9),speed=Math.hypot(a.vx,a.vy)*1.2;b.vx=Math.cos(angle)*speed;b.vy=Math.sin(angle)*speed;this.asteroids.push(b);}
  }
  killEnemy(e,credit=true,multiplier=1,mine=false) {if(e.dead)return;if(credit&&e.escort)this.escortsAlerted=true;e.dead=true;if(credit){this.kills++;if(mine)this.mineKills++;const score=(80+(e.elite?100:0))*multiplier;this.awardPoints(score,e,multiplier===3?`${score} ×3`:score,COLORS.enemy);}this.event('explode',e);this.burst(e,e.elite?COLORS.elite:COLORS.enemy);}
  damageBoss(multiplier=1,mine=false) {
    if (!this.boss || this.enemies.some(e => e.escort && !e.dead)) return;
    this.escortsAlerted = true;
    this.boss.hp -= 10;
    this.awardPoints(10 * multiplier, this.boss, multiplier === 3 ? '30 ×3' : 10, COLORS.boss);
    if (this.boss.hp <= 0) {
      this.event('explode', this.boss);
      this.burst(this.boss, COLORS.boss);
      this.boss = null;
      if (mine) this.mineKills++;
      this.awardPoints(900 * multiplier);
      this.bossDefeated = true;
      const objectives = this.objectives();
      this.runResult = { score: this.score, time: this.time,
        mode: this.passive ? 'passive' : 'normal',
        objectivesCompleted: objectives.filter(([, done]) => done).length,
        objectivesTotal: objectives.length };
    }
  }
  die(cause) {
    if (this.timers.shield > 0 || this.god || this.lives <= 0 || this.pendingRespawn) return;
    if (this.passive) {
      if (this.passiveHitCooldown > 0) return;
      const lost = this.bossDefeated ? 0 : Math.min(50, this.score);
      this.score -= lost;
      this.passiveHitCooldown = 1;
      this.popup(this.ship, lost ? `−${lost}` : 'HIT', COLORS.enemy);
      return;
    }
    this.event('explode'); this.burst(this.ship, '#eee');
    this.lives--; this.death = cause;
    this.pendingRespawn = this.lives > 0;
    this.thrust = this.braking = false; this.strafe = 0;
  }
  respawn() {
    if (!this.pendingRespawn || this.lives <= 0) return false;
    Object.assign(this.ship, body(WORLD.width / 2, WORLD.height / 2), { angle: -Math.PI / 2 });
    this.timers.shield = 10; this.spawnShield = true;
    this.timers.boost = this.timers.spread = this.timers.rapid = this.timers.fire = this.timers.mine = 0;
    this.pendingRespawn = false;
    return true;
  }
  discover(view=this.view) {
    if (this.boss && !this.boss.discovered &&
        Math.abs(this.boss.x - this.ship.x) < view.w / 2 + this.boss.r &&
        Math.abs(this.boss.y - this.ship.y) < view.h / 2 + this.boss.r) {
      this.boss.discovered = true;
    }
    for (const freighter of this.freighters) {
      if (!freighter.discovered &&
          Math.abs(freighter.x - this.ship.x) < view.w / 2 + freighter.r &&
          Math.abs(freighter.y - this.ship.y) < view.h / 2 + freighter.r) {
        freighter.discovered = true;
      }
    }
    for(const p of this.landmarks)if(p.kind==='planet'&&!this.discovered.includes(p.id)&&Math.abs(p.x-this.ship.x)<view.w/2+p.r&&Math.abs(p.y-this.ship.y)<view.h/2+p.r){
      this.discovered.push(p.id);const r=new Random(this.seed+p.id*7919),a=r.range(0,TAU),d=p.r+r.range(120,260),letters='ABCDEFGHJKLMNPQRSTUVWXYZ',digits='23456789';this.beacons.push({x:clamp(p.x+Math.cos(a)*d,0,80000),y:clamp(p.y+Math.sin(a)*d,0,60000),id:p.id,code:r.pick(letters)+r.pick(letters)+'-'+r.pick(digits)+r.pick(digits)});this.event('discover',p);
    }
  }
  inSanctuary() {
    return this.lives > 0 && !this.pendingRespawn && this.beacons.some(beacon =>
      (beacon.scanTime ?? 0) >= BEACON_SCAN.duration && distance(this.ship, beacon) <= BEACON_SCAN.radius);
  }
  scanBeacons(dt) {
    if (this.lives <= 0 || this.pendingRespawn) return;
    for (const beacon of this.beacons) {
      const progress = beacon.scanTime ?? 0;
      if (progress >= BEACON_SCAN.duration || distance(this.ship, beacon) > BEACON_SCAN.radius) continue;
      const next = progress + dt;
      beacon.scanTime = next >= BEACON_SCAN.duration - 1e-9 ? BEACON_SCAN.duration : next;
      if (beacon.scanTime === BEACON_SCAN.duration) {
        this.awardPoints(BEACON_SCAN.points, beacon, `+${BEACON_SCAN.points}`, COLORS.captured);
        this.events.push({ type: 'scan', x: beacon.x, y: beacon.y, code: beacon.code });
      }
    }
  }
  scanPlanetCores(dt) {
    if (this.lives <= 0 || this.pendingRespawn) return;
    for (const planet of this.landmarks) {
      if (planet.kind !== 'planet') continue;
      const progress = planet.coreScanTime ?? 0;
      if (progress >= PLANET_CORE.duration || distance(this.ship, planet) > PLANET_CORE.radius) continue;
      const next = progress + dt;
      planet.coreScanTime = next >= PLANET_CORE.duration - 1e-9 ? PLANET_CORE.duration : next;
      if (planet.coreScanTime === PLANET_CORE.duration) {
        this.awardPoints(PLANET_CORE.points, planet, `+${PLANET_CORE.points}`, COLORS.captured);
        this.events.push({ type: 'core', x: planet.x, y: planet.y });
      }
    }
  }
  update(dt,input={}) {
    if(this.lives<=0||this.pendingRespawn)return;this.time+=dt;const s=this.ship;
    for(const k of Object.keys(this.timers))this.timers[k]=Math.max(0,this.timers[k]-dt);
    this.passiveHitCooldown = Math.max(0, this.passiveHitCooldown - dt);
    if (this.passiveHitCooldown < 1e-9) this.passiveHitCooldown = 0;
    if(this.god)this.timers.shield=10;
    const mult=this.timers.boost>0?1.5:1;
    s.angle+=(input.turn||0)*200*Math.PI/180*dt;
    if(input.aim!=null)s.angle=turn(s.angle,input.aim,320*Math.PI/180*dt);
    const cx=Math.cos(s.angle),sy=Math.sin(s.angle);this.thrust=!!input.thrust;this.braking=!!input.brake;this.strafe=input.strafe||0;
    if(input.thrust){s.vx+=cx*260*mult*dt;s.vy+=sy*260*mult*dt;}
    if(input.reverse){const forward=s.vx*cx+s.vy*sy,v=Math.hypot(s.vx,s.vy);if(forward>10){const f=Math.max(0,v-360*dt)/v;s.vx*=f;s.vy*=f;}else{s.vx-=cx*120*dt;s.vy-=sy*120*dt;}}
    s.vx+=-sy*this.strafe*260*mult*dt;s.vy+=cx*this.strafe*260*mult*dt;
    if(input.brake){s.vx*=Math.exp(-6*dt);s.vy*=Math.exp(-6*dt);}
    const speed=Math.hypot(s.vx,s.vy);if(speed>380*mult){s.vx*=380*mult/speed;s.vy*=380*mult/speed;}
    move(s,dt);bounded(s);
    if(input.fire&&this.timers.fire<=0){this.timers.fire=.18*(this.timers.rapid>0?.55:1);for(const a of this.timers.spread>0?[-12,0,12]:[0])this.fire(s,false,s.angle+a*Math.PI/180);this.event('shoot');}
    const zones=this.populationZones();this.cullDistant(zones);
    this.spawnAsteroid-=dt;this.spawnEnemy-=dt;this.populate(zones);
    const escorts=this.enemies.filter(e=>e.escort&&!e.dead);
    if(this.boss){const b=this.boss;if(escorts.length&&!this.escortsAlerted){if(distance(b,b.route[b.index])<220)b.index=(b.index+1)%8;steer(b,heading(b,b.route[b.index]),120,1.4,dt);}else{steer(b,heading(b,s),distance(b,s)<220?0:190,1.4,dt);b.fire-=dt;if(b.fire<=0){this.fire(b,true,b.angle,true);b.fire=1.6;}}bounded(b);}
    const sanctuary = this.inSanctuary();
    for(const e of this.enemies){
      if(e.escort&&this.boss&&!this.escortsAlerted){const b=this.boss,c=Math.cos(b.angle),n=Math.sin(b.angle),p={x:b.x+e.offset.x*c-e.offset.y*n,y:b.y+e.offset.x*n+e.offset.y*c};steer(e,heading(e,p),Math.min(280,distance(e,p)/dt),2.9,dt);bounded(e);continue;}
      const d=distance(e,s);e.pursuing=(d<600&&(!sanctuary||e.provoked||e.escort))||(e.escort&&this.escortsAlerted);e.wander-=dt;if(e.wander<=0){e.wander=this.rng.range(.8,2.2);e.target=e.angle+this.rng.range(-2.1,2.1);}
      steer(e,e.pursuing?heading(e,s):e.target,(e.pursuing?(d<100&&Math.hypot(s.vx,s.vy)<40?0:140):120)*(e.elite?1.2:1),e.pursuing?1.92:1.15,dt);e.fire-=dt;
      if(e.pursuing&&d<400&&e.fire<=0){this.fire(e,true);e.fire=1.4/(e.elite?1.2:1);}
      if(e.escort)bounded(e);else if(d>zones.enemy.despawnRadius||e.x<0||e.y<0||e.x>80000||e.y>60000)e.dead=true;
    }
    for(const f of this.freighters){let target=f.returning?f.from:f.to;if(distance(f,target)<160){f.returning=!f.returning;target=f.returning?f.from:f.to;}steer(f,heading(f,target),f.speed,100,dt);}
    for(const c of this.cargo)if(!c.dead)c.angle+=dt*.12;
    for(const a of this.asteroids){move(a,dt);a.angle+=a.spin*dt;if(a.x<0||a.y<0||a.x>80000||a.y>60000||distance(a,s)>zones.asteroid.despawnRadius)a.dead=true;}
    for(const b of this.bullets){move(b,dt);b.ttl-=dt;if(b.ttl<=0||b.x<0||b.y<0||b.x>80000||b.y>60000)b.dead=true;}
    this.collide();
    if (this.pendingRespawn || this.lives <= 0) { this.cleanUp(); return; }
    for(const m of this.mines){m.ttl-=dt;if(m.ttl<=0){m.dead=true;continue;}const active=this.enemies.filter(e=>!e.dead),unshielded=this.boss&&!active.some(e=>e.escort);if(active.some(e=>distance(e,m)<e.r+32)||(unshielded&&distance(this.boss,m)<104)){m.dead=true;for(const e of active)if(distance(e,m)<Math.max(96,e.r+32))this.killEnemy(e,true,1,true);if(unshielded&&distance(this.boss,m)<168)this.damageBoss(1,true);this.burst(m,COLORS.mine);}}
    for(const p of this.particles){move(p,dt);p.ttl-=dt;}for(const p of this.popups){p.y-=85*dt;p.ttl-=dt;}
    this.cleanUp();
    this.discover();
    this.scanBeacons(dt);
    this.scanPlanetCores(dt);
  }
  cleanUp() {
    this.asteroids=this.asteroids.filter(a=>!a.dead);this.enemies=this.enemies.filter(e=>!e.dead);this.bullets=this.bullets.filter(b=>!b.dead);this.mines=this.mines.filter(m=>!m.dead);this.particles=this.particles.filter(p=>p.ttl>0);this.popups=this.popups.filter(p=>p.ttl>0);
  }
  collide() {
    if (this.pendingRespawn || this.lives <= 0) return;
    const grid=new SpatialGrid(),s=this.ship;
    for(const o of [...this.asteroids,...this.enemies,...this.cargo,...(this.boss?[this.boss]:[])])if(!o.dead)grid.insert(o);
    for (const b of this.bullets) {
      if (b.dead) continue;
      const candidates = grid.sweep(b, 2).filter(o =>
        !o.dead && (!b.enemy || o.kind === 'asteroid') && (o.kind !== 'boss' || o === this.boss));
      if (b.enemy) candidates.push(s);
      else candidates.push(...this.pickupGrid.sweep(b, 2).filter(p => !p.dead && p.kind === 'boost_canister'));
      let target = null, firstContact = Infinity;
      for (const candidate of candidates) {
        const contact = collisionTime(b, candidate, 2);
        if (contact !== null && contact < firstContact) {
          target = candidate;
          firstContact = contact;
        }
      }
      if (!target) continue;
      b.dead = true;
      const multiplier = b.enemy ? 1 : this.escortMultiplier(target, firstContact);
      if (target === s) {
        this.die('enemy bullet');
        if (this.pendingRespawn || this.lives <= 0) return;
      }
      else if (target.kind === 'asteroid') this.split(target, !b.enemy, multiplier);
      else if (target.kind === 'enemy') {
        if (target.escort) this.escortsAlerted = true;
        if (target.shield > 0) {
          target.shield--; if (target.shield === 0) target.provoked = true; this.awardPoints(20 * multiplier, target, multiplier === 3 ? '60 ×3' : 20, COLORS.shield);
        } else this.killEnemy(target, true, multiplier);
      } else if (target.kind === 'cargo') this.damageCargo(target);
      else if (target.kind === 'boss') {
        this.escortsAlerted = true;
        this.damageBoss(multiplier);
      }
      else if (--target.hp <= 0) {
        target.kind = 'boost'; this.popup(target, 'BOOST', COLORS.boost);
      }
    }
    for(const p of this.pickupGrid.sweep(s))if(!p.dead&&p.kind!=='boost_canister'&&hits(s,p)){p.dead=true;this.stock[p.kind]+=1;this.popup(p,'+1 '+p.kind.toUpperCase(),COLORS[p.kind]);}
    for (const o of grid.sweep(s)) if (!o.dead && o.kind !== 'cargo' && hits(s, o)) {
      this.die(o.kind === 'enemy' ? 'enemy ship' : o.kind);
      if (this.pendingRespawn || this.lives <= 0) return;
    }
    for (const l of this.landmarks) {
      const sheltered = l.kind === 'planet' && distance(s, l) <= PLANET_CORE.radius;
      if (!sheltered && hits(s, l)) this.die(l.kind);
      if (this.pendingRespawn || this.lives <= 0) return;
      for (const a of this.asteroids) if (!a.dead && hits(a, l)) this.split(a);
    }
    for(const e of this.enemies)if(!e.dead&&e.shield<=0&&grid.sweep(e).some(a=>a.kind==='asteroid'&&!a.dead&&hits(e,a)))this.killEnemy(e,false);
  }
  objectives() {
    const planetCount = this.landmarks.filter(p => p.kind === 'planet').length;
    const progress = (label, count, target) => [`${label} (${Math.min(target, count)}/${target})`, count >= target];
    return [
      ['First kill', this.kills >= 1],
      progress('Discover all planets', this.discovered.length, planetCount),
      progress('Destroy 10 enemies', this.kills, 10),
      progress('Destroy 50 enemies', this.kills, 50),
      progress('Boost 20 times', this.boosts, 20),
      progress('Use shield 20 times', this.powerUses.shield, 20),
      progress('Use rapid fire 20 times', this.powerUses.rapid, 20),
      progress('Use spread fire 20 times', this.powerUses.spread, 20),
      progress('Destroy 20 enemies with mines', this.mineKills, 20),
      progress('Open all cargo containers', this.cargo.filter(c => c.dead).length, CARGO.count),
      ['Defeat the enemy flagship', this.bossDefeated]
    ];
  }
  completeSector() {
    if (this.sectorComplete || this.lives <= 0 || this.pendingRespawn || !this.objectives().every(([,done]) => done)) return false;
    this.sectorComplete = true;
    return true;
  }
  save() {const {rng,pickupGrid,events,...state}=this;return JSON.stringify({version:1,state,rng:rng.state});}
  static load(text) {
    if (typeof text !== 'string' || text.length > 8 * 1024 * 1024) throw new Error('Invalid save size');
    const data = JSON.parse(text);
    const s = validateSave(data, WORLD);
    // Old passive saves kept the normal shield timer permanently filled.
    if (s.passive && s.passiveHitCooldown === undefined) {
      s.timers.shield = 0;
      s.spawnShield = false;
    }
    s.passiveHitCooldown ??= 0;
    // Legacy completed flights have no recoverable flagship finish time.
    s.runResult ??= null;
    const g=Object.assign(Object.create(Game.prototype),s);g.rng=new Random(data.rng);g.pendingRespawn ??= false;g.passive ??= false;g.sectorComplete ??= false;g.powerUses ??= {shield:0,rapid:0,spread:0};g.mineKills ??= 0;g.spawnShield ??= g.time<10||g.timers.shield>8;g.events=[];if(!g.cargo)g.generateCargo();g.reindex();return g;
  }
}
