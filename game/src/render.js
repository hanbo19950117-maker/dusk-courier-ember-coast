// Renderer: software 3D on a 2D canvas. Chase or cockpit camera over a
// polygon terrain mesh, dusk sky, lit instruments, full flight HUD.
// Everything is drawn from code — no image assets, no network.

import { terrainHeight, terrainColour } from './world.js';
import { RINGS, FUEL_PADS, WORLD } from './config.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

function mix(c, target, t) {
  return `rgb(${lerp(c[0], target[0], t) | 0},${lerp(c[1], target[1], t) | 0},${lerp(c[2], target[2], t) | 0})`;
}
const HAZE = [238, 154, 110];       // ember dusk haze
const HAZE_FAR = [122, 96, 140];    // violet distance

export class Renderer {
  constructor(canvas, scatterData) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.scatter = scatterData;
    this.clouds = [];
    let seed = 987654;
    const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) | 0; return (seed >>> 0) / 4294967296; };
    for (let i = 0; i < 46; i++) {
      this.clouds.push({ x: -4200 + rnd() * 8400, z: -4200 + rnd() * 8400, alt: 760 + rnd() * 420, s: 260 + rnd() * 520 });
    }
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.w = innerWidth; this.h = innerHeight;
    this.cv.width = this.w * dpr; this.cv.height = this.h * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.focal = this.h * 1.05;
  }

  // Project a world point. Returns {x, y, depth} or null behind camera.
  project(wx, wy, wz) {
    const dx = wx - this.cam.x, dz = wz - this.cam.z;
    const rx = dx * this.right.x + dz * this.right.z;
    const rz = dx * this.fwd.x + dz * this.fwd.z;
    if (rz < 6) return null;
    const ry = wy - this.cam.y;
    let sx = this.w / 2 + (rx / rz) * this.focal;
    let sy = this.h * 0.46 - (ry / rz) * this.focal + this.pitchOffset;
    // Roll the world opposite the bank, gentler than the plane itself.
    const cx = this.w / 2, cy = this.h * 0.46;
    const a = -this.rollVisual, cos = Math.cos(a), sin = Math.sin(a);
    const px = sx - cx, py = sy - cy;
    sx = cx + px * cos - py * sin;
    sy = cy + px * sin + py * cos;
    return { x: sx, y: sy, depth: rz, scale: this.focal / rz };
  }

  draw(s, time) {
    const { ctx, w, h } = this;
    const p = s.plane;
    this.fwd = { x: Math.sin(p.heading), z: Math.cos(p.heading) };
    this.right = { x: Math.cos(p.heading), z: -Math.sin(p.heading) };
    const chase = s.camera === 'chase';
    const back = chase ? 34 : 0, up = chase ? 10.5 : 2.2;
    this.cam = {
      x: p.x - this.fwd.x * back,
      y: p.y + up,
      z: p.z - this.fwd.z * back,
    };
    this.rollVisual = p.roll * 0.38;
    this.pitchOffset = p.pitch * this.focal * 0.55 + (chase ? 26 : 8);

    this.drawSky(s, time);
    this.drawTerrain(s);
    this.drawRunway(s, time);
    this.drawFuelPads(s, time);
    this.drawScatter(s, time);
    this.drawClouds(s, time);
    this.drawRings(s, time);
    if (chase) this.drawPlane(s, time); else this.drawCockpit(s, time);
    this.drawHud(s, time);
    if (s.screen === 'title') this.drawTitle(s, time);
    if (s.screen === 'done') this.drawEnd(s, true);
    if (s.screen === 'crashed') this.drawEnd(s, false);
    if (s.paused && s.screen === 'fly') this.banner('PAUSED', 'P to resume');
  }

  drawSky(s, time) {
    const { ctx, w, h } = this;
    const horizon = h * 0.46 + this.pitchOffset;
    const grad = ctx.createLinearGradient(0, 0, 0, Math.max(horizon, 1));
    grad.addColorStop(0, '#241b45');
    grad.addColorStop(0.45, '#5b3468');
    grad.addColorStop(0.78, '#c65d4e');
    grad.addColorStop(1, '#f2a65e');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    // Stars in the violet band.
    ctx.fillStyle = 'rgba(255,244,220,0.8)';
    for (let i = 0; i < 70; i++) {
      const sx = ((i * 173.3) % w), sy = ((i * 97.7) % (h * 0.3));
      if (sy < horizon - 60) ctx.fillRect(sx, sy, 1.6, 1.6);
    }
    // The setting sun, west: its screen place follows the heading.
    const sunBearing = Math.atan2(-1, 0.25); // west-northwest
    let rel = sunBearing - s.plane.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    if (Math.abs(rel) < 1.25) {
      const sx = w / 2 + Math.tan(rel) * this.focal;
      const sy = horizon - h * 0.055;
      const glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, h * 0.42);
      glow.addColorStop(0, 'rgba(255,214,150,0.95)');
      glow.addColorStop(0.12, 'rgba(255,166,88,0.55)');
      glow.addColorStop(1, 'rgba(255,140,80,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffe3ae';
      ctx.beginPath(); ctx.arc(sx, sy, h * 0.038, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawTerrain(s) {
    const { ctx } = this;
    const rows = [];
    let depth = 26;
    while (depth < 5600) { rows.push(depth); depth *= 1.16; }
    const cols = 34;
    // Build projected grid rows, far to near for painter's order.
    const grid = rows.map((rz) => {
      const pts = [];
      const half = rz * 1.35 + 60;
      for (let i = 0; i <= cols; i++) {
        const rx = -half + (2 * half * i) / cols;
        const wx = this.cam.x + this.right.x * rx + this.fwd.x * rz;
        const wz = this.cam.z + this.right.z * rx + this.fwd.z * rz;
        const wy = terrainHeight(wx, wz);
        pts.push({ wx, wy, wz, p: this.project(wx, wy, wz) });
      }
      return pts;
    });
    for (let r = grid.length - 2; r >= 0; r--) {
      const near = grid[r], far = grid[r + 1];
      const rz = rows[r];
      const fog = clamp((rz - 500) / 4200, 0, 1);
      for (let i = 0; i < cols; i++) {
        const a = near[i], b = near[i + 1], c = far[i + 1], d = far[i];
        if (!a.p || !b.p || !c.p || !d.p) continue;
        const mx = (a.wx + c.wx) / 2, mz = (a.wz + c.wz) / 2, mh = (a.wy + c.wy) / 2;
        const slope = Math.abs(c.wy - a.wy) / Math.max(1, rows[r + 1] - rows[r]);
        let col = terrainColour(mx, mz, mh, slope);
        // Warm sun-facing tint from the west.
        const sunFace = clamp(0.5 + (a.wy - b.wy) / 90, 0, 1);
        col = [col[0] * (0.78 + sunFace * 0.4), col[1] * (0.8 + sunFace * 0.34), col[2] * (0.86 + sunFace * 0.22)];
        ctx.fillStyle = mix(col, fog > 0.55 ? HAZE_FAR : HAZE, fog * 0.82);
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(a.p.x, a.p.y); ctx.lineTo(b.p.x, b.p.y);
        ctx.lineTo(c.p.x, c.p.y); ctx.lineTo(d.p.x, d.p.y);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      }
    }
  }

  quad(points, fill) {
    const { ctx } = this;
    const ps = points.map(([x, y, z]) => this.project(x, y, z));
    if (ps.some((p) => !p)) return null;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(ps[0].x, ps[0].y);
    for (let i = 1; i < ps.length; i++) ctx.lineTo(ps[i].x, ps[i].y);
    ctx.closePath(); ctx.fill();
    return ps;
  }

  drawRunway(s, time) {
    const { ctx } = this;
    const rw = WORLD.runway, hl = rw.length / 2, hw = rw.width / 2;
    const gy = 27;
    // Apron and strip.
    this.quad([[-hw - 26, gy, -hl - 40], [hw + 26, gy, -hl - 40], [hw + 26, gy, hl + 40], [-hw - 26, gy, hl + 40]], '#4a4a52');
    this.quad([[-hw, gy + 0.4, -hl], [hw, gy + 0.4, -hl], [hw, gy + 0.4, hl], [-hw, gy + 0.4, hl]], '#33333c');
    // Centreline dashes and threshold bars.
    ctx.fillStyle = '#f4ead2';
    for (let z = -hl + 40; z < hl - 30; z += 64) {
      this.quad([[-1.6, gy + 0.7, z], [1.6, gy + 0.7, z], [1.6, gy + 0.7, z + 34], [-1.6, gy + 0.7, z + 34]], '#f4ead2');
    }
    for (const end of [-hl + 14, hl - 44]) {
      for (let i = -3; i <= 3; i++) {
        this.quad([[i * 6 - 1.8, gy + 0.7, end], [i * 6 + 1.8, gy + 0.7, end], [i * 6 + 1.8, gy + 0.7, end + 30], [i * 6 - 1.8, gy + 0.7, end + 30]], '#f4ead2');
      }
    }
    // Edge lights, lit for dusk.
    for (let z = -hl; z <= hl; z += 75) {
      for (const side of [-hw - 3, hw + 3]) {
        const p = this.project(side, gy + 1.6, z);
        if (!p) continue;
        const r = clamp(2.6 * p.scale, 1.2, 7);
        ctx.fillStyle = 'rgba(255,196,92,0.35)';
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffd98a';
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      }
    }
    // Hangar and windsock beside the strip.
    const hy = terrainHeight(120, -160);
    this.quad([[88, hy, -210], [152, hy, -210], [152, hy + 26, -210], [88, hy + 26, -210]], '#6e4a3a');
    this.quad([[84, hy + 26, -214], [156, hy + 26, -214], [120, hy + 40, -214]], '#8a5a40');
    const wp = this.project(-70, gy + 22, 120), wb = this.project(-70, gy, 120);
    if (wp && wb) {
      ctx.strokeStyle = '#d8d2c4'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(wb.x, wb.y); ctx.lineTo(wp.x, wp.y); ctx.stroke();
      ctx.fillStyle = '#e86a3a';
      ctx.beginPath();
      ctx.moveTo(wp.x, wp.y);
      ctx.lineTo(wp.x + 26 * wp.scale * 0.14 + 14, wp.y + Math.sin(time * 3) * 3);
      ctx.lineTo(wp.x, wp.y + 7);
      ctx.closePath(); ctx.fill();
    }
  }

  drawFuelPads(s, time) {
    const { ctx } = this;
    for (const pad of FUEL_PADS) {
      const gy = terrainHeight(pad.x, pad.z) + 0.6;
      this.quad([[pad.x - 42, gy, pad.z - 42], [pad.x + 42, gy, pad.z - 42], [pad.x + 42, gy, pad.z + 42], [pad.x - 42, gy, pad.z + 42]], 'rgba(52,58,54,0.9)');
      // Drum stack and a blinking beacon so the cache reads from the air.
      for (let i = 0; i < 5; i++) {
        const p = this.project(pad.x - 16 + i * 8, gy + 4, pad.z + 14);
        if (!p) continue;
        const r = clamp(3.4 * p.scale, 1, 10);
        ctx.fillStyle = i % 2 ? '#c6532e' : '#e0e4e8';
        ctx.fillRect(p.x - r / 2, p.y - r, r, r);
      }
      const bp = this.project(pad.x, gy + 16, pad.z);
      if (bp && Math.sin(time * 2.6) > 0) {
        ctx.fillStyle = 'rgba(120,255,170,0.3)';
        ctx.beginPath(); ctx.arc(bp.x, bp.y, clamp(9 * bp.scale, 3, 26), 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#8affc0';
        ctx.beginPath(); ctx.arc(bp.x, bp.y, clamp(3 * bp.scale, 1.4, 8), 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  drawScatter(s, time) {
    const { ctx } = this;
    const items = [];
    for (const t of this.scatter.trees) items.push({ kind: 'tree', ...t });
    for (const t of this.scatter.houses) items.push({ kind: 'house', ...t });
    for (const it of items) {
      const dx = it.x - this.cam.x, dz = it.z - this.cam.z;
      const depth = dx * this.fwd.x + dz * this.fwd.z;
      if (depth < 20 || depth > 2600) continue;
      it.depth = depth;
    }
    const visible = items.filter((i) => i.depth !== undefined).sort((a, b) => b.depth - a.depth);
    for (const it of visible) {
      if (it.kind === 'tree') {
        const base = this.project(it.x, it.h, it.z);
        const top = this.project(it.x, it.h + 17 * it.s, it.z);
        if (!base || !top) continue;
        const wdt = clamp(7 * it.s * base.scale, 0.6, 42);
        const fog = clamp((it.depth - 600) / 2200, 0, 1);
        ctx.fillStyle = mix([26, 58, 40], HAZE, fog * 0.75);
        ctx.beginPath();
        ctx.moveTo(base.x - wdt, base.y);
        ctx.lineTo(top.x, top.y);
        ctx.lineTo(base.x + wdt, base.y);
        ctx.closePath(); ctx.fill();
      } else {
        const base = this.project(it.x, it.h, it.z);
        const top = this.project(it.x, it.h + it.ht, it.z);
        if (!base || !top) continue;
        const wdt = clamp(it.w * base.scale, 1, 90);
        const fog = clamp((it.depth - 600) / 2200, 0, 1);
        ctx.fillStyle = mix([196, 172, 150], HAZE, fog * 0.7);
        ctx.fillRect(base.x - wdt / 2, top.y, wdt, base.y - top.y);
        ctx.fillStyle = mix([128, 64, 44], HAZE, fog * 0.7);
        ctx.beginPath();
        ctx.moveTo(base.x - wdt * 0.62, top.y);
        ctx.lineTo(base.x, top.y - wdt * 0.34);
        ctx.lineTo(base.x + wdt * 0.62, top.y);
        ctx.closePath(); ctx.fill();
        // Lit windows.
        if (it.depth < 1500) {
          ctx.fillStyle = 'rgba(255,205,110,0.95)';
          const ww = Math.max(1.4, wdt * 0.13);
          ctx.fillRect(base.x - wdt * 0.3, top.y + (base.y - top.y) * 0.35, ww, ww);
          ctx.fillRect(base.x + wdt * 0.14, top.y + (base.y - top.y) * 0.55, ww, ww);
        }
      }
    }
    // Town light points.
    ctx.fillStyle = 'rgba(255,210,120,0.85)';
    for (const l of this.scatter.lights) {
      const p = this.project(l.x, l.h, l.z);
      if (!p || p.depth > 3000) continue;
      ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
    }
    // Lighthouse with rotating beam.
    const lh = this.scatter.lighthouse;
    const lb = this.project(lh.x, lh.h, lh.z);
    const lt = this.project(lh.x, lh.h + 52, lh.z);
    if (lb && lt) {
      const wdt = clamp(9 * lb.scale, 2, 30);
      ctx.fillStyle = '#e8e2d4';
      ctx.fillRect(lb.x - wdt / 2, lt.y, wdt, lb.y - lt.y);
      ctx.fillStyle = '#c0392b';
      ctx.fillRect(lb.x - wdt / 2, lt.y + (lb.y - lt.y) * 0.35, wdt, (lb.y - lt.y) * 0.18);
      const beamA = time * 0.55;
      const bx = lt.x + Math.cos(beamA) * this.w * 0.34;
      const by = lt.y + Math.sin(beamA) * this.h * 0.05;
      const grad = ctx.createLinearGradient(lt.x, lt.y, bx, by);
      grad.addColorStop(0, 'rgba(255,240,190,0.5)');
      grad.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(lt.x, lt.y);
      ctx.lineTo(bx, by - 16);
      ctx.lineTo(bx, by + 16);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff3c4';
      ctx.beginPath(); ctx.arc(lt.x, lt.y, clamp(4 * lb.scale, 2, 9), 0, Math.PI * 2); ctx.fill();
    }
  }

  drawClouds(s, time) {
    const { ctx } = this;
    for (const c of this.clouds) {
      const cx = c.x + Math.sin(time * 0.008 + c.z) * 60;
      const p = this.project(cx, c.alt, c.z);
      if (!p || p.depth > 6500) continue;
      const wdt = clamp(c.s * p.scale, 20, 900);
      ctx.fillStyle = 'rgba(252,190,160,0.20)';
      for (const [ox, oy, r] of [[0, 0, 0.5], [-0.34, 0.08, 0.36], [0.36, 0.06, 0.4], [0.05, -0.14, 0.34]]) {
        ctx.beginPath();
        ctx.ellipse(p.x + ox * wdt, p.y + oy * wdt * 0.4, wdt * r, wdt * r * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(90,60,110,0.16)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + wdt * 0.07, wdt * 0.52, wdt * 0.13, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ringOrientation(i) {
    const ring = RINGS[i];
    const prev = i === 0 ? { x: 0, z: -300 } : RINGS[i - 1];
    const dx = ring.x - prev.x, dz = ring.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    return { fx: dx / len, fz: dz / len };
  }

  drawRings(s, time) {
    const { ctx } = this;
    for (let i = RINGS.length - 1; i >= 0; i--) {
      const ring = RINGS[i];
      const done = i < s.ringIndex;
      const next = i === s.ringIndex;
      if (done) continue;
      const { fx, fz } = this.ringOrientation(i);
      const rx = fz, rz = -fx; // ring plane horizontal axis
      const pts = [];
      for (let k = 0; k <= 40; k++) {
        const a = (k / 40) * Math.PI * 2;
        const px = ring.x + rx * Math.cos(a) * ring.r;
        const pz = ring.z + rz * Math.cos(a) * ring.r;
        const py = ring.alt + Math.sin(a) * ring.r;
        pts.push(this.project(px, py, pz));
      }
      if (pts.some((p) => !p)) continue;
      const pulse = next ? 0.75 + Math.sin(time * 4) * 0.25 : 0.4;
      ctx.lineJoin = 'round';
      for (const [width, style] of [[11, `rgba(255,150,60,${0.20 * pulse})`], [5, `rgba(255,190,80,${0.75 * pulse})`], [2.2, `rgba(255,244,200,${pulse})`]]) {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        pts.forEach((p, k) => (k === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.stroke();
      }
      // Beacon column of light on the next ring so it reads at distance.
      if (next) {
        const top = this.project(ring.x, ring.alt + 420, ring.z);
        const bot = this.project(ring.x, ring.alt - ring.r, ring.z);
        if (top && bot) {
          const grad = ctx.createLinearGradient(0, top.y, 0, bot.y);
          grad.addColorStop(0, 'rgba(255,190,90,0)');
          grad.addColorStop(1, 'rgba(255,190,90,0.20)');
          ctx.fillStyle = grad;
          const wdt = clamp(26 * bot.scale, 3, 60);
          ctx.fillRect(bot.x - wdt / 2, top.y, wdt, bot.y - top.y);
        }
        const c = this.project(ring.x, ring.alt, ring.z);
        if (c) {
          ctx.fillStyle = '#fff0c8';
          ctx.font = '600 13px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${ring.name} · ${Math.round(c.depth)} m`, c.x, c.y - ring.r * c.scale - 14);
        }
      }
    }
  }

  // The courier plane from behind: banked wings, lit nav lights, prop blur.
  drawPlane(s, time) {
    const { ctx, w, h } = this;
    const p = s.plane;
    const cx = w / 2, cy = h * 0.60;
    const scale = Math.min(w, h) / 640;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(p.roll * 0.85);
    ctx.scale(scale, scale);
    const bob = Math.sin(time * 7) * 1.6;
    ctx.translate(0, bob);
    // Wings.
    const wingGrad = ctx.createLinearGradient(-260, 0, 260, 0);
    wingGrad.addColorStop(0, '#b8432e');
    wingGrad.addColorStop(0.5, '#e8e0cc');
    wingGrad.addColorStop(1, '#b8432e');
    ctx.fillStyle = wingGrad;
    ctx.beginPath();
    ctx.moveTo(-258, 26); ctx.lineTo(-46, -6); ctx.lineTo(46, -6); ctx.lineTo(258, 26);
    ctx.lineTo(244, 44); ctx.lineTo(40, 16); ctx.lineTo(-40, 16); ctx.lineTo(-244, 44);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(40,30,40,0.25)';
    ctx.fillRect(-258, 26, 512, 4);
    // Tailplane and fin.
    ctx.fillStyle = '#d8cdb2';
    ctx.beginPath();
    ctx.moveTo(-92, 66); ctx.lineTo(92, 66); ctx.lineTo(78, 80); ctx.lineTo(-78, 80);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b8432e';
    ctx.beginPath();
    ctx.moveTo(-7, 78); ctx.lineTo(0, 18); ctx.lineTo(9, 78);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f2a65e';
    ctx.beginPath();
    ctx.moveTo(-4, 44); ctx.lineTo(0, 24); ctx.lineTo(5, 44);
    ctx.closePath(); ctx.fill();
    // Fuselage.
    const body = ctx.createLinearGradient(-34, 0, 34, 0);
    body.addColorStop(0, '#8d8272');
    body.addColorStop(0.42, '#f0e7d2');
    body.addColorStop(0.62, '#e2d6ba');
    body.addColorStop(1, '#7d7262');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(0, 26, 33, 62, 0, 0, Math.PI * 2);
    ctx.fill();
    // Canopy glass with dusk reflection.
    const glass = ctx.createLinearGradient(0, -38, 0, 22);
    glass.addColorStop(0, '#ffd9a0');
    glass.addColorStop(0.45, '#7a5a86');
    glass.addColorStop(1, '#2c3550');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.ellipse(0, -8, 21, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,210,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(0, -8, 21, 34, 0, Math.PI * 1.05, Math.PI * 1.55); ctx.stroke();
    // Courier stripe and registration.
    ctx.fillStyle = '#b8432e';
    ctx.fillRect(-33, 38, 66, 9);
    ctx.fillStyle = '#3a3244';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('EC-7', 0, 66);
    // Prop blur ahead of the nose.
    if (p.throttle > 0.02 && s.screen === 'fly') {
      ctx.fillStyle = 'rgba(240,230,210,0.13)';
      ctx.beginPath(); ctx.ellipse(0, -52, 74, 13, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(240,230,210,0.28)';
      ctx.lineWidth = 3;
      const a = time * 46;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 72, -52 + Math.sin(a) * 11);
      ctx.lineTo(-Math.cos(a) * 72, -52 - Math.sin(a) * 11);
      ctx.stroke();
    }
    // Nav lights: red port, green starboard, white tail strobe.
    const strobe = (time % 1.1) < 0.07;
    for (const [x, y, col] of [[-254, 34, '#ff5040'], [254, 34, '#40ff80'], [0, 80, strobe ? '#ffffff' : '#cfc8b8']]) {
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(x, y, 4.6, 0, Math.PI * 2); ctx.fill();
    }
    // Exhaust shimmer / damage smoke.
    if (p.hull < 55 && s.screen === 'fly') {
      ctx.fillStyle = 'rgba(60,55,60,0.35)';
      for (let i = 0; i < 5; i++) {
        const t = (time * 1.4 + i * 0.2) % 1;
        ctx.beginPath();
        ctx.arc(14 + t * 26, 44 + t * 60, 5 + t * 17, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  drawCockpit(s, time) {
    const { ctx, w, h } = this;
    const p = s.plane;
    // Nose and prop arc.
    ctx.fillStyle = '#cbbd9c';
    ctx.beginPath();
    ctx.moveTo(w * 0.36, h);
    ctx.quadraticCurveTo(w * 0.5, h * 0.66, w * 0.64, h);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#b8432e';
    ctx.fillRect(w * 0.475, h * 0.78, w * 0.05, h * 0.22);
    if (p.throttle > 0.02) {
      ctx.strokeStyle = 'rgba(245,235,215,0.20)';
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(w / 2, h * 0.72, w * 0.21, h * 0.05, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // Dashboard with lit gauges.
    const dashY = h * 0.80;
    ctx.fillStyle = '#241f30';
    ctx.beginPath();
    ctx.moveTo(0, h); ctx.lineTo(0, dashY + 30);
    ctx.quadraticCurveTo(w / 2, dashY - 44, w, dashY + 30);
    ctx.lineTo(w, h); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,190,110,0.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, dashY + 30);
    ctx.quadraticCurveTo(w / 2, dashY - 44, w, dashY + 30);
    ctx.stroke();
    const gauge = (x, y, r, frac, label, colour) => {
      ctx.fillStyle = '#14101e';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,214,150,0.75)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
        ctx.strokeStyle = 'rgba(255,230,190,0.8)';
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
        ctx.lineTo(x + Math.cos(a) * r * 0.94, y + Math.sin(a) * r * 0.94);
        ctx.stroke();
      }
      const a = Math.PI * 0.75 + clamp(frac, 0, 1) * Math.PI * 1.5;
      ctx.strokeStyle = colour; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * r * 0.78, y + Math.sin(a) * r * 0.78); ctx.stroke();
      ctx.fillStyle = '#ffe9c4';
      ctx.font = `600 ${Math.max(10, r * 0.34)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(label, x, y + r * 0.62);
    };
    const gy = h * 0.905, gr = Math.min(w, h) * 0.052;
    gauge(w * 0.30, gy, gr, p.speed / 130, 'SPEED', '#ffd98a');
    gauge(w * 0.42, gy, gr, p.y / 1100, 'ALT', '#9ad6ff');
    gauge(w * 0.58, gy, gr, p.throttle, 'THROTTLE', '#ffb27a');
    gauge(w * 0.70, gy, gr, p.fuel / 100, 'FUEL', p.fuel < 22 ? '#ff6a55' : '#8affc0');
    // Artificial horizon in the middle.
    const hx = w / 2, hy = gy, hr = gr * 1.12;
    ctx.save();
    ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.clip();
    ctx.translate(hx, hy); ctx.rotate(-p.roll);
    ctx.fillStyle = '#4a6a9a'; ctx.fillRect(-hr, -hr + p.pitch * hr * 0.9, hr * 2, hr * 2);
    ctx.fillStyle = '#7a5232'; ctx.fillRect(-hr, p.pitch * hr * 0.9, hr * 2, hr);
    ctx.strokeStyle = '#ffe9c4'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-hr, p.pitch * hr * 0.9); ctx.lineTo(hr, p.pitch * hr * 0.9); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,214,150,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hx - hr * 0.55, hy); ctx.lineTo(hx - hr * 0.18, hy);
    ctx.lineTo(hx, hy + 6); ctx.lineTo(hx + hr * 0.18, hy); ctx.lineTo(hx + hr * 0.55, hy);
    ctx.stroke();
  }

  drawHud(s, time) {
    if (s.screen === 'title') return;
    const { ctx, w, h } = this;
    const p = s.plane;
    ctx.textAlign = 'center';
    // Compass tape.
    const headingDeg = ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
    ctx.fillStyle = 'rgba(20,16,34,0.55)';
    ctx.fillRect(w / 2 - 190, 14, 380, 34);
    ctx.strokeStyle = 'rgba(255,205,130,0.6)'; ctx.lineWidth = 1;
    ctx.strokeRect(w / 2 - 190, 14, 380, 34);
    ctx.font = '600 14px system-ui, sans-serif';
    for (let d = -60; d <= 60; d += 15) {
      const deg = Math.round((headingDeg + d) / 15) * 15;
      const off = ((deg - headingDeg + 540) % 360) - 180;
      const x = w / 2 + off * 3.1;
      const label = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[((deg % 360) + 360) % 360] || String(((deg % 360) + 360) % 360);
      ctx.fillStyle = '#ffe9c4';
      ctx.fillText(label, x, 36);
    }
    ctx.fillStyle = '#ffb27a';
    ctx.beginPath();
    ctx.moveTo(w / 2 - 7, 48); ctx.lineTo(w / 2 + 7, 48); ctx.lineTo(w / 2, 56);
    ctx.closePath(); ctx.fill();
    // Target direction caret on the compass.
    const target = s.target();
    if (target) {
      const bearing = Math.atan2(target.x - p.x, target.z - p.z) * 180 / Math.PI;
      let off = ((bearing - headingDeg + 540) % 360) - 180;
      off = clamp(off, -58, 58);
      ctx.fillStyle = '#8affc0';
      ctx.beginPath();
      const x = w / 2 + off * 3.1;
      ctx.moveTo(x - 6, 14); ctx.lineTo(x + 6, 14); ctx.lineTo(x, 22);
      ctx.closePath(); ctx.fill();
    }
    // Speed and altitude tapes.
    const tape = (x, value, unit, label, step, colour) => {
      ctx.fillStyle = 'rgba(20,16,34,0.55)';
      ctx.fillRect(x - 44, h * 0.30, 88, h * 0.34);
      ctx.strokeStyle = 'rgba(255,205,130,0.55)';
      ctx.strokeRect(x - 44, h * 0.30, 88, h * 0.34);
      ctx.font = '600 13px system-ui, sans-serif';
      const midY = h * 0.47;
      const base = Math.round(value / step) * step;
      for (let v = base - step * 4; v <= base + step * 4; v += step) {
        const y = midY - (v - value) * (h * 0.34) / (step * 8);
        if (y < h * 0.31 || y > h * 0.63) continue;
        ctx.fillStyle = 'rgba(255,233,196,0.85)';
        ctx.fillText(String(v), x, y + 4);
      }
      ctx.fillStyle = 'rgba(10,8,20,0.9)';
      ctx.fillRect(x - 44, midY - 17, 88, 34);
      ctx.strokeStyle = colour; ctx.lineWidth = 2;
      ctx.strokeRect(x - 44, midY - 17, 88, 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 21px system-ui, sans-serif';
      ctx.fillText(String(Math.round(value)), x, midY + 7);
      ctx.fillStyle = colour;
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillText(`${label} ${unit}`, x, h * 0.30 - 8);
    };
    tape(72, p.speed * 1.944, 'KT', 'SPEED', 20, '#ffd98a');
    tape(w - 72, p.y * 3.281, 'FT', 'ALT', 200, '#9ad6ff');
    // Bottom-left: throttle / fuel / hull bars.
    const bar = (x, y, frac, label, colour) => {
      ctx.fillStyle = 'rgba(20,16,34,0.6)';
      ctx.fillRect(x, y, 196, 22);
      ctx.fillStyle = colour;
      ctx.fillRect(x + 2, y + 2, 192 * clamp(frac, 0, 1), 18);
      ctx.fillStyle = '#fff4de';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, x + 8, y + 15);
      ctx.textAlign = 'center';
    };
    bar(22, h - 104, p.throttle, `THROTTLE ${Math.round(p.throttle * 100)}%`, '#e8863a');
    bar(22, h - 76, p.fuel / 100, `FUEL ${Math.round(p.fuel)}`, p.fuel < 22 ? '#e84a3a' : '#3ab87a');
    bar(22, h - 48, p.hull / 100, `HULL ${Math.round(p.hull)}`, p.hull < 35 ? '#e84a3a' : '#7a9ac8');
    // Mission panel, top-left.
    ctx.fillStyle = 'rgba(20,16,34,0.6)';
    ctx.fillRect(22, 62, 268, 92);
    ctx.strokeStyle = 'rgba(255,205,130,0.55)';
    ctx.strokeRect(22, 62, 268, 92);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd98a';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText('DUSK COURIER — EMBER COAST', 34, 84);
    ctx.fillStyle = '#fff4de';
    ctx.font = '600 15px system-ui, sans-serif';
    const objective = s.ringIndex < RINGS.length
      ? `Ring ${s.ringIndex + 1}/${RINGS.length}: ${RINGS[s.ringIndex].name}`
      : 'All rings clear — land on the runway';
    ctx.fillText(objective, 34, 108);
    ctx.fillStyle = 'rgba(255,244,222,0.85)';
    ctx.font = '600 13px system-ui, sans-serif';
    const mins = Math.floor(s.elapsed / 60), secs = Math.floor(s.elapsed % 60);
    ctx.fillText(`Score ${s.score}    Time ${mins}:${String(secs).padStart(2, '0')}`, 34, 132);
    ctx.textAlign = 'center';
    // Minimap, bottom-right.
    this.drawMinimap(s);
    // Centre messages and warnings.
    if (s.message && time < s.messageUntil) {
      ctx.font = '800 34px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(20,14,30,0.55)';
      const tw = ctx.measureText(s.message).width;
      ctx.fillRect(w / 2 - tw / 2 - 22, h * 0.20 - 40, tw + 44, 56);
      ctx.fillStyle = '#ffe9c4';
      ctx.fillText(s.message, w / 2, h * 0.20);
    }
    const warnings = [];
    if (p.stalled) warnings.push('STALL — nose down, add throttle');
    if (p.fuel < 18 && p.fuel > 0) warnings.push('LOW FUEL — cache or runway');
    if (p.fuel <= 0) warnings.push('ENGINE OUT — glide home');
    if (p.hull < 35) warnings.push('HULL CRITICAL');
    if (p.y - terrainHeight(p.x, p.z) < 55 && p.pitch < -0.08) warnings.push('TERRAIN — PULL UP');
    warnings.forEach((msg, i) => {
      if (Math.sin(time * 6) > -0.2) {
        ctx.font = '800 19px system-ui, sans-serif';
        ctx.fillStyle = '#ff7a5c';
        ctx.fillText(msg, w / 2, h * 0.70 + i * 26);
      }
    });
    // Controls hint, first seconds.
    if (s.elapsed < 14 && s.screen === 'fly') {
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,244,222,0.9)';
      ctx.fillText('Mouse or A/D bank · W/S climb & dive · Shift/Ctrl throttle · C camera', w / 2, h - 26);
    }
  }

  drawMinimap(s) {
    const { ctx, w, h } = this;
    const size = 172, x0 = w - size - 22, y0 = h - size - 22;
    ctx.fillStyle = 'rgba(16,24,38,0.72)';
    ctx.fillRect(x0, y0, size, size);
    ctx.strokeStyle = 'rgba(255,205,130,0.6)';
    ctx.strokeRect(x0, y0, size, size);
    const map = (x, z) => [x0 + size / 2 + (x / 7600) * size, y0 + size / 2 - (z / 7600) * size];
    // Coast hint.
    ctx.fillStyle = 'rgba(64,120,150,0.5)';
    ctx.fillRect(x0, y0, size * 0.30, size);
    ctx.fillStyle = 'rgba(120,150,90,0.35)';
    ctx.fillRect(x0 + size * 0.30, y0, size * 0.7, size);
    // Route.
    ctx.strokeStyle = 'rgba(255,220,160,0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let [rx, ry] = map(0, 0);
    ctx.moveTo(rx, ry);
    for (const ring of RINGS) { [rx, ry] = map(ring.x, ring.z); ctx.lineTo(rx, ry); }
    [rx, ry] = map(0, 0); ctx.lineTo(rx, ry);
    ctx.stroke();
    RINGS.forEach((ring, i) => {
      const [x, y] = map(ring.x, ring.z);
      ctx.fillStyle = i < s.ringIndex ? '#3ab87a' : i === s.ringIndex ? '#ffd98a' : 'rgba(255,244,222,0.7)';
      ctx.beginPath(); ctx.arc(x, y, i === s.ringIndex ? 5 : 3.4, 0, Math.PI * 2); ctx.fill();
    });
    for (const pad of FUEL_PADS) {
      const [x, y] = map(pad.x, pad.z);
      ctx.fillStyle = '#8affc0';
      ctx.fillRect(x - 3.4, y - 3.4, 6.8, 6.8);
    }
    const [ax, ay] = map(0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ax - 2, ay - 9, 4, 18);
    // Plane arrow.
    const [px, py] = map(s.plane.x, s.plane.z);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(s.plane.heading);
    ctx.fillStyle = '#ffb27a';
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(5.4, 6); ctx.lineTo(0, 3); ctx.lineTo(-5.4, 6);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(255,244,222,0.85)';
    ctx.font = '600 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('EMBER COAST', x0 + 7, y0 + 14);
    ctx.textAlign = 'center';
  }

  banner(big, small) {
    const { ctx, w, h } = this;
    ctx.fillStyle = 'rgba(14,10,26,0.55)';
    ctx.fillRect(0, h * 0.36, w, h * 0.22);
    ctx.fillStyle = '#ffe9c4';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(big, w / 2, h * 0.47);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,244,222,0.92)';
    ctx.fillText(small, w / 2, h * 0.53);
  }

  drawTitle(s, time) {
    const { ctx, w, h } = this;
    ctx.fillStyle = 'rgba(16,10,30,0.42)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffb27a';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText('THE LAST POST OF THE DAY', w / 2, h * 0.16);
    ctx.fillStyle = '#fff1d6';
    ctx.font = `900 ${Math.min(84, w * 0.075)}px system-ui, sans-serif`;
    ctx.fillText('DUSK COURIER', w / 2, h * 0.25);
    ctx.fillStyle = '#ffd98a';
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText('— Ember Coast —', w / 2, h * 0.30);
    ctx.fillStyle = 'rgba(255,244,222,0.95)';
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillText('Thread eight signal rings over the coast, then land before dark.', w / 2, h * 0.365);
    ctx.fillText('Fuel is tight: detour to a green cache, or nurse the gauge home.', w / 2, h * 0.40);
    const lines = [
      'Mouse / A D — bank and turn      W / S — climb and dive',
      'Shift / Ctrl — throttle      Space — brake      C — camera',
    ];
    ctx.font = '600 15px system-ui, sans-serif';
    lines.forEach((line, i) => ctx.fillText(line, w / 2, h * 0.47 + i * 26));
    if (Math.sin(time * 2.6) > -0.35) {
      ctx.fillStyle = '#8affc0';
      ctx.font = '800 25px system-ui, sans-serif';
      ctx.fillText('Press ENTER or click to fly', w / 2, h * 0.60);
    }
    if (s.best > 0) {
      ctx.fillStyle = 'rgba(255,233,196,0.9)';
      ctx.font = '600 15px system-ui, sans-serif';
      ctx.fillText(`Best delivery: ${s.best}`, w / 2, h * 0.66);
    }
  }

  drawEnd(s, won) {
    const { ctx, w, h } = this;
    ctx.fillStyle = 'rgba(16,10,30,0.58)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.fillStyle = won ? '#8affc0' : '#ff8a6a';
    ctx.font = '900 54px system-ui, sans-serif';
    ctx.fillText(won ? 'DELIVERY COMPLETE' : 'DOWN ON THE COAST', w / 2, h * 0.30);
    ctx.fillStyle = '#fff4de';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.fillText(s.endReason, w / 2, h * 0.37);
    const rows = s.scoreRows;
    ctx.font = '600 17px system-ui, monospace';
    rows.forEach(([label, value], i) => {
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,244,222,0.92)';
      ctx.fillText(label, w / 2 - 210, h * 0.45 + i * 28);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#ffd98a';
      ctx.fillText(String(value), w / 2 + 210, h * 0.45 + i * 28);
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 27px system-ui, sans-serif';
    ctx.fillText(`FINAL SCORE ${s.score}`, w / 2, h * 0.45 + rows.length * 28 + 22);
    ctx.fillStyle = '#8affc0';
    ctx.font = '700 19px system-ui, sans-serif';
    ctx.fillText('Press R to fly the route again', w / 2, h * 0.45 + rows.length * 28 + 62);
  }
}
