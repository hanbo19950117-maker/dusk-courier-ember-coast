// Dusk Courier — Ember Coast. Game state, flight model, missions.
// Take off, thread the eight signal rings in order, manage fuel and
// hull, and put the plane back on the runway. Deterministic screenshot
// poses via ?shot=cover|rings|landing|cockpit for the entry dossier.

import { PLANE, RINGS, FUEL_PADS, SCORE, WORLD } from './config.js';
import { terrainHeight, scatter } from './world.js';
import { Input } from './input.js';
import { FlightAudio } from './audio.js';
import { Renderer } from './render.js';

const canvas = document.getElementById('game');
const statusEl = document.getElementById('status');
const input = new Input(canvas);
const audio = new FlightAudio();
const renderer = new Renderer(canvas, scatter());

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');

class Game {
  constructor() {
    this.best = Number(localStorage.getItem('dusk-courier-best') || 0);
    this.camera = 'chase';
    this.reset();
    this.screen = 'title';
    if (shotMode) this.poseForShot(shotMode);
  }

  reset() {
    this.plane = {
      x: 0, y: PLANE.startAltitude, z: -950,
      heading: 0, pitch: 0.02, roll: 0,
      speed: PLANE.startSpeed, throttle: 0.62,
      fuel: PLANE.fuelCapacity, hull: PLANE.hull,
      stalled: false, grounded: false, vy: 0,
    };
    this.ringIndex = 0;
    this.score = 0;
    this.elapsed = 0;
    this.paused = false;
    this.message = '';
    this.messageUntil = 0;
    this.endReason = '';
    this.scoreRows = [];
    this.warnCooldown = 0;
    this.refuelCooldown = 0;
    this.touchedDown = false;
    this.prevRingDist = Infinity;
  }

  target() {
    if (this.ringIndex < RINGS.length) return RINGS[this.ringIndex];
    return { x: WORLD.runway.x, z: WORLD.runway.z, alt: 30, name: 'Runway' };
  }

  say(text, seconds = 2.6) {
    this.message = text;
    this.messageUntil = performance.now() / 1000 + seconds;
    statusEl.textContent = text;
  }

  start() {
    this.reset();
    this.screen = 'fly';
    audio.start();
    this.say('Ring 1: Harbour Gate', 3);
  }

  poseForShot(name) {
    // Fixed, photogenic poses for the dossier screenshots. The game
    // still runs; the pose just starts mid-route at golden hour.
    this.screen = 'fly';
    const p = this.plane;
    if (name === 'cover') {
      Object.assign(p, { x: -60, y: 315, z: 760, heading: 0.10, pitch: 0.03, roll: -0.34, speed: 74, throttle: 0.72, fuel: 86 });
      this.ringIndex = 0; this.score = 0; this.elapsed = 24;
      this.say('Ring 1: Harbour Gate', 999);
    } else if (name === 'rings') {
      Object.assign(p, { x: 1560, y: 585, z: 1420, heading: 0.92, pitch: 0.05, roll: 0.46, speed: 88, throttle: 0.8, fuel: 61 });
      this.ringIndex = 3; this.score = 4250; this.elapsed = 96;
      this.say('Ring 4: Ember Ridge', 999);
    } else if (name === 'landing') {
      Object.assign(p, { x: 26, y: 118, z: -1080, heading: 0.015, pitch: -0.045, roll: 0.05, speed: 52, throttle: 0.34, fuel: 19, hull: 82 });
      this.ringIndex = RINGS.length; this.score = 9850; this.elapsed = 238;
      this.say('Final — runway ahead, ease her down', 999);
    } else if (name === 'cockpit') {
      Object.assign(p, { x: 880, y: 405, z: 2050, heading: 0.55, pitch: 0.02, roll: -0.22, speed: 79, throttle: 0.68, fuel: 72 });
      this.ringIndex = 1; this.score = 1450; this.elapsed = 58;
      this.camera = 'cockpit';
      this.say('Ring 2: Lighthouse Turn', 999);
    }
    this.frozen = true;
  }

