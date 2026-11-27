/* Aozora Flight — Valley Run
 * Original arcade flight game. Canvas 2D, pseudo-3D chase view.
 * No network, no external assets. All art is drawn in code; all
 * sounds are generated with WebAudio. Deterministic scenery via a
 * seeded RNG so every run looks the same.
 */
'use strict';

const W = 1280, H = 480;
const HORIZON = 190;          // y of the horizon line on screen
const CAM_DEPTH = 0.9;        // pseudo-3D projection depth factor
const SEG = 100;              // segment length in metres
const DRAW_SEGS = 62;         // how far ahead to draw
const RUNWAY_Z0 = 5200, RUNWAY_Z1 = 5800, RUNWAY_HALF = 15;
const COURSE_END = 6000;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ---------- deterministic RNG ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261126);

// ---------- course data ----------
const RINGS = [
  { z: 400,  x: -40, alt: 110 }, { z: 850,  x: 60,  alt: 130 },
  { z: 1300, x: -80, alt: 100 }, { z: 1750, x: 20,  alt: 140 },
  { z: 2200, x: 90,  alt: 120 }, { z: 2650, x: -60, alt: 150 },
  { z: 3100, x: 40,  alt: 110 }, { z: 3550, x: -90, alt: 130 },
  { z: 4000, x: 10,  alt: 120 }, { z: 4450, x: 0,   alt: 110 },
];
const RING_R = 30; // metres

// Clouds, trees and town buildings: fixed world positions.
const CLOUDS = [];
for (let i = 0; i < 18; i++) {
  CLOUDS.push({
    x: (rng() - 0.5) * 1600, y: 200 + rng() * 160,
    z: Math.floor(rng() * 19000), s: 40 + rng() * 70,
  });
}
const TREES = [];
for (let i = 0; i < 260; i++) {
  const z = Math.floor(rng() * 5600);
  const side = rng() < 0.5 ? -1 : 1;
  TREES.push({ z, x: side * (50 + rng() * 420), h: 9 + rng() * 10 });
}
TREES.sort((a, b) => a.z - b.z);
const BUILDINGS = [];
for (let i = 0; i < 26; i++) {
  const z = 4650 + Math.floor(rng() * 520);
  const side = rng() < 0.5 ? -1 : 1;
  BUILDINGS.push({ z, x: side * (45 + rng() * 180), w: 14 + rng() * 18, h: 10 + rng() * 22 });
}
BUILDINGS.sort((a, b) => a.z - b.z);

// River meanders across the valley floor.
function riverX(z) { return 220 * Math.sin(z * 0.00045) + 80 * Math.sin(z * 0.0013); }

// ---------- game state ----------
const S = {
  state: 'title',           // title | playing | paused | over
  outcome: null,            // 'landed' | 'crashed' | null
  crashReason: '',
  z: 0, x: 0, alt: 105,     // metres (alt above valley floor)
  speed: 62,                // m/s
  throttle: 0.7,
  pitch: 0,                 // deg, + = climb
  roll: 0,                  // deg, + = bank right
  heading: 0,               // deg, 0 = runway heading 270
  vspeed: 0,                // m/s vertical
  time: 0, score: 0,
  ringsHit: 0, ringsMissed: 0,
  warn: '', warnT: 0,
  best: 0,
  muted: false,
  mouseX: 0.5, mouseY: 0.5, mouseActive: false,
  prop: 0,                  // propeller animation phase
  flash: 0,
};

function resetGame() {
  S.state = 'playing'; S.outcome = null; S.crashReason = '';
  S.z = 0; S.x = 0; S.alt = 105; S.speed = 62; S.throttle = 0.7;
  S.pitch = 0; S.roll = 0; S.heading = 0; S.vspeed = 0;
  S.time = 0; S.score = 0; S.ringsHit = 0; S.ringsMissed = 0;
  S.warn = ''; S.warnT = 0;
  for (const r of RINGS) { r.passed = undefined; }
}

function fmtTime(t) {
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
const kt = ms => Math.round(ms * 1.94384);
const ft = m => Math.round(m * 3.28084);
function hdgText(h) {
  const d = ((Math.round(h) % 360) + 360) % 360;
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return String(d).padStart(3, '0') + '° ' + names[Math.round(d / 22.5) % 16];
}

// ---------- sound (WebAudio, generated, no files) ----------
const Sound = {
  ctx: null, engOsc: null, engGain: null,
  ensure() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        this.engOsc = this.ctx.createOscillator();
        this.engOsc.type = 'sawtooth';
        this.engOsc.frequency.value = 70;
        const filt = this.ctx.createBiquadFilter();
        filt.type = 'lowpass'; filt.frequency.value = 420;
        this.engGain = this.ctx.createGain();
        this.engGain.gain.value = 0;
        this.engOsc.connect(filt); filt.connect(this.engGain);
        this.engGain.connect(this.ctx.destination);
        this.engOsc.start();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { /* audio is optional */ }
  },
  engine(on, throttle, speed) {
    if (!this.ctx || S.muted) return;
    const t = this.ctx.currentTime;
    this.engGain.gain.setTargetAtTime(on ? 0.015 + throttle * 0.03 : 0, t, 0.2);
    this.engOsc.frequency.setTargetAtTime(55 + throttle * 55 + speed * 0.25, t, 0.2);
  },
  tone(freq, dur, type, vol, when = 0) {
    if (!this.ctx || S.muted) return;
    try {
      const t = this.ctx.currentTime + when;
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.ctx.destination);
      o.start(t); o.stop(t + dur + 0.05);
    } catch (e) {}
  },
  ring() { this.tone(880, 0.18, 'sine', 0.14); this.tone(1318, 0.3, 'sine', 0.12, 0.09); },
  crash() {
    if (!this.ctx || S.muted) return;
    try {
      const len = this.ctx.sampleRate * 0.5;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const g = this.ctx.createGain(); g.gain.value = 0.25;
      src.connect(g); g.connect(this.ctx.destination); src.start();
    } catch (e) {}
    this.tone(90, 0.5, 'sawtooth', 0.15);
  },
  land() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.12, i * 0.12)); },
};

