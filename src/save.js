// Validate the entire snapshot before any of it becomes the active game.
// Bounds also prevent damaged coordinates/radii from creating enormous grids.
const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const powers = ['shield', 'boost', 'spread', 'mine', 'rapid'];
const stateKeys = new Set([
  'seed', 'time', 'score', 'lives', 'kills', 'boosts', 'powerUses', 'mineKills', 'bossDefeated', 'sectorComplete', 'god', 'passive', 'death',
  'ship', 'spawnShield', 'pendingRespawn', 'passiveHitCooldown', 'runResult', 'stock', 'timers', 'asteroids', 'enemies', 'bullets', 'mines',
  'cargo', 'particles', 'popups', 'landmarks', 'pickups', 'freighters', 'discovered', 'beacons',
  'spawnAsteroid', 'spawnEnemy', 'escortsAlerted', 'view', 'boss', 'thrust', 'braking', 'strafe'
]);
function requireValid(condition, field) {
  if (!condition) throw new Error(`Invalid save: ${field}`);
}
function object(value, field) {
  requireValid(value !== null && typeof value === 'object' && !Array.isArray(value), field);
}
function number(value, field, min = -MAX_COUNT, max = MAX_COUNT) {
  requireValid(Number.isFinite(value) && value >= min && value <= max, field);
}
function integer(value, field, min = 0, max = MAX_COUNT) {
  number(value, field, min, max);
  requireValid(Number.isInteger(value), field);
}
function boolean(value, field) { requireValid(typeof value === 'boolean', field); }
function optionalBoolean(o, key, field) {
  if (key in o) boolean(o[key], `${field}.${key}`);
}
function text(value, field, max = 100) {
  requireValid(typeof value === 'string' && value.length <= max, field);
}
function array(value, field, max, validate) {
  requireValid(Array.isArray(value) && value.length <= max, field);
  value.forEach((entry, i) => validate(entry, `${field}[${i}]`));
}
function point(o, field, world, margin = 0) {
  object(o, field);
  number(o.x, `${field}.x`, -margin, world.width + margin);
  number(o.y, `${field}.y`, -margin, world.height + margin);
}
function body(o, field, world) {
  point(o, field, world, 10000);
  number(o.px, `${field}.px`, -10000, world.width + 10000);
  number(o.py, `${field}.py`, -10000, world.height + 10000);
  number(o.vx, `${field}.vx`, -10000, 10000);
  number(o.vy, `${field}.vy`, -10000, 10000);
  number(o.r, `${field}.r`, 0, 10000);
  requireValid(Math.abs(o.x - o.px) <= 1000 && Math.abs(o.y - o.py) <= 1000, `${field}.previous position`);
  number(o.angle, `${field}.angle`);
  optionalBoolean(o, 'dead', field);
}
function kind(o, expected, field) { requireValid(expected.includes(o.kind), `${field}.kind`); }
function color(value, field) { requireValid(typeof value === 'string' && /^#[\da-f]{3}([\da-f]{3})?$/i.test(value), field); }

export function validateSave(data, world) {
  object(data, 'snapshot');
  requireValid(data.version === 1, 'version');
  integer(data.rng, 'rng', 0, 0xffffffff);
  const s = data.state;
  object(s, 'state');
  integer(s.seed, 'seed', 0, 0xffffffff);
  number(s.time, 'time', 0);
  integer(s.lives, 'lives', 0, 5);
  for (const key of ['score', 'kills', 'boosts']) integer(s[key], key);
  if ('mineKills' in s) integer(s.mineKills, 'mineKills');
  if ('powerUses' in s) {
    object(s.powerUses, 'powerUses');
    for (const kind of ['shield', 'rapid', 'spread']) integer(s.powerUses[kind], `powerUses.${kind}`);
  }
  for (const key of ['bossDefeated', 'god', 'escortsAlerted']) boolean(s[key], key);
  if (s.runResult != null) {
    const result = s.runResult;
    object(result, 'runResult');
    integer(result.score, 'runResult.score');
    number(result.time, 'runResult.time', 0, s.time);
    requireValid(['normal', 'passive'].includes(result.mode), 'runResult.mode');
    integer(result.objectivesTotal, 'runResult.objectivesTotal', 11, 11);
    integer(result.objectivesCompleted, 'runResult.objectivesCompleted', 1, result.objectivesTotal);
    requireValid(s.bossDefeated && result.score === s.score, 'runResult.score');
    requireValid(result.mode === (s.passive ? 'passive' : 'normal'), 'runResult.mode');
  }
  for (const key of ['spawnShield', 'pendingRespawn', 'passive', 'sectorComplete', 'thrust', 'braking']) optionalBoolean(s, key, 'state');
  if ('strafe' in s) number(s.strafe, 'strafe', -2, 2);
  if ('passiveHitCooldown' in s) number(s.passiveHitCooldown, 'passiveHitCooldown', 0, 1);
  requireValid(!s.pendingRespawn || (s.lives > 0 && s.lives < 5), 'pendingRespawn');
  text(s.death, 'death');
  body(s.ship, 'ship', world);
  point(s.ship, 'ship', world);
  number(s.ship.r, 'ship.r', 1, 20);
  object(s.stock, 'stock'); object(s.timers, 'timers');
  for (const key of powers) integer(s.stock[key], `stock.${key}`);
  for (const key of ['shield', 'boost', 'spread', 'rapid', 'fire', 'mine']) number(s.timers[key], `timers.${key}`, 0, 60);
  for (const key of ['spawnAsteroid', 'spawnEnemy']) number(s[key], key, -1, 60);
  object(s.view, 'view');
  number(s.view.w, 'view.w', 0, world.width * 2);
  number(s.view.h, 'view.h', 0, world.height * 2);

  array(s.asteroids, 'asteroids', 4096, (a, field) => {
    body(a, field, world); kind(a, ['asteroid'], field);
    number(a.r, `${field}.r`, 1, 200);
    integer(a.size, `${field}.size`, 1, 4); number(a.spin, `${field}.spin`, -100, 100);
    array(a.shape, `${field}.shape`, 64, (p, f) => {
      requireValid(Array.isArray(p) && p.length === 2, f);
      number(p[0], f, -1000, 1000); number(p[1], f, -1000, 1000);
    });
    requireValid(a.shape.length >= 3, `${field}.shape`);
  });
  array(s.enemies, 'enemies', 1024, (e, field) => {
    body(e, field, world); kind(e, ['enemy'], field);
    number(e.r, `${field}.r`, 1, 20);
    boolean(e.elite, `${field}.elite`); boolean(e.escort, `${field}.escort`);
    optionalBoolean(e, 'pursuing', field);
    optionalBoolean(e, 'provoked', field);
    integer(e.shield, `${field}.shield`, 0, 2);
    for (const key of ['fire', 'wander', 'target']) number(e[key], `${field}.${key}`);
    if (e.escort) {
      object(e.offset, `${field}.offset`);
      number(e.offset.x, `${field}.offset.x`, -1000, 1000);
      number(e.offset.y, `${field}.offset.y`, -1000, 1000);
    }
  });
  requireValid(s.enemies.filter(e => e.escort).length <= 10, 'escorts');
  array(s.bullets, 'bullets', 4096, (b, field) => {
    body(b, field, world); number(b.r, `${field}.r`, 1, 10); number(b.ttl, `${field}.ttl`, 0, 4); boolean(b.enemy, `${field}.enemy`);
  });
  array(s.mines, 'mines', 256, (m, field) => {
    body(m, field, world); number(m.ttl, `${field}.ttl`, 0, 60);
  });
  array(s.particles, 'particles', 256, (p, field) => {
    body(p, field, world); number(p.ttl, `${field}.ttl`, 0, 2); color(p.color, `${field}.color`);
  });
  array(s.popups, 'popups', 64, (p, field) => {
    point(p, field, world, 10000); number(p.ttl, `${field}.ttl`, 0, 1);
    text(p.text, `${field}.text`); color(p.color, `${field}.color`);
  });
  array(s.landmarks, 'landmarks', 128, (l, field) => {
    body(l, field, world); point(l, field, world); kind(l, ['planet', 'moon'], field);
    integer(l.id, `${field}.id`);
    if ('coreScanTime' in l) number(l.coreScanTime, `${field}.coreScanTime`, 0, 5);
    if (l.kind === 'moon') integer(l.parent, `${field}.parent`);
  });
  const planetIds = new Set(s.landmarks.filter(l => l.kind === 'planet').map(l => l.id));
  requireValid(new Set(s.landmarks.map(l => l.id)).size === s.landmarks.length, 'landmark IDs');
  requireValid(s.landmarks.every(l => l.kind === 'planet' || planetIds.has(l.parent)), 'moon parents');
  array(s.pickups, 'pickups', 10000, (p, field) => {
    body(p, field, world); point(p, field, world);
    number(p.r, `${field}.r`, 1, 30);
    kind(p, [...powers, 'boost_canister'], field); integer(p.hp, `${field}.hp`, 0, 4);
    if (p.kind === 'boost_canister') requireValid(p.hp > 0, `${field}.hp`);
  });
  if ('cargo' in s) array(s.cargo, 'cargo', 12, (c, field) => {
    body(c, field, world); point(c, field, world); kind(c, ['cargo'], field);
    number(c.r, `${field}.r`, 48, 48);
    integer(c.hp, `${field}.hp`, 0, 500);
    requireValid(c.hp % 10 === 0 && (c.hp === 0) === !!c.dead, `${field}.hp`);
  });
  array(s.freighters, 'freighters', 100, (f, field) => {
    optionalBoolean(f, 'discovered', field);
    body(f, field, world); point(f.from, `${field}.from`, world); point(f.to, `${field}.to`, world);
    boolean(f.returning, `${field}.returning`); number(f.speed, `${field}.speed`, 0, 1000);
  });
  array(s.discovered, 'discovered', 128, (id, field) => requireValid(planetIds.has(id), field));
  requireValid(new Set(s.discovered).size === s.discovered.length, 'discovered IDs');
  array(s.beacons, 'beacons', 128, (b, field) => {
    if ('scanTime' in b) number(b.scanTime, `${field}.scanTime`, 0, 15);
    point(b, field, world); requireValid(s.discovered.includes(b.id), `${field}.id`);
    requireValid(typeof b.code === 'string' && /^[A-Z]{2}-[2-9]{2}$/.test(b.code), `${field}.code`);
  });
  requireValid(new Set(s.beacons.map(b => b.id)).size === s.beacons.length, 'beacon IDs');
  if (s.boss !== null) {
    const b = s.boss;
    body(b, 'boss', world); kind(b, ['boss'], 'boss');
    optionalBoolean(b, 'discovered', 'boss');
    number(b.r, 'boss.r', 1, 100);
    integer(b.hp, 'boss.hp', 1, 1000); number(b.fire, 'boss.fire');
    array(b.route, 'boss.route', 128, (p, field) => point(p, field, world));
    requireValid(b.route.length > 0, 'boss.route');
    integer(b.index, 'boss.index', 0, b.route.length - 1);
    requireValid(!s.bossDefeated, 'bossDefeated');
  }
  // Ignore unknown top-level fields; they must never shadow Game methods.
  return Object.fromEntries(Object.entries(s).filter(([key]) => stateKeys.has(key)));
}