  update(dt) {
    const p = this.plane;
    if (input.hit('m')) this.say(audio.toggle() ? 'Sound on' : 'Sound off', 1.4);
    if (this.screen === 'title') {
      // Slow scenic orbit behind the title.
      p.heading += dt * 0.045;
      p.roll = Math.sin(performance.now() / 2400) * 0.22;
      p.x = Math.sin(performance.now() / 9000) * 700;
      p.z = 500 + Math.cos(performance.now() / 9000) * 700;
      p.y = 340 + Math.sin(performance.now() / 3200) * 26;
      if (input.hit('enter') || input.hit(' ') || input.hit('touch') || this.clicked) {
        this.clicked = false;
        this.start();
      }
      return;
    }
    if (this.screen !== 'fly') {
      if (input.hit('r') || input.hit('enter')) this.start();
      return;
    }
    if (input.hit('p')) this.paused = !this.paused;
    if (input.hit('r')) { this.start(); return; }
    if (input.hit('c')) {
      this.camera = this.camera === 'chase' ? 'cockpit' : 'chase';
      this.say(this.camera === 'chase' ? 'Chase camera' : 'Cockpit camera', 1.4);
    }
    if (this.paused || this.frozen) return;

    this.elapsed += dt;
    const { roll: rollIn, pitch: pitchIn } = input.axes();

    // Throttle.
    if (input.down('shift')) p.throttle += PLANE.throttleRate * dt;
    if (input.down('control')) p.throttle -= PLANE.throttleRate * dt;
    p.throttle = clamp(p.throttle, 0, 1);
    const engineOn = p.fuel > 0;
    const thrust = engineOn ? p.throttle : 0;

    // Fuel burn: full throttle is fast and thirsty — the route decision.
    if (engineOn) {
      p.fuel = Math.max(0, p.fuel - (PLANE.fuelBurnIdle + thrust * (PLANE.fuelBurnFull - PLANE.fuelBurnIdle)) * dt);
    }

    // Attitude: bank to turn, pitch to climb. Stall drops the nose.
    const targetRoll = rollIn * 0.95;
    p.roll += (targetRoll - p.roll) * Math.min(1, dt * 3.4);
    p.heading += Math.sin(p.roll) * PLANE.turnRate * dt * clamp(p.speed / 62, 0.45, 1.25);
    p.stalled = p.speed < PLANE.minSpeed && !p.grounded;
    const pitchTarget = p.stalled ? -0.34 : pitchIn * 0.42;
    p.pitch += (pitchTarget - p.pitch) * Math.min(1, dt * (pitchIn !== 0 ? 2.6 : 1.1));

    // Airspeed: thrust, drag, gravity along the flight path.
    const accel = thrust * 11.2 - (p.speed - 30) * 0.14 - Math.sin(p.pitch) * 21;
    p.speed = clamp(p.speed + accel * dt, 12, PLANE.maxSpeed + 26);
    if (p.speed > PLANE.maxSpeed) p.hull -= dt * 1.6; // overspeed shudder

    // Move.
    const vy = Math.sin(p.pitch) * p.speed * PLANE.climbFactor - (p.stalled ? 13 : 0);
    p.vy = vy;
    p.x += Math.sin(p.heading) * p.speed * dt;
    p.z += Math.cos(p.heading) * p.speed * dt;
    p.y += vy * dt;
    p.x = clamp(p.x, -WORLD.size / 2, WORLD.size / 2);
    p.z = clamp(p.z, -WORLD.size / 2, WORLD.size / 2);
    p.y = Math.min(p.y, 1500);

    this.checkRings();
    this.checkFuelPads(dt);
    this.checkGround(dt);

    // Warning beeps.
    this.warnCooldown -= dt;
    if ((p.stalled || p.fuel < 15) && this.warnCooldown <= 0) {
      audio.warn();
      this.warnCooldown = 1.1;
    }
    audio.update(thrust, p.speed, true);
  }

  checkRings() {
    if (this.ringIndex >= RINGS.length) return;
    const p = this.plane;
    const ring = RINGS[this.ringIndex];
    const dist = Math.hypot(p.x - ring.x, p.y - ring.alt, p.z - ring.z);
    // Threading the ring: close to centre plane crossing counts by
    // proximity; centre bonus scales with accuracy.
    if (dist < ring.r) {
      const accuracy = 1 - dist / ring.r;
      const gained = SCORE.ring + Math.round(SCORE.centreBonus * accuracy);
      this.score += gained;
      audio.ring(accuracy > 0.62);
      this.ringIndex++;
      if (this.ringIndex < RINGS.length) {
        this.say(`${ring.name} clear  +${gained} — next: ${RINGS[this.ringIndex].name}`);
      } else {
        this.say(`All rings clear  +${gained} — bring her home`);
      }
    }
  }

  checkFuelPads(dt) {
    const p = this.plane;
    this.refuelCooldown -= dt;
    if (this.refuelCooldown > 0) return;
    for (const pad of FUEL_PADS) {
      const ground = terrainHeight(pad.x, pad.z);
      const near = Math.hypot(p.x - pad.x, p.z - pad.z) < 95;
      const lowSlow = p.y - ground < 85 && p.speed < 58;
      if (near && lowSlow && p.fuel < 96) {
        p.fuel = Math.min(100, p.fuel + 46);
        this.score = Math.max(0, this.score - 250);
        audio.refuel();
        this.say(`${pad.name}: +fuel  (−250 route time)`);
        this.refuelCooldown = 14;
      }
    }
  }