// ---------- input ----------
const keys = {};
window.addEventListener('keydown', e => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  keys[e.key] = true;
  if (e.key === 'Enter' && (S.state === 'title' || S.state === 'over')) { Sound.ensure(); resetGame(); }
  if ((e.key === 'r' || e.key === 'R') && S.state === 'over') { Sound.ensure(); resetGame(); }
  if ((e.key === 'p' || e.key === 'P' || e.key === 'Escape')) {
    if (S.state === 'playing') S.state = 'paused';
    else if (S.state === 'paused') S.state = 'playing';
  }
  if (e.key === 'm' || e.key === 'M') S.muted = !S.muted;
});
window.addEventListener('keyup', e => { keys[e.key] = false; });
// Pointer events cover mouse and touch alike: dragging on the canvas
// steers, on desktop and on phones. A tap still starts the game.
function setPointer(e) {
  const r = canvas.getBoundingClientRect();
  S.mouseX = (e.clientX - r.left) / r.width;
  S.mouseY = (e.clientY - r.top) / r.height;
  S.mouseActive = true;
}
canvas.addEventListener('pointermove', setPointer);
canvas.addEventListener('pointerdown', setPointer);
canvas.addEventListener('click', () => {
  Sound.ensure();
  if (S.state === 'title' || S.state === 'over') resetGame();
});

// On-screen touch buttons (shown only on coarse-pointer devices).
// Direction buttons hold the matching arrow key; throttle buttons step
// the throttle while held.
document.querySelectorAll('#touch [data-key]').forEach(btn => {
  const key = btn.dataset.key;
  const on = e => { e.preventDefault(); Sound.ensure(); keys[key] = true; S.mouseActive = false; };
  const off = e => { e.preventDefault(); keys[key] = false; };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
});
document.querySelectorAll('#touch [data-thr]').forEach(btn => {
  const step = Number(btn.dataset.thr) * 0.15;
  let timer = null;
  const apply = () => { S.throttle = Math.max(0, Math.min(1, S.throttle + step)); };
  const on = e => { e.preventDefault(); Sound.ensure(); apply(); timer = setInterval(apply, 120); };
  const off = e => { e.preventDefault(); if (timer) { clearInterval(timer); timer = null; } };
  btn.addEventListener('pointerdown', on);
  btn.addEventListener('pointerup', off);
  btn.addEventListener('pointercancel', off);
  btn.addEventListener('pointerleave', off);
});

