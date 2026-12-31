import { Game, WORLD, COLORS, clamp, distance, escortRadius, BEACON_SCAN, PLANET_CORE } from './game.js';
const canvas=document.querySelector('#game'),ctx=canvas.getContext('2d');
const panel=document.querySelector('#panel'),welcome=panel.innerHTML;
// Reuse the initial launch choices on every screen that starts a fresh world.
const newWorldChoices = panel.querySelector('.start-actions').innerHTML
  .replace('data-action="play"', 'data-action="new-normal"')
  .replace('data-action="passive"', 'data-action="new-passive"');
const SHIELD_RADIUS = { starting: 40, powerup: 16 };
const ui=Object.fromEntries(['status','completion','lives','inventory','score','flight-time','escort','sanctuary','coordinates','performance','notice'].map(id=>[id,document.getElementById(id)]));
let width=innerWidth,height=innerHeight,zoom=.5;
let game=new Game(undefined,{w:width/zoom,h:height/zoom}),mode='welcome',debug=false,muted=false,noticeUntil=0,last=performance.now(),accumulator=0,hudTimer=0;
let renderDirty = true;
canvas.style.cursor = 'crosshair';
let mouseFiring = false;
canvas.addEventListener('pointerdown', event => {
  if (event.pointerType === 'mouse' && event.button === 0 && mode === 'playing') {
    mouseFiring = true;
    pointer.x = event.clientX; pointer.y = event.clientY; pointer.known = true;
    unlockAudio();
    event.preventDefault();
  }
});
addEventListener('pointerup', event => { if (event.button === 0) mouseFiring = false; });
addEventListener('pointercancel', () => { mouseFiring = false; });

const pointer = { x: 0, y: 0, known: false };
addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse') return;
  pointer.x = event.clientX; pointer.y = event.clientY; pointer.known = true;
}, { passive: true });
document.addEventListener('mouseleave', () => { pointer.known = false; mouseFiring = false; });


const perfPanel = document.getElementById('performance-panel');
const perf = Object.fromEntries(['fps','frame','work','memory','rocks','entities','effects','memory-note','controller','debug'].map(key => [key, document.getElementById(`perf-${key}`)]));
let perfElapsed = 0, perfFrames = 0, perfWork = 0, perfLastRefresh = 0;
let perfReading = null, perfWasPlaying = false;
function togglePerformance() {
  debug = !debug;
  perfPanel.hidden = !debug;
  ui.performance.setAttribute('aria-expanded', String(debug));
  refreshPerformance(performance.now());
}
ui.performance.addEventListener('click', () => { togglePerformance(); ui.performance.blur(); });
function refreshPerformance(now) {
  perfLastRefresh = now;
  const active = mode === 'playing';
  const reading = active ? perfReading : null;
  const rate = reading ? Math.round(reading.fps) : null;
  const state = !active ? 'paused' : !reading ? 'measuring' : reading.fps >= 55 ? 'smooth' : reading.fps >= 30 ? 'busy' : 'slow';
  const names = { paused: 'Paused', measuring: 'Measuring…', smooth: 'Smooth', busy: 'Below target', slow: 'Slow' };
  ui.performance.dataset.state = state;
  ui.performance.textContent = `${names[state]}${rate === null ? '' : ` · ${rate} FPS`} ${debug ? '▴' : '▾'}`;
  perf.fps.textContent = reading ? `${rate} FPS` : active ? 'Measuring…' : 'Paused';
  perf.frame.textContent = reading ? `${reading.frame.toFixed(1)} ms` : '—';
  perf.work.textContent = reading ? `${reading.work.toFixed(2)} ms` : '—';
  let heap;
  try { heap = performance.memory?.usedJSHeapSize; } catch { /* Optional browser diagnostic. */ }
  const hasHeap = Number.isFinite(heap) && heap >= 0;
  perf.memory.textContent = hasHeap ? `${(heap / 1048576).toFixed(1)} MiB` : 'Unavailable';
  perf['memory-note'].textContent = hasHeap
    ? 'Approximate JavaScript heap only; excludes total browser and GPU memory.'
    : 'This browser does not expose memory usage.';
  perf.rocks.textContent = String(game.asteroids.length);
  perf.entities.textContent = `${game.enemies.length + (game.boss ? 1 : 0)} / ${game.bullets.length}`;
  perf.effects.textContent = `${game.particles.length} / ${game.mines.length}`;
  perf.controller.textContent = padName;
  perf.debug.textContent = `Debug shield: ${game.god ? 'ON' : 'off'} · Last death: ${game.death || 'none'}`;
}
const keys=new Set();let padPrevious=[],padName='No controller';
const stars=Array.from({length:500},()=>({x:Math.random()*2048,y:Math.random()*1536,r:Math.random()<.9?1:2,b:35+Math.random()*60}));
// Decorative placement is independent of the simulation RNG and save state.
const nebulaImage = new Image();
let nebulaReady = false;
nebulaImage.onload = () => { nebulaReady = true; renderDirty = true; };
nebulaImage.src = new URL('../assets/images/Wispy Teal and Purple Nebula.png', import.meta.url).href;
const nebulas = [];
for (let row = 0; row <= 6; row++) {
  for (let col = 0; col <= 8; col++) {
    // Keep the starting area clear; preserve every other formation's placement.
    if (col === 4 && row === 3) continue;
    const variation = (col * 37 + row * 61) % 101 / 100;
    const x = col * 10000 + 1200 + Math.sin(row * 7 + col * 3) * 1800;
    const y = row * 10000 - 700 + Math.cos(col * 5 + row * 2) * 1800;
    const frontier = clamp(Math.abs(x - WORLD.width / 2) / (WORLD.width / 2), 0, 1);
    nebulas.push({ x, y, size: 6500 + variation * 2200,
      angle: variation * Math.PI * 2, opacity: .13 + frontier * .07 });
  }
}
const soundFiles={shoot:'shoot-default',explode:'explode-default',asteroid:'explode-asteroid',shield:'shield-default',discover:'discover-default'};
const soundPools=Object.fromEntries(Object.entries(soundFiles).map(([key,name])=>[key,Array.from({length:key==='shoot'?6:3},()=>{const a=new Audio(`assets/audio/${name}.wav`);a.preload='auto';return a;})]));
const lastSound={};let audioUnlocked=false;
const thrusterSound = new Audio('assets/audio/thrusters-default.mp3');
thrusterSound.preload = 'auto';
thrusterSound.loop = true;
thrusterSound.volume = .8;
let thrusterActive = false;
function syncThrusterSound(thrust) {
  const active = !!thrust && mode === 'playing' && game.lives > 0 &&
    !game.pendingRespawn && !muted && audioUnlocked && !document.hidden;
  if (active === thrusterActive) return;
  thrusterActive = active;
  if (active) {
    const playing = thrusterSound.play();
    if (playing) playing.catch(() => {});
  } else {
    thrusterSound.pause();
    thrusterSound.currentTime = 0;
  }
}