  onRunway() {
    const p = this.plane;
    return Math.abs(p.x - WORLD.runway.x) < WORLD.runway.width / 2 + 8 &&
           Math.abs(p.z - WORLD.runway.z) < WORLD.runway.length / 2;
  }

  checkGround(dt) {
    const p = this.plane;
    const ground = terrainHeight(p.x, p.z);
    const agl = p.y - ground;
    if (agl > 2.2) { p.grounded = false; return; }
    // Touching down.
    const sink = -p.vy;
    const onStrip = this.onRunway() && Math.abs(Math.sin(p.heading)) < 0.34;
    p.y = ground + 2.2;
    if (!p.grounded) {
      audio.thud(sink > 7);
      if (sink > 11 || p.speed > 96) {
        p.hull -= (sink - 8) * 9 + Math.max(0, p.speed - 90);
        this.say('Hard impact!', 1.8);
      } else if (sink > 6.5) {
        p.hull -= (sink - 6) * 5;
        this.say('Heavy landing — hull strained', 1.8);
      }
      this.touchdownSink = sink;
      this.touchdownSpeed = p.speed;
    }
    p.grounded = true;
    p.pitch += (0 - p.pitch) * Math.min(1, dt * 5);
    p.roll += (0 - p.roll) * Math.min(1, dt * 5);
    // Ground roll: throttle taxis, Space brakes, rough ground chews hull.
    const brake = input.down(' ') ? 26 : 0;
    p.speed = Math.max(0, p.speed - (7 + brake - p.throttle * 9) * dt);
    if (!onStrip && p.speed > 24) p.hull -= dt * 7;
    if (p.hull <= 0) return this.finish(false, 'The airframe gave out on the coast.');
    if (p.speed < 3.5) {
      if (onStrip && this.ringIndex >= RINGS.length) {
        const smooth = this.touchdownSink < 4.2 && this.touchdownSpeed < 62;
        return this.finish(true, smooth ? 'A greaser of a landing. The post is in.' : 'Down and rolling. The post is in.', smooth);
      }
      if (onStrip) {
        // Landed early with rings outstanding: take off again.
        this.say('Rings still out there — throttle up and go', 2.4);
        p.speed = 4;
      } else if (p.fuel <= 0) {
        return this.finish(false, 'Out of fuel, down in the rough. The post walks home.');
      } else {
        this.say('Rough ground — throttle up to climb out', 2);
        p.speed = 5;
      }
    }
    // Lift off again if fast enough with nose up.
    if (p.speed > PLANE.minSpeed + 6 && input.axes().pitch > 0.25) {
      p.grounded = false;
      p.y += 3;
      p.pitch = 0.16;
    }
  }

  finish(won, reason, smooth = false) {
    const p = this.plane;
    this.screen = won ? 'done' : 'crashed';
    this.endReason = reason;
    const rows = [];
    rows.push([`Rings ${this.ringIndex}/${RINGS.length}`, this.score]);
    if (won) {
      rows.push(['Delivery landing', SCORE.landing]);
      this.score += SCORE.landing;
      if (smooth) { rows.push(['Smooth touchdown', SCORE.smoothLanding]); this.score += SCORE.smoothLanding; }
      const fuelBonus = Math.round(p.fuel) * SCORE.fuelLeftPerUnit;
      const hullBonus = Math.round(Math.max(0, p.hull)) * SCORE.hullLeftPerUnit;
      rows.push([`Fuel remaining ${Math.round(p.fuel)}`, fuelBonus]);
      rows.push([`Hull remaining ${Math.round(Math.max(0, p.hull))}`, hullBonus]);
      this.score += fuelBonus + hullBonus;
    }
    const timePenalty = Math.round(this.elapsed) * SCORE.timePenaltyPerSec;
    rows.push([`Route time ${Math.floor(this.elapsed / 60)}:${String(Math.floor(this.elapsed % 60)).padStart(2, '0')}`, -timePenalty]);
    this.score = Math.max(0, this.score - timePenalty);
    this.scoreRows = rows;
    if (won) {
      audio.fanfare();
      if (this.score > this.best) {
        this.best = this.score;
        localStorage.setItem('dusk-courier-best', String(this.best));
      }
    } else {
      audio.thud(true);
    }
    audio.update(0, 0, false);
    statusEl.textContent = reason;
  }
}

const game = new Game();
canvas.addEventListener('click', () => { game.clicked = true; audio.start(); });

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  game.update(dt);
  renderer.draw(game, now / 1000);
  input.endFrame();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