// ---------- update / physics ----------
function update(dt) {
  S.time += dt;
  S.prop += dt * (20 + S.throttle * 40);

  // Throttle: W/S keys, Shift = full, Ctrl = idle.
  if (keys['w'] || keys['W']) S.throttle = Math.min(1, S.throttle + dt * 0.5);
  if (keys['s'] || keys['S']) S.throttle = Math.max(0, S.throttle - dt * 0.5);
  if (keys['Shift']) S.throttle = 1;
  if (keys['Control']) S.throttle = 0;

  // Pitch / roll: keyboard first, mouse steers when no arrow keys.
  const kPitch = (keys['ArrowUp'] ? 1 : 0) - (keys['ArrowDown'] ? 1 : 0); // Up = climb, Down = descend
  const kRoll = (keys['ArrowRight'] ? 1 : 0) - (keys['ArrowLeft'] ? 1 : 0);
  let targetPitch, targetRoll;
  if (kPitch || kRoll) {
    targetPitch = kPitch * 10; targetRoll = kRoll * 45;
    S.mouseActive = false;
  } else if (S.mouseActive) {
    targetPitch = (0.5 - S.mouseY) * 20;
    targetRoll = (S.mouseX - 0.5) * 90;
  } else { targetPitch = 0; targetRoll = 0; }
  S.pitch += (Math.max(-12, Math.min(12, targetPitch)) - S.pitch) * Math.min(1, dt * 4);
  S.roll += (Math.max(-50, Math.min(50, targetRoll)) - S.roll) * Math.min(1, dt * 4);

  // Speed chases the throttle setting; drag grows in a climb.
  const targetSpeed = 25 + S.throttle * 75 - Math.max(0, S.pitch) * 0.9;
  S.speed += (targetSpeed - S.speed) * Math.min(1, dt * 0.55);

  // Turn: banked flight changes heading; heading drifts the plane sideways.
  S.heading += -S.roll * 0.28 * dt;
  S.heading = Math.max(-28, Math.min(28, S.heading));
  if (!kRoll && !S.mouseActive) S.heading *= Math.max(0, 1 - dt * 0.15); // gentle self-centring
  S.x += Math.sin(S.heading * Math.PI / 180) * S.speed * dt;

  // Vertical speed from pitch; stall if too slow.
  let vs = S.speed * Math.sin(S.pitch * Math.PI / 180);
  if (S.speed < 35) { vs = Math.min(vs, -6); S.warn = 'STALL — THROTTLE UP'; S.warnT = 1; }
  S.vspeed = vs;
  S.alt += vs * dt;

  // Rings: crossing a ring's z tests the distance to its centre.
  const prevZ = S.z;
  S.z += S.speed * dt;
  for (const r of RINGS) {
    if (r.passed === undefined && prevZ < r.z && S.z >= r.z) {
      const d = Math.hypot(S.x - r.x, S.alt - r.alt);
      if (d < RING_R) {
        r.passed = true; S.ringsHit++; S.score += 100;
        S.flash = 0.35; Sound.ring();
      } else { r.passed = false; S.ringsMissed++; }
    }
  }

  // Warnings.
  if (Math.abs(S.x) > 550) { S.warn = 'OUT OF THE VALLEY — TURN BACK'; S.warnT = 1; }
  if (S.alt < 25 && S.z < RUNWAY_Z0) { S.warn = 'PULL UP — TERRAIN'; S.warnT = 1; }
  if (S.alt > 320) { S.warn = 'TOO HIGH — RINGS ARE LOW'; S.warnT = 1; }
  if (S.warnT > 0) S.warnT -= dt;

  // Ground / runway / bounds.
  if (S.alt <= 0.5) {
    const onRunway = S.z >= RUNWAY_Z0 && S.z <= RUNWAY_Z1 && Math.abs(S.x) <= RUNWAY_HALF;
    if (onRunway && S.vspeed >= -4.5 && S.speed <= 88) return endGame('landed');
    if (onRunway) return endGame('crashed', S.vspeed < -4.5 ? 'Hard landing — you came down too fast' : 'Too fast to land — you ran off the runway');
    return endGame('crashed', 'You hit the valley floor');
  }
  if (Math.abs(S.x) > 720) return endGame('crashed', 'You flew out of the valley');
  if (S.z >= COURSE_END && S.alt > 0.5) return endGame('crashed', 'You overshot the runway');

  Sound.engine(true, S.throttle, S.speed);
}

function endGame(outcome, reason) {
  S.state = 'over'; S.outcome = outcome; S.crashReason = reason || '';
  S.alt = Math.max(0, S.alt);
  S.throttle = 0; S.pitch = 0; S.roll = 0;
  if (outcome === 'landed') {
    const bonus = 400 + Math.max(0, 240 - Math.floor(S.time));
    S.score += bonus;
    Sound.land();
  } else Sound.crash();
  Sound.engine(false, 0, 0);
  if (S.score > S.best) S.best = S.score;
}

// ---------- projection ----------
function project(wx, wy, wz) {
  const dz = wz - S.z;
  if (dz < 8) return null;
  const s = CAM_DEPTH / dz;
  return {
    x: W / 2 + s * (wx - S.x) * 300,
    y: HORIZON + s * (S.alt - wy) * 240,
    s,
  };
}

// ---------- drawing helpers ----------
function ridge(offset, amp, base, color, parallax) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, HORIZON + 2);
  for (let sx = 0; sx <= W; sx += 16) {
    const wx = sx / W * 2000 + S.x * parallax + S.z * 0.00012 * 1000 * parallax;
    const y = base - Math.abs(Math.sin(wx * 0.011 + offset) * 0.6 + Math.sin(wx * 0.004 + offset * 2) * 0.4) * amp;
    ctx.lineTo(sx, y);
  }
  ctx.lineTo(W, HORIZON + 2);
  ctx.closePath(); ctx.fill();
}

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, HORIZON + 30);
  g.addColorStop(0, '#3f7fd0'); g.addColorStop(0.55, '#7fb2e5');
  g.addColorStop(0.85, '#f6c98a'); g.addColorStop(1, '#f9dcae');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, HORIZON + 30);

  // Sun, upper right.
  const sx = 1060, sy = 62;
  const sg = ctx.createRadialGradient(sx, sy, 4, sx, sy, 90);
  sg.addColorStop(0, 'rgba(255,244,200,0.95)');
  sg.addColorStop(0.25, 'rgba(255,220,130,0.75)');
  sg.addColorStop(1, 'rgba(255,220,130,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sx, sy, 90, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(sx, sy, 26, 0, Math.PI * 2); ctx.fill();

  // Mt. Aozora, the valley's snow-capped landmark, far ahead right.
  const mx = 880 - S.x * 0.06, my = HORIZON;
  ctx.fillStyle = '#5d7ea6';
  ctx.beginPath(); ctx.moveTo(mx - 210, my); ctx.lineTo(mx, my - 165); ctx.lineTo(mx + 210, my); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f4f8ff';
  ctx.beginPath(); ctx.moveTo(mx - 62, my - 112); ctx.lineTo(mx, my - 165); ctx.lineTo(mx + 62, my - 112);
  ctx.lineTo(mx + 30, my - 96); ctx.lineTo(mx, my - 108); ctx.lineTo(mx - 30, my - 96); ctx.closePath(); ctx.fill();

  // Mountain ridges, two parallax layers.
  ridge(1.7, 58, HORIZON - 6, '#7d9cc4', 0.10);
  ridge(4.2, 44, HORIZON - 2, '#5f8458', 0.22);
}