function unlockAudio(){if(audioUnlocked)return;audioUnlocked=true;for(const pool of Object.values(soundPools))for(const a of pool){a.muted=true;const p=a.play();if(p)p.then(()=>{a.pause();a.currentTime=0;a.muted=false;}).catch(()=>{a.muted=false;});}}
// Asteroid bands use world units, independent of screen size and zoom.
const asteroidAudio = { volume: .7 * .8 * .7, close: 600, medium: 1400, far: 2400 };
function sound(event) {
  if (muted || !audioUnlocked) return;
  const now = performance.now();
  if (now - (lastSound[event.type] || 0) < (event.type === 'asteroid' ? 80 : 30)) return;
  const d = distance(event, game.ship);
  let volume;
  if (event.type === 'asteroid') {
    const gain = d <= asteroidAudio.close ? 1 : d <= asteroidAudio.medium ? .5 : d < asteroidAudio.far ? .2 : 0;
    volume = asteroidAudio.volume * gain;
  } else {
    volume = event.type === 'discover' ? .6 : clamp((2400 - d) / 1800, 0, 1) * (event.type === 'shoot' ? .45 : .7);
  }
  if (volume <= 0) return;
  const pool = soundPools[event.type];
  if (!pool) return;
  const a = pool.find(a => a.paused || a.ended) || pool[0];
  lastSound[event.type] = now;
  a.currentTime = 0;
  a.volume = volume;
  const p = a.play();
  if (p) p.catch(() => {});
}
function notify(text){ui.notice.textContent=text;noticeUntil=performance.now()+4000;}
function resize(){renderDirty=true;width=innerWidth;height=innerHeight;const dpr=Math.min(devicePixelRatio||1,2);canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);game.view={w:width/zoom,h:height/zoom};}
addEventListener('resize',resize);resize();
// Keep the original storage keys so existing flights survive the DIZASTEROID rename.
const COMPLETION_SAVE_KEY = 'disasteroid.completion.v1';
let completionAvailable = false;
try { completionAvailable = !!localStorage.getItem(COMPLETION_SAVE_KEY); } catch { /* Storage may be unavailable. */ }
function refreshCompletionButtons() {
  document.querySelectorAll('[data-action="load-completion"]').forEach(button => { button.hidden = !completionAvailable; });
}
function saveCompletion() {
  if (!game.sectorComplete) return;
  const status = document.getElementById('completion-save-status');
  const retry = document.querySelector('[data-action="save-completion"]');
  try {
    localStorage.setItem(COMPLETION_SAVE_KEY, game.save());
    completionAvailable = true;
    if (status) status.textContent = 'Completion saved. Your manual save is unchanged.';
    if (retry) retry.hidden = true;
    refreshCompletionButtons();
    notify('✓ Completion saved');
  } catch {
    if (status) status.textContent = 'Autosave failed. Unlimited powerups are unlocked for this flight; retry saving before leaving.';
    if (retry) retry.hidden = false;
    notify('Completion autosave failed. Your manual save is unchanged.');
  }
}
const kinds=['shield','rapid','spread','boost','mine'];
ui.inventory.innerHTML=kinds.map((kind,i)=>`<button data-power="${kind}" title="${kind} (${i+1})" style="color:${COLORS[kind]}"><kbd class="power-key">Key ${i+1}</kbd><b class="power-count">0</b><small class="power-label">${kind}</small><span class="power-timer"></span></button>`).join('');
function formatFlightTime(seconds) {
  const total = Math.floor(seconds + 1e-9);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const secs = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${secs}` : `${minutes}:${secs}`;
}
function setMode(next){syncThrusterSound(false);if(game.pendingRespawn&&!['new','victory'].includes(next))next='respawn';else if(next==='playing'&&game.lives<=0)next='gameover';renderDirty=true;hudTimer=1;mode=next;keys.clear();mouseFiring=false;accumulator=0;panel.hidden=['playing','map'].includes(next);if(next==='welcome'){panel.innerHTML=welcome;refreshCompletionButtons();return;}if(next==='help'){panel.innerHTML=welcome;panel.querySelector('.primary').textContent='Resume flight';panel.querySelector('[data-action=passive]')?.remove();refreshCompletionButtons();return;}if(next==='playing'||next==='map')return;
  const container=document.createElement('div');container.className='panel-content';
  if(next==='objectives'){container.innerHTML='<p class="eyebrow">FLIGHT RECORD</p><h1>Objectives</h1>';for(const [text,done] of game.objectives()){const row=document.createElement('div');row.className='objective'+(done?' done':'');row.textContent=(done?'[✓] ':'[ ] ')+text;container.append(row);}}
  else if(next==='victory') {
    container.innerHTML='<p class="eyebrow">FLIGHT COMPLETE</p><h1>Flagship defeated</h1>';
    const result = game.runResult;
    const summary = document.createElement('p');
    summary.textContent = `Final score: ${game.score.toLocaleString()} · Finish time: ${result ? formatFlightTime(result.time) : 'Unavailable for this older save'}`;
    const details = document.createElement('p');
    details.textContent = `${(result?.mode ?? (game.passive ? 'passive' : 'normal')) === 'passive' ? 'Passive' : 'Normal'} Mode${result ? ` · Objectives at finish: ${result.objectivesCompleted}/${result.objectivesTotal}` : ''}`;
    const hint = document.createElement('p'); hint.className='small';
    hint.textContent='Your score is locked. Continue exploring to finish remaining objectives. Save your flight to keep this result.';
    container.append(summary,details,hint);
  }
  else if(next==='complete') {
    container.innerHTML='<p class="eyebrow">ALL OBJECTIVES COMPLETE</p><h1>Sector complete</h1><p>Unlimited powerup charges unlocked. Durations and cooldowns still apply.</p>';
    const score=document.createElement('p');score.textContent=`Score: ${game.score.toLocaleString()}`;
    const status=document.createElement('p');status.id='completion-save-status';status.className='small';status.setAttribute('role','status');
    container.append(score,status);
  }
  else if(next==='respawn') {
    container.innerHTML='<p class="eyebrow">SHIP LOST / FLIGHT PAUSED</p><h1>Ship destroyed</h1>';
    const reason=document.createElement('p');
    reason.textContent=`Cause: ${game.death}. ${game.lives} ${game.lives===1?'life':'lives'} remaining.`;
    const hint=document.createElement('p');hint.className='small';
    hint.textContent='Respawn when you’re ready. You’ll return to the center with ten seconds of shield protection. Enter / controller Start also respawns.';
    container.append(reason,hint);
  }
  else if(next==='gameover'){container.innerHTML='<p class="eyebrow">SIGNAL LOST</p><h1>Game over</h1>';const p=document.createElement('p');p.textContent=`${game.death} destroyed your ship. Final score: ${game.score.toLocaleString()}`;container.append(p);}
  else if(next==='new'){container.innerHTML='<p class="eyebrow">NEW EXPEDITION</p><h1>New world?</h1><p>This replaces your current flight. Your saved game stays available.</p>';}
  else container.innerHTML='<p class="eyebrow">FLIGHT ON HOLD</p><h1>Paused</h1>';
  const actions=document.createElement('div');actions.className='start-actions';actions.style.marginTop='28px';actions.innerHTML=next==='victory'?'<button class="primary" data-action="play">Continue exploring</button><button data-action="save">Save flight</button>':next==='complete'?'<button class="primary" data-action="play">Continue exploring</button><button data-action="save-completion" hidden>Retry autosave</button>':next==='respawn'?'<button class="primary" data-action="respawn">Respawn</button><button data-action="save">Save flight</button>':next==='new'?`${newWorldChoices}<button data-action="play">Cancel</button>`:next==='gameover'?newWorldChoices:'<button class="primary" data-action="play">Resume flight</button><button data-action="save">Save flight</button><button data-action="new-prompt">New world</button>';
  if (completionAvailable && next==='paused') {
    const load=document.createElement('button');load.dataset.action='load-completion';load.textContent='Load completion save';actions.append(load);
  }
  if (game.bossDefeated && ['paused','gameover','complete','objectives'].includes(next)) {
    const results = document.createElement('button');results.dataset.action='results';results.textContent='View flight results';actions.append(results);
  }
  container.append(actions);panel.replaceChildren(container);refreshCompletionButtons();
}
function startFlight(passive, fresh = true) {
  if (fresh) game = new Game(undefined, { w: width / zoom, h: height / zoom });
  game.passive = passive;
  if (passive) { game.timers.shield = 0; game.spawnShield = false; }
  resize();
  setMode('playing');
  notify(passive ? 'Passive Mode · Hits cost up to 50 points. Shields protect your score.' : `Normal Mode · New world / seed ${game.seed}`);
}
function action(name){
  unlockAudio();
  if(name==='save'){try{localStorage.setItem('disasteroid.save.v1',game.save());notify('✓ Flight saved in this browser.');}catch{notify('Save failed: browser storage is unavailable or full.');}return;}
  if(name==='load'||name==='load-completion'){try{const data=localStorage.getItem(name==='load-completion'?COMPLETION_SAVE_KEY:'disasteroid.save.v1');if(!data){notify('No saved flight in this slot yet.');return;}const loaded=Game.load(data);game=loaded;resize();setMode(game.lives>0?'playing':'gameover');notify(name==='load-completion'?'Completion save restored.':'Saved flight restored.');}catch{notify('Could not load this save. Your current flight is unchanged.');}return;}
  if(name==='results'){if(game.bossDefeated)setMode('victory');return;}
  if(name==='save-completion'){saveCompletion();return;}
  if(name==='new-normal'||name==='new-passive'){if(mode==='new'||mode==='gameover')startFlight(name==='new-passive');return;}
  if(name==='respawn'){if(game.respawn())setMode('playing');return;}
  if(name==='new-prompt'){setMode('new');return;}
  if(name==='passive'&&mode==='welcome'){startFlight(true,false);return;}
  if(name==='play'){setMode(game.lives>0?'playing':'gameover');return;}
  if(name==='pause'){if(mode==='welcome')return;setMode(mode==='playing'?'paused':'playing');return;}
  if(name==='map'){if(mode==='welcome'||game.lives<=0)return;setMode(mode==='map'?'playing':'map');return;}
  if(name==='objectives'||name==='help'){if(mode==='welcome'&&name==='objectives')return;setMode(mode===name?'playing':name);}
}
document.addEventListener('click',e=>{const button=e.target.closest('button');if(!button)return;if(button.dataset.action)action(button.dataset.action);if(button.dataset.power&&mode==='playing')game.activate(button.dataset.power);button.blur();});
document.querySelector('#sound').onclick=e=>{muted=!muted;e.target.textContent=muted?'Sound off':'Sound on';unlockAudio();if(muted)syncThrusterSound(false);if(muted)for(const pool of Object.values(soundPools))for(const a of pool)a.pause();};
document.querySelector('#fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{notify('Fullscreen is unavailable in this browser.');}};
const consumed=new Set(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','F1','F2','F3','F5','F6']);
addEventListener('keydown',e=>{
  if(e.ctrlKey||e.metaKey||e.altKey)return;if(consumed.has(e.code))e.preventDefault();if(e.repeat)return;
  keys.add(e.code);unlockAudio();
  if(e.code==='Enter'&&mode==='respawn')action('respawn');else if(e.code==='Escape')action('pause');else if(e.code==='KeyM')action('map');else if(e.code==='KeyO')action('objectives');else if(e.code==='KeyH')action('help');else if(e.code==='KeyN'&&mode!=='welcome')action('new-prompt');else if(e.code==='F5')action('save');else if(e.code==='F6')action('load');else if(e.code==='F1')togglePerformance();else if(e.code==='F2'&&mode==='playing'){game.god=!game.god;if(game.god)for(const k of kinds)game.stock[k]+=4;else game.timers.shield=0;notify(game.god?'Debug shield enabled (+4 supplies)':'Debug shield disabled');}else if(e.code==='F3')sound({type:'explode',...game.ship});else if(e.code.startsWith('Digit')&&mode==='playing')game.activate(kinds[Number(e.code.slice(5))-1]);
});
addEventListener('keyup',e=>keys.delete(e.code));
function pauseOnBlur(){syncThrusterSound(false);keys.clear();mouseFiring=false;if(mode==='playing')setMode('paused');for(const pool of Object.values(soundPools))for(const a of pool)a.pause();}
addEventListener('blur',pauseOnBlur);document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseOnBlur();});
function input(){
  const has=(...codes)=>codes.some(k=>keys.has(k));
  const out={turn:0,thrust:has('KeyW','ArrowUp'),reverse:false,strafe:Number(has('KeyD'))-Number(has('KeyA')),brake:has('KeyS','ArrowDown','ShiftLeft','ShiftRight'),fire:has('Space')||mouseFiring};
  const dx = pointer.x - width / 2, dy = pointer.y - height / 2;
  // Keep the current heading when the pointer is on top of the ship.
  if (pointer.known && Math.hypot(dx, dy) > 8) out.aim = Math.atan2(dy, dx);
  const pad=Array.from(navigator.getGamepads?.()||[]).find(p=>p&&p.mapping==='standard');padName=pad?.id||'No standard controller';
  if(!pad){padPrevious=[];return out;}
  const b=i=>!!pad.buttons[i]?.pressed,pressed=i=>b(i)&&!padPrevious[i];
  if(document.hasFocus()&&!document.hidden){
    if(pressed(9)){if(mode==='respawn')action('respawn');else if(mode==='welcome')action('play');else action('pause');}if(pressed(8))action('map');
    if(mode==='playing'){
      // Either stick aims; releasing it preserves the heading until the mouse moves.
      const sticks = [[pad.axes[2] || 0, pad.axes[3] || 0], [pad.axes[0] || 0, pad.axes[1] || 0]];
      const aimStick = sticks.find(([x, y]) => Math.hypot(x, y) > .2);
      if (aimStick) { out.aim = Math.atan2(aimStick[1], aimStick[0]); pointer.known = false; }
      for(const [button,kind] of [[2,'shield'],[3,'boost'],[1,'spread'],[0,'rapid']])if(pressed(button))game.activate(kind);
      if(pressed(10)||pressed(11))game.activate('mine');
      out.thrust||=b(6)||b(12);out.brake||=b(13);out.fire||=b(7);out.strafe+=Number(b(15)||b(5))-Number(b(14)||b(4));
    }
  }
  padPrevious=pad.buttons.map(b=>b.pressed);return out;
}
function line(points,color,width=2,closed=true){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));if(closed)ctx.closePath();ctx.stroke();}
function circle(x,y,r,color,fill=false,lw=2){ctx.beginPath();ctx.arc(x,y,Math.max(.5,r),0,Math.PI*2);ctx[fill?'fillStyle':'strokeStyle']=color;ctx.lineWidth=lw;fill?ctx.fill():ctx.stroke();}
function label(text,x,y,color='#c8c8c8',size=12,align='left'){ctx.fillStyle=color;ctx.font=`${size}px Consolas, monospace`;ctx.textAlign=align;ctx.fillText(text,x,y);}
function screen(o){return {x:width/2+(o.x-game.ship.x)*zoom,y:height/2+(o.y-game.ship.y)*zoom};}
function visible(o){const p=screen(o),r=(o.r||20)*zoom+40;return p.x>-r&&p.y>-r&&p.x<width+r&&p.y<height+r;}
function drawSectorBoundary() {
  const spacing = 800, margin = 24 / zoom;
  const left = game.ship.x - width / (2 * zoom) - margin;
  const right = game.ship.x + width / (2 * zoom) + margin;
  const top = game.ship.y - height / (2 * zoom) - margin;
  const bottom = game.ship.y + height / (2 * zoom) + margin;
  // Four edge checks; visit only buoy positions within the viewport.
  function edge(horizontal, fixed, length) {
    if (fixed < (horizontal ? top : left) || fixed > (horizontal ? bottom : right)) return;
    const start = Math.max(0, horizontal ? left : top);
    const end = Math.min(length, horizontal ? right : bottom);
    if (start > end) return;
    const point = along => screen(horizontal ? {x:along,y:fixed} : {x:fixed,y:along});
    const a = point(start), b = point(end), path = [[a.x,a.y],[b.x,b.y]];
    line(path, '#123d4c', 7, false);
    line(path, '#528d9f', 1, false);
    for (let along = Math.ceil(start / spacing) * spacing; along <= end; along += spacing) {
      // Horizontal edges own the corner buoys.
      if (!horizontal && (along === 0 || along === length)) continue;
      const p = point(along), r = 9;
      ctx.fillStyle = '#101b23';
      ctx.beginPath();
      ctx.moveTo(p.x,p.y-r); ctx.lineTo(p.x+r,p.y);
      ctx.lineTo(p.x,p.y+r); ctx.lineTo(p.x-r,p.y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#e8ad54'; ctx.lineWidth = 2; ctx.stroke();
      circle(p.x,p.y,2.5,'#a9edff',true);
      if (horizontal) {
        line([[p.x-r-5,p.y-4],[p.x-r-5,p.y+4]], '#e8ad54', 2, false);
        line([[p.x+r+5,p.y-4],[p.x+r+5,p.y+4]], '#e8ad54', 2, false);
      } else {
        line([[p.x-4,p.y-r-5],[p.x+4,p.y-r-5]], '#e8ad54', 2, false);
        line([[p.x-4,p.y+r+5],[p.x+4,p.y+r+5]], '#e8ad54', 2, false);
      }
    }
  }
  edge(true, 0, WORLD.width);
  edge(true, WORLD.height, WORLD.width);
  edge(false, 0, WORLD.height);
  edge(false, WORLD.width, WORLD.height);
}
const shipShape=[[14,0],[-10,-9],[-5,0],[-10,9]];
const bossShape=[[15,0],[8,-9],[-10,-10],[-7,-4],[-14,-4],[-14,4],[-7,4],[-10,10],[8,9]];
const freighterShape=[[12,0],[7,-7],[-12,-7],[-16,-4],[-16,4],[-12,7],[7,7]];
function vessel(o,color,scale=1,thrust=false,shape=shipShape,boosted=false){
  if(!visible(o))return;const p=screen(o);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(o.angle);const sc=zoom*scale;
  if (thrust) {
    const rear = Math.min(...shape.map(([x]) => x));
    const flicker = Math.sin(game.time * 40);
    const length = boosted ? 30 + flicker * 6 : 9 + flicker * 4;
    const halfWidth = boosted ? 7 : 4;
    line([[rear * sc, -halfWidth * sc], [(rear - length) * sc, 0],
          [rear * sc, halfWidth * sc]], '#ffbe78', boosted ? 2 : 1);
    if (boosted) {
      line([[rear * sc, -3 * sc], [(rear - length * .65) * sc, 0],
            [rear * sc, 3 * sc]], '#fff078', 1);
    }
  }
  line(shape.map(([x,y])=>[x*sc,y*sc]),color,shape === freighterShape ? 4.5 : 1.5);
  if (shape === freighterShape) {
    // Four outlined cargo pods, as in the Python freighter renderer.
    for (const x of [-6, -.5]) for (const y of [-3, 3]) {
      circle(x * sc, y * sc, 2.2 * sc, '#be9664', false, 1);
    }
  }
  ctx.restore();
}
function sideThrusters(ship, strafe, braking) {
  const p = screen(ship);
  // Exhaust points away from the hull, opposite the requested movement.
  const sides = braking ? [-1, 1] : [strafe < 0 ? 1 : -1];
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(ship.angle);
  for (const side of sides) {
    for (const [x, length] of [[-2, 9], [2, 6]]) {
      line([[x * zoom, side * 12 * zoom],
            [x * zoom, side * (12 + length) * zoom]], COLORS.boost, 1.5, false);
    }
  }
  ctx.restore();
}
function drawNebulas() {
  if (!nebulaReady) return;
  for (const cloud of nebulas) {
    // A bounding circle includes the corners of the rotated texture.
    if (!visible({ x: cloud.x, y: cloud.y, r: cloud.size * Math.SQRT1_2 })) continue;
    const p = screen(cloud), size = cloud.size * zoom;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(cloud.angle);
    ctx.globalAlpha = cloud.opacity;
    ctx.drawImage(nebulaImage, -size / 2, -size / 2, size, size);
    ctx.restore();
  }
}
function renderWorld(){
  ctx.fillStyle='#05070a';ctx.fillRect(0,0,width,height);
  drawNebulas();
  const tileW=2048,tileH=1536,ox=(((-game.ship.x*.18)%tileW)+tileW)%tileW,oy=(((-game.ship.y*.18)%tileH)+tileH)%tileH;
  for(let tx=ox-tileW;tx<width;tx+=tileW)for(let ty=oy-tileH;ty<height;ty+=tileH)for(const s of stars){const x=s.x+tx,y=s.y+ty;if(x<0||y<0||x>width||y>height)continue;ctx.fillStyle=`rgb(${s.b},${s.b},${s.b})`;ctx.fillRect(x,y,s.r,s.r);}
  drawSectorBoundary();
  for (const freighter of game.freighters) {
    const radius = escortRadius(freighter);
    if (!visible({ ...freighter, r: radius })) continue;
    const p = screen(freighter);
    const active = game.lives > 0 && !game.pendingRespawn && distance(game.ship, freighter) <= radius;
    ctx.save();
    ctx.setLineDash([6, 8]);
    circle(p.x, p.y, radius * zoom, active ? '#be9664' : '#544736', false, active ? 1.5 : 1);
    ctx.restore();
  }
  for(const l of game.landmarks)if(visible(l)){const p=screen(l);circle(p.x,p.y,l.r*zoom,COLORS[l.kind]);}
  for (const planet of game.landmarks) {
    if (planet.kind !== 'planet' || !visible({ ...planet, r: PLANET_CORE.radius })) continue;
    const p = screen(planet), progress = planet.coreScanTime ?? 0;
    const captured = progress >= PLANET_CORE.duration;
    const color = captured ? COLORS.captured : '#ffbe78';
    line([[p.x,p.y-12],[p.x+12,p.y],[p.x,p.y+12],[p.x-12,p.y]],color,2);
    circle(p.x,p.y,4,color,false,1);
    label(captured ? 'CORE CAPTURED' : (game.bossDefeated ? 'PLANET CORE' : `PLANET CORE +${PLANET_CORE.points}`),p.x,p.y-30,color,10,'center');
    ctx.save();ctx.setLineDash([6,8]);
    circle(p.x,p.y,PLANET_CORE.radius*zoom,'#765b3b',false,1);ctx.restore();
    if (game.lives>0&&!game.pendingRespawn&&distance(game.ship,planet)<=PLANET_CORE.radius)
      label('CORE SHELTER · Shield needed to exit',p.x,p.y+(captured?40:58),color,10,'center');
    if (!captured) {
      if (progress > 0) {
        ctx.beginPath();ctx.arc(p.x,p.y,22,-Math.PI/2,-Math.PI/2+progress/PLANET_CORE.duration*Math.PI*2);
        ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke();
      }
      if (game.lives>0&&!game.pendingRespawn&&distance(game.ship,planet)<=PLANET_CORE.radius)
        label(`Core scan… ${Math.floor(progress)}/${PLANET_CORE.duration}s`,p.x,p.y+40,color,11,'center');
    }
  }
  for (const beacon of game.beacons) {
    const progress = beacon.scanTime ?? 0;
    const captured = progress >= BEACON_SCAN.duration;
    if (!visible({ ...beacon, r: BEACON_SCAN.radius })) continue;
    const p = screen(beacon), color = captured ? COLORS.captured : COLORS.shield;
    const inside = game.lives > 0 && !game.pendingRespawn && distance(game.ship, beacon) <= BEACON_SCAN.radius;
    const scanning = !captured && inside;
    ctx.save(); ctx.setLineDash([6, 8]);
    const rangeColor = captured ? (inside ? '#aa8b3f' : '#65532a') : (scanning ? '#507d9e' : '#35536a');
    circle(p.x, p.y, BEACON_SCAN.radius * zoom, rangeColor, false, 1);
    ctx.restore();
    if (!captured) {
      circle(p.x, p.y, 24, '#2d485e', false, 2);
      if (progress > 0) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 24, -Math.PI / 2, -Math.PI / 2 + progress / BEACON_SCAN.duration * Math.PI * 2);
        ctx.strokeStyle = COLORS.shield; ctx.lineWidth = 2; ctx.stroke();
      }
    }
    line(Array.from({length:6},(_,i)=>[p.x+Math.cos(i*Math.PI/3+Math.PI/6)*12,p.y+Math.sin(i*Math.PI/3+Math.PI/6)*12]), color);
    circle(p.x, p.y, 4, color, false, 1);
    line([[p.x,p.y-18],[p.x,p.y+18]], color, 1, false);
    label(beacon.code, p.x + 34, p.y + 4, color);
    if (scanning) label(`Scanning… ${Math.floor(progress)}/${BEACON_SCAN.duration}s`, p.x, p.y + 42, COLORS.shield, 11, 'center');
  }
  for(const a of game.asteroids)if(visible(a)){const p=screen(a);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(a.angle);line(a.shape.map(([x,y])=>[x*zoom,y*zoom]),COLORS.asteroid,1.5);ctx.restore();}
  for (const c of game.cargo) if (!c.dead && visible(c)) {
    const p = screen(c);
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(c.angle);
    const hex = radius => Array.from({length:6}, (_, i) => [Math.cos(i*Math.PI/3)*radius*zoom, Math.sin(i*Math.PI/3)*radius*zoom]);
    const outer = hex(c.r), inner = hex(c.r*.72);
    line(outer, COLORS.cargo, 2);
    line(inner, COLORS.cargo, 1);
    for (let i=0;i<6;i++) line([outer[i], inner[i]], COLORS.cargo, 2, false);
    line(hex(c.r*.28), COLORS.cargo, 1.5);
    for (let i=0;i<3;i++) {
      const a=i*Math.PI*2/3;
      line([[Math.cos(a)*c.r*.28*zoom,Math.sin(a)*c.r*.28*zoom], [Math.cos(a)*c.r*.72*zoom,Math.sin(a)*c.r*.72*zoom]], COLORS.cargo, 1, false);
    }
    ctx.restore();
  }
  for(const b of game.bullets)if(visible(b)){const p=screen(b);circle(p.x,p.y,b.r*zoom,b.enemy?COLORS.enemy:'#fff078',true);}
  for(const m of game.mines)if(visible(m)){const p=screen(m);circle(p.x,p.y,32*zoom,COLORS.mine);circle(p.x,p.y,8*zoom,'#ffaa50',true);for(let i=0;i<5;i++){const a=i/5*Math.PI*2;line([[p.x+Math.cos(a)*20*zoom,p.y+Math.sin(a)*20*zoom],[p.x+Math.cos(a)*40*zoom,p.y+Math.sin(a)*40*zoom]],COLORS.mine,2,false);}}
  if(game.boss){const b=game.boss,p=screen(b);if(visible(b)){if(game.enemies.some(e=>e.escort))circle(p.x,p.y,88*zoom,COLORS.boss);vessel(b,COLORS.boss,6,true,bossShape);label(`${b.hp} / 1000`,p.x,p.y-60,COLORS.boss,10,'center');}}
  for(const e of game.enemies)if(visible(e)){const p=screen(e);if(e.shield>0)circle(p.x,p.y,(e.r+10)*zoom,e.escort?COLORS.boss:e.elite?'#dca0ff':'#ffaa50',false,e.elite?2:1);vessel(e,e.elite?COLORS.elite:COLORS.enemy,e.elite?1.5:1,e.pursuing);}
  for(const f of game.freighters)if(visible(f)){const p=screen(f);circle(p.x,p.y,88.8*zoom,'#78a0c8',false,1);vessel(f,COLORS.freighter,5,true,freighterShape);}
  for(const o of game.pickupGrid.query(game.ship.x,game.ship.y,Math.hypot(width,height)/(2*zoom)+30))if(!o.dead&&visible(o)){const p=screen(o),color=COLORS[o.kind];if(o.kind==='boost_canister'){ctx.strokeStyle=color;ctx.lineWidth=2;ctx.strokeRect(p.x-13,p.y-13,26,26);ctx.lineWidth=1;ctx.strokeRect(p.x-5,p.y-5,10,10);}else{circle(p.x,p.y,12,color);circle(p.x,p.y,3,color,true);}}
  for(const p of game.particles)if(visible(p)){const v=screen(p);ctx.globalAlpha=clamp(p.ttl/1.2,0,1);line([[v.x,v.y],[v.x+Math.cos(p.angle)*8,v.y+Math.sin(p.angle)*8]],p.color,1.5,false);}ctx.globalAlpha=1;
  for(const p of game.popups)if(visible(p)){const v=screen(p);ctx.globalAlpha=clamp(p.ttl/.75,0,1);label(p.text,v.x,v.y,p.color,12,'center');}ctx.globalAlpha=1;
  if(game.lives>0&&!game.pendingRespawn){if(game.timers.shield>0)circle(width/2,height/2,game.spawnShield||game.god?SHIELD_RADIUS.starting:SHIELD_RADIUS.powerup,game.god?COLORS.boss:COLORS.shield,false,2);else if(game.passive){ctx.save();ctx.setLineDash([3,5]);circle(width/2,height/2,SHIELD_RADIUS.starting,game.passiveHitCooldown>.75?COLORS.enemy:'#456580',false,1);ctx.restore();}vessel(game.ship,'#e6e6e6',1,game.thrust,shipShape,game.timers.boost>0);if(game.braking||game.strafe)sideThrusters(game.ship,game.strafe,game.braking);}
  const nearest=game.landmarks.filter(l=>l.kind==='planet'&&game.discovered.includes(l.id)).sort((a,b)=>distance(a,game.ship)-distance(b,game.ship))[0];
  if(nearest&&!visible(nearest)){const angle=Math.atan2(nearest.y-game.ship.y,nearest.x-game.ship.x),d=Math.min((width/2-40)/Math.max(.001,Math.abs(Math.cos(angle))),(height/2-150)/Math.max(.001,Math.abs(Math.sin(angle))));ctx.save();ctx.translate(width/2+Math.cos(angle)*d,height/2+Math.sin(angle)*d);ctx.rotate(angle);line([[-8,-5],[0,0],[-8,5]],COLORS.planet,2,false);ctx.restore();}
}
function renderMap(){
  ctx.fillStyle='#05070a';ctx.fillRect(0,0,width,height);const scale=Math.min((width-100)/80000,(height-240)/60000),w=80000*scale,h=60000*scale,x=(width-w)/2,y=(height-h)/2+35;
  ctx.strokeStyle='#53606c';ctx.lineWidth=1;ctx.strokeRect(x,y,w,h);const p=o=>({x:x+o.x*scale,y:y+o.y*scale});
  for(const l of game.landmarks){if(!game.discovered.includes(l.kind==='moon'?l.parent:l.id))continue;const q=p(l);circle(q.x,q.y,l.r*scale,COLORS[l.kind],false,1);const b=game.beacons.find(b=>b.id===l.id);if(l.kind==='planet'&&b)label(b.code,q.x+6,q.y-6,(b.scanTime??0)>=BEACON_SCAN.duration?COLORS.captured:'#c8c8c8');}
  for(const f of game.freighters){if(!f.discovered)continue;const q=p(f);circle(q.x,q.y,3,COLORS.freighter,true);}
  if(game.boss?.discovered){const q=p(game.boss);circle(q.x,q.y,6,COLORS.boss,true);circle(q.x,q.y,9,COLORS.boss,false,1);}
  const q=p(game.ship);circle(q.x,q.y,4,COLORS.shield,true);circle(q.x,q.y,8,COLORS.shield,false,1);
  label('SECTOR MAP / FLIGHT PAUSED',width/2,135,'#e6e6e6',14,'center');label('Blue: you · Green: planets · Brown: freighters · Gold: flagship',width/2,height-62,'#82909a',11,'center');label('M to return to flight',width/2,height-44,'#78c8ff',11,'center');
}
function updateHUD(){ui.lives.textContent=`Lives ${'△ '.repeat(Math.max(0,game.lives))}`;ui.score.textContent=`${game.bossDefeated ? 'Final score' : 'Score'} ${game.score.toLocaleString()}`;
  ui['flight-time'].textContent = game.bossDefeated ? `Finish time ${game.runResult ? formatFlightTime(game.runResult.time) : 'unavailable'}` : `Flight time ${formatFlightTime(game.time)}`;
  ui.escort.hidden = game.escortMultiplier() !== 3;
  ui.sanctuary.hidden = !game.inSanctuary();
  for (const b of ui.inventory.children) {
    const kind = b.dataset.power, count = game.sectorComplete ? '∞' : game.stock[kind];
    const timer = game.timers[kind] > 0 ? `${game.timers[kind].toFixed(1)}s` : kind === 'shield' && game.passive ? 'Passive' : '';
    b.querySelector('.power-count').textContent = count;
    b.querySelector('.power-label').textContent = kind;
    b.querySelector('.power-timer').textContent = timer;
    b.setAttribute('aria-label', `${kind}, ${game.sectorComplete ? 'unlimited charges' : `${count} available`}, key ${kinds.indexOf(kind) + 1}${timer ? `, active ${timer}` : ''}`);
    b.style.opacity = count || timer ? '1' : '.6';
  }
  ui.coordinates.textContent=`XY: ${Math.round(game.ship.x).toLocaleString()} : ${Math.round(game.ship.y).toLocaleString()}`;
  ui.status.textContent=`SEED ${game.seed}${game.passive ? ' · PASSIVE' : ''}`;
  ui.completion.hidden = !game.sectorComplete;
}
function frame(now){
  const frameStart = performance.now();
  const rawElapsed = Math.max(0, (now - last) / 1000);
  const elapsed = Math.min(rawElapsed, .1);
  last = now;
  const controls = input();
  if (mode === 'playing') {
    accumulator += elapsed;
    while (accumulator >= 1 / 60) {
      const wasDefeated = game.bossDefeated;
      game.update(1 / 60, controls); accumulator -= 1 / 60;
      if (!wasDefeated && game.bossDefeated) { setMode('victory'); break; }
      if (game.pendingRespawn || game.lives <= 0) {
        setMode(game.pendingRespawn ? 'respawn' : 'gameover');
        break;
      }
      if (game.completeSector()) { setMode('complete'); saveCompletion(); break; }
    }
  } else accumulator = 0;
  syncThrusterSound(controls.thrust);
  for (const event of game.events.splice(0)) {
    sound(event.type === 'scan' || event.type === 'core' ? { ...event, type: 'discover' } : event);
    if (event.type === 'discover') notify(`Planet discovered / ${game.discovered.length} charted`);
    if (event.type === 'scan') notify(`Beacon ${event.code} captured${game.bossDefeated ? '' : ` · +${BEACON_SCAN.points} points`}`);
    if (event.type === 'core') notify(`Planet core captured${game.bossDefeated ? '' : ` · +${PLANET_CORE.points} points`}`);
  }
  // A static menu/map keeps its last canvas frame. Continue polling input so
  // controllers can resume immediately without running the renderer underneath.
  if (mode === 'playing' || renderDirty) {
    if (mode === 'map') renderMap();
    else renderWorld();
    renderDirty = false;
  }
  const playing = mode === 'playing';
  if (playing && perfWasPlaying && rawElapsed > 0) {
    // Use the actual frame interval, not the simulation's capped catch-up time.
    perfElapsed += rawElapsed;
    perfFrames++;
    perfWork += performance.now() - frameStart;
    if (perfElapsed >= .5) {
      perfReading = { fps: perfFrames / perfElapsed, frame: perfElapsed * 1000 / perfFrames, work: perfWork / perfFrames };
      perfElapsed = perfFrames = perfWork = 0;
    }
  } else {
    perfElapsed = perfFrames = perfWork = 0;
    perfReading = null;
  }
  if (playing !== perfWasPlaying || now - perfLastRefresh >= 500) refreshPerformance(now);
  perfWasPlaying = playing;
  if (mode === 'playing') hudTimer += elapsed;
  if (hudTimer > .1) { updateHUD(); hudTimer = 0; }
  if (noticeUntil && now > noticeUntil) { ui.notice.textContent = ''; noticeUntil = 0; }
  requestAnimationFrame(frame);
}
refreshCompletionButtons();updateHUD();refreshPerformance(performance.now());requestAnimationFrame(frame);
