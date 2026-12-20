// The Ember Coast: deterministic terrain, no assets. A coastline runs
// north-south; sea to the west, a ridge to the east, a river valley
// carving through the middle. Height is a pure function of (x, z) so
// physics and rendering always agree.

function hash(ix, iz) {
  let h = (ix * 374761393 + iz * 668265263) | 0;
  h = (h ^ (h >> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x, z, scale) {
  const gx = x / scale, gz = z / scale;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  const fx = gx - ix, fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// Terrain height in metres at world (x, z).
export function terrainHeight(x, z) {
  // Coastline: land rises east of x = -1400, sea floor west of it.
  const coast = clamp((x + 1400) / 1600, 0, 1);
  let h = -26 + coast * coast * 90;
  // Eastern ridge (Ember Ridge) and northern hills.
  const ridge = Math.exp(-Math.pow((x - 2700) / 1100, 2)) * 430;
  const hills = smoothNoise(x, z, 1500) * 190 * coast;
  const detail = smoothNoise(x + 5000, z - 3000, 420) * 62 * coast;
  const micro = smoothNoise(x - 9000, z + 7000, 130) * 11 * coast;
  h += ridge * (0.55 + smoothNoise(x, z + 8000, 900) * 0.7) + hills + detail + micro;
  // River valley running south from the ridge to the salt flats.
  const riverX = 500 + Math.sin(z / 900) * 650;
  const valley = Math.exp(-Math.pow((x - riverX) / 330, 2));
  h = lerp(h, 14 + smoothNoise(x, z, 300) * 8, valley * coast * 0.82);
  // Flatten the airfield plateau around the runway.
  const dField = Math.hypot(x, z * 0.55);
  const flat = clamp(1 - (dField - 520) / 900, 0, 1);
  h = lerp(h, 26, flat * flat);
  // Flatten the two fuel-cache clearings.
  for (const pad of [{ x: 2150, z: 1250 }, { x: -1150, z: -950 }]) {
    const d = Math.hypot(x - pad.x, z - pad.z);
    const f = clamp(1 - (d - 130) / 420, 0, 1);
    h = lerp(h, Math.max(18, h * 0.25), f * f);
  }
  return h;
}

// Colour for a terrain point, dusk palette: teal sea, ember-lit grass,
// pine-dark slopes, pale rock and snow dusting on the ridge crest.
export function terrainColour(x, z, h, slope) {
  if (h < 1.5) return [24, 74, 96];                    // sea
  if (h < 7) return [196, 168, 118];                  // sand
  const dry = smoothNoise(x + 2000, z + 2000, 700);
  let r = lerp(64, 128, dry), g = lerp(104, 116, dry), b = lerp(52, 58, dry);
  if (h > 240) { const t = clamp((h - 240) / 220, 0, 1); r = lerp(r, 122, t); g = lerp(g, 104, t); b = lerp(b, 96, t); }
  if (h > 430) { const t = clamp((h - 430) / 160, 0, 1); r = lerp(r, 232, t); g = lerp(g, 226, t); b = lerp(b, 222, t); }
  if (slope > 0.55) { const t = clamp((slope - 0.55) * 1.6, 0, 0.75); r = lerp(r, 96, t); g = lerp(g, 82, t); b = lerp(b, 78, t); }
  // Pine forest speckle on the mid slopes.
  if (h > 60 && h < 330 && hash(Math.floor(x / 55), Math.floor(z / 55)) > 0.62) {
    r *= 0.55; g *= 0.72; b *= 0.55;
  }
  return [r | 0, g | 0, b | 0];
}

// Deterministic scatter: pine trees, harbour houses, town lights.
// Generated once from a fixed seed; the renderer culls by distance.
export function scatter() {
  const trees = [], houses = [], lights = [];
  let seed = 1234567;
  const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) | 0; return ((seed >>> 0) / 4294967296); };
  for (let i = 0; i < 2600; i++) {
    const x = -2600 + rnd() * 6400, z = -3400 + rnd() * 6800;
    const h = terrainHeight(x, z);
    if (h > 45 && h < 340 && Math.hypot(x, z) > 620) trees.push({ x, z, h, s: 0.7 + rnd() * 0.9 });
  }
  // Harbour town west of the airfield, village by the river bend.
  for (const town of [{ x: -980, z: 780, n: 90, spread: 420 }, { x: 760, z: -1620, n: 60, spread: 330 }, { x: 1980, z: 980, n: 34, spread: 240 }]) {
    for (let i = 0; i < town.n; i++) {
      const x = town.x + (rnd() - 0.5) * town.spread * 2;
      const z = town.z + (rnd() - 0.5) * town.spread * 2;
      const h = terrainHeight(x, z);
      if (h < 4) continue;
      houses.push({ x, z, h, w: 14 + rnd() * 16, d: 12 + rnd() * 14, ht: 9 + rnd() * 13, rot: rnd() * Math.PI });
      lights.push({ x, z, h: h + 6 + rnd() * 8 });
    }
  }
  // Lighthouse on the point north-west of the harbour.
  const lighthouse = { x: -1250, z: 2050, h: Math.max(6, terrainHeight(-1250, 2050)) };
  return { trees, houses, lights, lighthouse };
}