function drawGround() {
  // Valley floor, drawn as alternating strips rushing toward the camera.
  const seg0 = Math.floor(S.z / SEG);
  ctx.fillStyle = '#6da24f';
  ctx.fillRect(0, HORIZON, W, H - HORIZON);
  for (let k = DRAW_SEGS - 1; k >= 0; k--) {
    const seg = seg0 + k;
    const z0 = seg * SEG, z1 = z0 + SEG;
    const p0 = project(S.x - 900, 0, z0), p1 = project(S.x + 900, 0, z0);
    const q0 = project(S.x - 900, 0, z1), q1 = project(S.x + 900, 0, z1);
    if (!p0 || !p1 || !q0 || !q1) continue;
    ctx.fillStyle = seg % 2 ? '#79ad58' : '#6da24f';
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(q1.x, q1.y); ctx.lineTo(q0.x, q0.y);
    ctx.closePath(); ctx.fill();

    // River: a blue band meandering across the floor.
    const rx0 = riverX(z0), rx1 = riverX(z1);
    const a = project(rx0 - 20, 0, z0), b = project(rx0 + 20, 0, z0);
    const c = project(rx1 + 20, 0, z1), d = project(rx1 - 20, 0, z1);
    if (a && b && c && d) {
      ctx.fillStyle = '#3f8fd2';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
      ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
      ctx.closePath(); ctx.fill();
    }

    // Runway: grey strip with centreline, threshold bars and edge lights.
    if (z1 > RUNWAY_Z0 && z0 < RUNWAY_Z1) {
      const rz0 = Math.max(z0, RUNWAY_Z0), rz1 = Math.min(z1, RUNWAY_Z1);
      const l0 = project(-RUNWAY_HALF, 0, rz0), r0 = project(RUNWAY_HALF, 0, rz0);
      const l1 = project(-RUNWAY_HALF, 0, rz1), r1 = project(RUNWAY_HALF, 0, rz1);
      if (l0 && r0 && l1 && r1) {
        ctx.fillStyle = '#4a4d52';
        ctx.beginPath();
        ctx.moveTo(l0.x, l0.y); ctx.lineTo(r0.x, r0.y);
        ctx.lineTo(r1.x, r1.y); ctx.lineTo(l1.x, l1.y);
        ctx.closePath(); ctx.fill();
        // Centreline dashes.
        ctx.fillStyle = '#f5f5f0';
        const c0 = project(-1.2, 0, rz0), c1 = project(1.2, 0, rz0);
        const c2 = project(1.2, 0, rz1), c3 = project(-1.2, 0, rz1);
        if (c0 && c1 && c2 && c3) {
          ctx.beginPath();
          ctx.moveTo(c0.x, c0.y); ctx.lineTo(c1.x, c1.y);
          ctx.lineTo(c2.x, c2.y); ctx.lineTo(c3.x, c3.y);
          ctx.closePath(); ctx.fill();
        }
        // Edge lights.
        ctx.fillStyle = '#ffb347';
        for (const ex of [-RUNWAY_HALF, RUNWAY_HALF]) {
          const e = project(ex, 1.5, rz0);
          if (e && e.s > 0.0004) { ctx.beginPath(); ctx.arc(e.x, e.y, Math.max(1.5, e.s * 900), 0, Math.PI * 2); ctx.fill(); }
        }
      }
    }
  }

  // Trees (far to near so near ones paint over far ones).
  for (let i = TREES.length - 1; i >= 0; i--) {
    const t = TREES[i];
    if (t.z < S.z + 10 || t.z > S.z + DRAW_SEGS * SEG) continue;
    const base = project(t.x, 0, t.z);
    const top = project(t.x, t.h, t.z);
    if (!base || !top || base.s < 0.00025) continue;
    const wdt = Math.max(2, base.s * 2400);
    ctx.fillStyle = '#2f6b2f';
    ctx.beginPath();
    ctx.moveTo(base.x - wdt / 2, base.y); ctx.lineTo(top.x, top.y); ctx.lineTo(base.x + wdt / 2, base.y);
    ctx.closePath(); ctx.fill();
  }

  // Town beside the runway approach.
  for (let i = BUILDINGS.length - 1; i >= 0; i--) {
    const b = BUILDINGS[i];
    if (b.z < S.z + 10 || b.z > S.z + DRAW_SEGS * SEG) continue;
    const bl = project(b.x - b.w / 2, 0, b.z), br = project(b.x + b.w / 2, 0, b.z);
    const tl = project(b.x - b.w / 2, b.h, b.z), tr = project(b.x + b.w / 2, b.h, b.z);
    if (!bl || !br || !tl || !tr || bl.s < 0.0003) continue;
    ctx.fillStyle = '#c98f5f';
    ctx.beginPath();
    ctx.moveTo(bl.x, bl.y); ctx.lineTo(br.x, br.y);
    ctx.lineTo(tr.x, tr.y); ctx.lineTo(tl.x, tl.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8a5a35';
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y); ctx.lineTo(tr.x, tr.y);
    ctx.lineTo((tr.x + tl.x) / 2, tl.y - Math.max(2, bl.s * 1800));
    ctx.closePath(); ctx.fill();
    // Lit windows.
    ctx.fillStyle = '#ffe9a8';
    const wy = (bl.y + tl.y) / 2;
    if (br.x - bl.x > 6) ctx.fillRect((bl.x + br.x) / 2 - 1, wy, 2.5, 3);
  }
}

