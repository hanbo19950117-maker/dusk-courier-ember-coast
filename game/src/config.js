// Dusk Courier — Ember Coast. Tuning constants and the courier route.
// One complete flight: take off from the coastal strip, thread eight
// signal rings over the dusk coastline, then land back on the runway
// before the fuel gauge or the hull gives out.

export const WORLD = {
  // Playable square, metres. Terrain height is a pure function of x/z.
  size: 9000,
  seaLevel: 0,
  runway: { x: 0, z: 0, heading: 0, length: 900, width: 46 },
};

export const PLANE = {
  startAltitude: 260,
  startSpeed: 62,          // m/s
  minSpeed: 34,            // below this the wing stalls
  maxSpeed: 118,
  throttleRate: 0.55,      // throttle units per second on Shift/Ctrl
  turnRate: 0.62,          // rad/s at full bank
  pitchRate: 0.55,         // rad/s
  climbFactor: 0.92,
  fuelCapacity: 100,
  fuelBurnIdle: 0.12,      // per second
  fuelBurnFull: 0.84,
  hull: 100,
};

// The courier route: eight rings in order, then home to the runway.
// Each ring is a checkpoint; the HUD arrow and minimap point at the next.
export const RINGS = [
  { x: 0,     z: 1500,  alt: 300, r: 85,  name: 'Harbour Gate' },
  { x: 950,   z: 2350,  alt: 380, r: 80,  name: 'Lighthouse Turn' },
  { x: 2050,  z: 1900,  alt: 520, r: 78,  name: 'Cliff Saddle' },
  { x: 2550,  z: 650,   alt: 640, r: 75,  name: 'Ember Ridge' },
  { x: 1750,  z: -650,  alt: 560, r: 75,  name: 'Pine Hollow' },
  { x: 650,   z: -1750, alt: 430, r: 80,  name: 'River Bend' },
  { x: -850,  z: -1500, alt: 350, r: 82,  name: 'Salt Flats' },
  { x: -650,  z: -250,  alt: 290, r: 88,  name: 'Final Approach' },
];

// Fuel drums on two grass strips: fly low and slow over one to top up.
// That is the route decision — detour for fuel, or nurse the gauge home.
export const FUEL_PADS = [
  { x: 2150, z: 1250, name: 'Ridge Fuel Cache' },
  { x: -1150, z: -950, name: 'Flats Fuel Cache' },
];

export const SCORE = {
  ring: 1000,
  centreBonus: 500,        // scaled by how close to the ring centre
  landing: 2000,
  smoothLanding: 1000,     // gentle touchdown bonus
  fuelLeftPerUnit: 12,
  hullLeftPerUnit: 8,
  timePenaltyPerSec: 4,
};

export const KEYS_HELP = [
  ['Mouse / A D / ← →', 'bank and turn'],
  ['W S / ↑ ↓', 'climb / dive'],
  ['Shift / Ctrl', 'throttle up / down'],
  ['Space', 'wheel brake on the runway'],
  ['C', 'camera: chase / cockpit'],
  ['M', 'sound on / off'],
  ['R', 'restart the route'],
  ['P', 'pause'],
];