function drawClouds() {
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  for (const c of CLOUDS) {
    let dz = c.z - S.z;
    if (dz < -50) dz += 19000; // clouds recycle behind the camera
    if (dz < 20 || dz > 9000) continue;
    const p = project(c.x, c.y, c.z + (dz < 0 ? 19000 : 0));
    if (!p) continue;
    const r = Math.max(6, p.s * c.s * 300);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r * 1.6, r * 0.55, 0, 0, Math.PI * 2);
    ctx.ellipse(p.x - r * 0.7, p.y + r * 0.15, r * 0.9, r * 0.4, 0, 0, Math.PI * 2);
    ctx.ellipse(p.x + r * 0.7, p.y + r * 0.12, r, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function nextRing() {
  for (const r of RINGS) if (r.passed === undefined) return r;
  return null;
}

function drawRings() {
  const nr = nextRing();
  for (const r of RINGS) {
    if (r.passed === true) continue;
    if (r.z < S.z + 5 || r.z > S.z + DRAW_SEGS * SEG) continue;
    const p = project(r.x, r.alt, r.z);
    if (!p) continue;
    const rad = Math.max(3, p.s * RING_R * 240);
    const isNext = r === nr;
    ctx.save();
    ctx.lineWidth = isNext ? 6 : 4;
    ctx.strokeStyle = isNext ? '#ffcf3f' : '#d8a020';
    ctx.shadowColor = isNext ? '#ffcf3f' : '#d8a020';
    ctx.shadowBlur = isNext ? 18 : 6;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rad, rad * 0.92, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = 'rgba(0,0,0,0.10)';
    ctx.beginPath(); ctx.ellipse(p.x, p.y, rad * 0.82, rad * 0.75, 0, 0, Math.PI * 2); ctx.fill();
    if (isNext) {
      const pulse = 1 + 0.12 * Math.sin(S.time * 6);
      ctx.save();
      ctx.font = 'bold 15px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 4;
      const label = 'RING ' + (RINGS.indexOf(r) + 1) + ' — ' + Math.round(r.z - S.z) + ' m';
      const ly = Math.min(H - 108, p.y + rad * pulse + 20);
      ctx.strokeText(label, p.x, ly);
      ctx.fillText(label, p.x, ly);
      ctx.restore();
    }
  }
}

// ---------- the aircraft (chase view, drawn from behind) ----------
function drawPlane() {
  const px = W / 2, py = 348 + Math.sin(S.time * 2.2) * 1.5;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-S.roll * Math.PI / 180 * 0.55);
  ctx.scale(1, 1);

  // Engine glow + contrails.
  ctx.fillStyle = 'rgba(255,180,80,0.85)';
  ctx.beginPath(); ctx.ellipse(0, 26, 7 + S.throttle * 6, 12 + S.throttle * 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
  for (const off of [-46, 46]) {
    ctx.beginPath(); ctx.moveTo(off, 6); ctx.lineTo(off + (S.roll * 0.4), 58); ctx.stroke();
  }

  // Main wings.
  ctx.fillStyle = '#e8543f';
  ctx.beginPath();
  ctx.moveTo(-14, -2); ctx.lineTo(-118, 14); ctx.lineTo(-112, 26); ctx.lineTo(-12, 14);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(14, -2); ctx.lineTo(118, 14); ctx.lineTo(112, 26); ctx.lineTo(12, 14);
  ctx.closePath(); ctx.fill();
  // Wingtip lights (blink).
  const blink = Math.sin(S.time * 5) > 0;
  ctx.fillStyle = blink ? '#ff4444' : '#991111';
  ctx.beginPath(); ctx.arc(-114, 19, 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = blink ? '#33ff66' : '#116622';
  ctx.beginPath(); ctx.arc(114, 19, 4, 0, Math.PI * 2); ctx.fill();

  // Tailplane + fin.
  ctx.fillStyle = '#c93a2c';
  ctx.beginPath(); ctx.moveTo(-6, -52); ctx.lineTo(-34, -40); ctx.lineTo(-30, -32); ctx.lineTo(-4, -40); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(6, -52); ctx.lineTo(34, -40); ctx.lineTo(30, -32); ctx.lineTo(4, -40); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-3, -58); ctx.lineTo(0, -86); ctx.lineTo(5, -58); ctx.closePath(); ctx.fill();

  // Fuselage (rounded, shaded).
  const fg = ctx.createLinearGradient(-14, 0, 14, 0);
  fg.addColorStop(0, '#f6f6f2'); fg.addColorStop(0.5, '#ffffff'); fg.addColorStop(1, '#c9ced6');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(0, -62);
  ctx.bezierCurveTo(13, -58, 15, -30, 13, 0);
  ctx.bezierCurveTo(12, 22, 7, 34, 0, 36);
  ctx.bezierCurveTo(-7, 34, -12, 22, -13, 0);
  ctx.bezierCurveTo(-15, -30, -13, -58, 0, -62);
  ctx.closePath(); ctx.fill();

  // Lit cockpit windows.
  ctx.fillStyle = '#8fe8ff';
  ctx.beginPath(); ctx.ellipse(-5, -46, 4.5, 8, -0.15, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(5, -46, 4.5, 8, 0.15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.ellipse(-6, -49, 1.6, 3, -0.15, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(4, -49, 1.6, 3, 0.15, 0, Math.PI * 2); ctx.fill();

  // Registration + stripe.
  ctx.fillStyle = '#e8543f';
  ctx.fillRect(-13, -18, 26, 5);
  ctx.fillStyle = '#22303c';
  ctx.font = 'bold 9px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('AOZORA-1', 0, 12);
  ctx.restore();
}

// ---------- HUD + instruments ----------
function drawHUD() {
  // Top bar.
  ctx.fillStyle = 'rgba(8,20,32,0.72)';
  ctx.fillRect(0, 0, W, 38);
  ctx.fillStyle = '#ffd34d';
  ctx.font = 'bold 19px "Segoe UI", monospace';
  ctx.textAlign = 'left';
  const items = [
    'ALT  ' + ft(S.alt) + ' FT',
    'SPD  ' + kt(S.speed) + ' KT',
    'HDG  ' + hdgText(S.heading),
    'THR  ' + Math.round(S.throttle * 100) + '%',
  ];
  let x = 18;
  for (const it of items) { ctx.fillText(it, x, 26); x += ctx.measureText(it).width + 34; }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8fe8ff';
  ctx.fillText('RINGS ' + S.ringsHit + '/' + RINGS.length + '   SCORE ' + S.score + '   ' + fmtTime(S.time), W - 18, 26);

  // Compass strip.
  ctx.fillStyle = 'rgba(8,20,32,0.72)';
  ctx.fillRect(W / 2 - 200, 38, 400, 18);
  ctx.fillStyle = '#cfe3f2'; ctx.font = '11px "Segoe UI", monospace'; ctx.textAlign = 'center';
  for (let d = -60; d <= 60; d += 15) {
    const h = ((Math.round(S.heading) + d) % 360 + 360) % 360;
    const label = h % 90 === 0 ? ['N', 'E', 'S', 'W'][Math.round(h / 90) % 4] : String(h);
    ctx.fillText(label, W / 2 + d * 3.2, 51);
  }
  ctx.fillStyle = '#ffd34d';
  ctx.beginPath(); ctx.moveTo(W / 2, 38); ctx.lineTo(W / 2 - 5, 30); ctx.lineTo(W / 2 + 5, 30); ctx.closePath(); ctx.fill();

  // Next-ring / runway guidance arrow.
  const nr = nextRing();
  const target = nr || { x: 0, alt: 0, z: (RUNWAY_Z0 + RUNWAY_Z1) / 2 };
  const dx = target.x - S.x, dz = Math.max(1, target.z - S.z);
  const ang = Math.atan2(dx, dz) - S.heading * Math.PI / 180;
  ctx.save();
  ctx.translate(W / 2, 84);
  ctx.rotate(Math.max(-1.1, Math.min(1.1, ang)));
  ctx.fillStyle = nr ? '#ffcf3f' : '#7dff8a';
  ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(11, 10); ctx.lineTo(0, 4); ctx.lineTo(-11, 10); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(nr ? 'NEXT RING ' + Math.round(dz) + ' m' : 'RUNWAY ' + Math.round(dz) + ' m — LINE UP', W / 2, 108);

  // Warning banner.
  if (S.warnT > 0 && Math.floor(S.time * 3) % 2 === 0) {
    ctx.fillStyle = '#ff5544'; ctx.font = 'bold 22px "Segoe UI", sans-serif';
    ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.lineWidth = 5;
    ctx.strokeText(S.warn, W / 2, 150); ctx.fillText(S.warn, W / 2, 150);
  }
  if (S.flash > 0) {
    ctx.fillStyle = 'rgba(255,215,80,' + (S.flash * 0.5) + ')';
    ctx.fillRect(0, 0, W, H);
    S.flash -= 0.016;
  }
}

function gauge(cx, cy, r, label, valueText, drawNeedle) {
  ctx.save();
  ctx.translate(cx, cy);
  // Lit dial.
  const g = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
  g.addColorStop(0, '#1d2f42'); g.addColorStop(1, '#0a141f');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 1.5;
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI * 0.75 + i * Math.PI * 1.5 / 10;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4));
    ctx.lineTo(Math.cos(a) * (r - 9), Math.sin(a) * (r - 9));
    ctx.stroke();
  }
  drawNeedle();
  ctx.fillStyle = '#cfe3f2'; ctx.font = 'bold 9px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText(label, 0, -r + 13);
  ctx.fillStyle = '#8fe8ff'; ctx.font = 'bold 12px monospace';
  ctx.fillText(valueText, 0, r + 14);
  ctx.restore();
}

function drawInstruments() {
  // Instrument panel strip along the bottom.
  ctx.fillStyle = 'rgba(10,22,34,0.88)';
  ctx.beginPath();
  ctx.roundRect(0, 402, W, 78, [12, 12, 0, 0]);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,211,77,0.25)';
  ctx.fillRect(0, 402, W, 2);

  // Attitude indicator (artificial horizon ball).
  gauge(90, 436, 26, 'ATTITUDE', Math.round(S.pitch) + '°', () => {
    ctx.save();
    ctx.rotate(-S.roll * Math.PI / 180);
    ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#3f7fd0'; ctx.fillRect(-22, -22 - S.pitch * 0.9, 44, 22 + S.pitch * 0.9);
    ctx.fillStyle = '#8a5a35'; ctx.fillRect(-22, -S.pitch * 0.9, 44, 24);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-22, -S.pitch * 0.9); ctx.lineTo(22, -S.pitch * 0.9); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(12, 0); ctx.lineTo(0, 3); ctx.closePath(); ctx.fill();
  });

  // Airspeed.
  gauge(200, 436, 26, 'AIRSPEED', kt(S.speed) + ' KT', () => {
    const a = -Math.PI * 0.75 + (Math.min(220, kt(S.speed)) / 220) * Math.PI * 1.5;
    ctx.strokeStyle = '#ff6b5e'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20); ctx.stroke();
  });

  // Altimeter.
  gauge(310, 436, 26, 'ALTIMETER', ft(S.alt) + ' FT', () => {
    const a = -Math.PI * 0.75 + ((ft(S.alt) % 1000) / 1000) * Math.PI * 1.5;
    ctx.strokeStyle = '#8fe8ff'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20); ctx.stroke();
  });

  // Throttle lever.
  ctx.fillStyle = '#cfe3f2'; ctx.font = 'bold 10px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('THROTTLE', 420, 424);
  ctx.fillStyle = '#16283a'; ctx.fillRect(408, 428, 24, 40);
  ctx.fillStyle = '#ffd34d';
  ctx.fillRect(408, 468 - S.throttle * 40, 24, 5);
  ctx.fillStyle = '#8fe8ff'; ctx.font = 'bold 12px monospace';
  ctx.fillText(Math.round(S.throttle * 100) + '%', 420, 480);

  // Centre readout: rings progress as lit dots.
  ctx.fillStyle = '#cfe3f2'; ctx.font = 'bold 10px "Segoe UI", sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('RINGS', 640, 424);
  RINGS.forEach((r, i) => {
    const rx = 640 - (RINGS.length - 1) * 11 + i * 22;
    ctx.fillStyle = r.passed === true ? '#7dff8a' : r.passed === false ? '#ff5544' : 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(rx, 448, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(rx, 448, 6, 0, Math.PI * 2); ctx.stroke();
  });

  // Right side: goal + score.
  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 15px "Segoe UI", sans-serif';
  ctx.fillText('GOAL: FLY ALL 10 RINGS, THEN LAND ON RUNWAY 27', W - 24, 430);
  ctx.fillStyle = '#cfe3f2'; ctx.font = '13px "Segoe UI", sans-serif';
  ctx.fillText('SCORE ' + S.score + '   •   BEST ' + S.best + '   •   ' + fmtTime(S.time), W - 24, 452);
  ctx.fillStyle = '#9db8cc'; ctx.font = '11px "Segoe UI", sans-serif';
  ctx.fillText('Arrows / mouse steer  •  W/S throttle  •  P pause  •  M mute', W - 24, 470);
}

// ---------- overlays ----------
function overlayPanel(y, h) {
  ctx.fillStyle = 'rgba(6,16,26,0.72)';
  ctx.beginPath(); ctx.roundRect(240, y, 800, h, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(255,211,77,0.7)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(240, y, 800, h, 14); ctx.stroke();
}

function drawTitle() {
  ctx.fillStyle = 'rgba(6,16,26,0.45)'; ctx.fillRect(0, 0, W, H);
  overlayPanel(56, 300);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 52px "Segoe UI", sans-serif';
  ctx.fillText('AOZORA FLIGHT', W / 2, 122);
  ctx.fillStyle = '#8fe8ff'; ctx.font = 'bold 24px "Segoe UI", sans-serif';
  ctx.fillText('— Valley Run —', W / 2, 158);
  ctx.fillStyle = '#eaf3fa'; ctx.font = '17px "Segoe UI", sans-serif';
  ctx.fillText('Fly the valley, thread all 10 golden rings, then put her down', W / 2, 198);
  ctx.fillText('gently on Runway 27. Rings are worth 100 points each — a clean', W / 2, 222);
  ctx.fillText('landing earns a time bonus. Mind the mountains and the stall.', W / 2, 246);
  ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 17px "Segoe UI", sans-serif';
  ctx.fillText('↑ ↓ pitch   ← → bank   •   W / S throttle   •   or steer with the mouse', W / 2, 284);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 21px "Segoe UI", sans-serif';
  if (Math.floor(S.time * 2) % 2 === 0) ctx.fillText('PRESS ENTER OR CLICK TO FLY', W / 2, 324);
  ctx.fillStyle = '#9db8cc'; ctx.font = '13px "Segoe UI", sans-serif';
  ctx.fillText('A complete original game — no downloads, no network, just this page.', W / 2, 348);
}

function drawPaused() {
  ctx.fillStyle = 'rgba(6,16,26,0.55)'; ctx.fillRect(0, 0, W, H);
  overlayPanel(150, 130);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 40px "Segoe UI", sans-serif';
  ctx.fillText('PAUSED', W / 2, 205);
  ctx.fillStyle = '#eaf3fa'; ctx.font = '17px "Segoe UI", sans-serif';
  ctx.fillText('Press P or Esc to keep flying', W / 2, 244);
}

function drawResults() {
  ctx.fillStyle = 'rgba(6,16,26,0.55)'; ctx.fillRect(0, 0, W, H);
  overlayPanel(56, 330);
  ctx.textAlign = 'center';
  const win = S.outcome === 'landed';
  ctx.fillStyle = win ? '#7dff8a' : '#ff6b5e';
  ctx.font = 'bold 46px "Segoe UI", sans-serif';
  ctx.fillText(win ? 'LANDED — WELL FLOWN!' : 'CRASHED', W / 2, 118);
  ctx.fillStyle = '#eaf3fa'; ctx.font = '17px "Segoe UI", sans-serif';
  if (win) ctx.fillText('Aozora-1 is parked on Runway 27. The valley applauds.', W / 2, 152);
  else ctx.fillText(S.crashReason || 'The flight is over.', W / 2, 152);
  ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 26px "Segoe UI", sans-serif';
  ctx.fillText('SCORE  ' + S.score, W / 2, 196);
  ctx.fillStyle = '#eaf3fa'; ctx.font = '18px "Segoe UI", monospace';
  ctx.fillText('Rings  ' + S.ringsHit + ' / ' + RINGS.length + '      Time  ' + fmtTime(S.time) +
    '      Best  ' + S.best, W / 2, 232);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 19px "Segoe UI", sans-serif';
  if (Math.floor(S.time * 2) % 2 === 0) ctx.fillText('PRESS R TO FLY AGAIN  •  ENTER FOR A NEW FLIGHT', W / 2, 276);
  ctx.fillStyle = '#9db8cc'; ctx.font = '13px "Segoe UI", sans-serif';
  ctx.fillText('Tip: keep the needle near 120 kt on final, and descend gently — under 4 m/s.', W / 2, 310);
}

// ---------- render ----------
function render() {
  ctx.clearRect(0, 0, W, H);
  drawSky();
  drawClouds();
  drawGround();
  if (S.state !== 'title') drawRings();
  if (S.state !== 'title') drawPlane();
  if (S.state === 'playing' || S.state === 'paused' || S.state === 'over') {
    drawHUD();
    drawInstruments();
  }
  if (S.state === 'title') drawTitle();
  else if (S.state === 'paused') drawPaused();
  else if (S.state === 'over') drawResults();
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (S.state === 'playing') update(dt);
  else if (S.state === 'title') {
    // Slow scenic fly-by behind the title screen.
    S.time += dt;
    S.z = (S.z + 14 * dt) % 4000;
    S.alt = 120 + Math.sin(S.time * 0.3) * 12;
    S.prop += dt * 30;
  } else if (S.state === 'over') S.time += dt;
  render();
  requestAnimationFrame(frame);
}

// ---------- staging hooks for screenshots (real renders of this code) ----------
// ?shot=title | fly | approach | results — puts the game into a state that
// is reachable in normal play, so screenshots show the real game.
function applyShot() {
  const q = new URLSearchParams(location.search).get('shot');
  if (!q) return;
  Sound.muted = true;
  if (q === 'title') { S.state = 'title'; S.time = 3; }
  else if (q === 'fly') {
    resetGame(); S.z = 700; S.alt = 122; S.speed = 70; S.throttle = 0.75;
    S.x = 18; S.heading = 2; S.roll = 6; S.pitch = 1; S.time = 38;
    S.ringsHit = 1; RINGS[0].passed = true; S.score = 100;
  } else if (q === 'approach') {
    resetGame(); S.z = 5000; S.alt = 48; S.speed = 55; S.throttle = 0.45;
    S.x = 4; S.heading = 0; S.roll = -2; S.pitch = -3; S.time = 96;
    S.ringsHit = 10; for (const r of RINGS) r.passed = true; S.score = 1000;
  } else if (q === 'results') {
    resetGame(); S.z = 5450; S.alt = 0; S.speed = 0; S.time = 118; S.throttle = 0;
    S.ringsHit = 10; for (const r of RINGS) r.passed = true;
    S.score = 1000 + 400 + Math.max(0, 240 - 118);
    S.state = 'over'; S.outcome = 'landed'; S.best = S.score;
  }
  window.__shotReady = true;
}
applyShot();
window.__game = S;
requestAnimationFrame(frame);
