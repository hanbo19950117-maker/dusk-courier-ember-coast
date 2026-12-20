// Procedural sound, WebAudio only: engine hum tied to throttle, wind
// tied to airspeed, a chime through each ring, warning beeps, and a
// soft dusk pad chord under everything. Starts on first user gesture.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
  }

  start() {
    if (this.ctx || !this.enabled) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(ctx.destination);
      // Engine: two detuned saws through a lowpass, pitch follows throttle.
      this.engineFilter = ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 420;
      this.engineGain = ctx.createGain();
      this.engineGain.gain.value = 0.0;
      this.engineFilter.connect(this.engineGain).connect(this.master);
      this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
      this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
      this.oscA.connect(this.engineFilter);
      this.oscB.connect(this.engineFilter);
      this.oscA.start(); this.oscB.start();
      // Wind: filtered noise, gain follows airspeed.
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = ctx.createBufferSource();
      noise.buffer = buf; noise.loop = true;
      this.windFilter = ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 700;
      this.windGain = ctx.createGain();
      this.windGain.gain.value = 0.0;
      noise.connect(this.windFilter).connect(this.windGain).connect(this.master);
      noise.start();
      // Dusk pad: slow minor chord, very quiet.
      this.padGain = ctx.createGain();
      this.padGain.gain.value = 0.035;
      this.padGain.connect(this.master);
      for (const f of [110, 164.8, 220, 261.6]) {
        const o = ctx.createOscillator();
        o.type = 'triangle'; o.frequency.value = f;
        o.connect(this.padGain); o.start();
      }
    } catch { this.ctx = null; }
  }

  update(throttle, speed, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = flying ? 55 + throttle * 95 : 0;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.oscB.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 700, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.075 : 0, t, 0.1);
    this.windGain.gain.setTargetAtTime(flying ? Math.min(0.14, speed / 900) : 0, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(450 + speed * 7, t, 0.15);
  }

  tone(freq, dur, type = 'sine', gain = 0.16, when = 0) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  ring(centre) {
    this.tone(880, 0.35, 'sine', 0.18);
    this.tone(1318, 0.45, 'sine', 0.14, 0.09);
    if (centre) this.tone(1760, 0.6, 'sine', 0.12, 0.18);
  }

  warn() { this.tone(1560, 0.12, 'square', 0.05); }
  thud(hard) { this.tone(hard ? 58 : 84, 0.3, 'sine', hard ? 0.4 : 0.2); }
  refuel() { this.tone(523, 0.2, 'triangle', 0.14); this.tone(784, 0.3, 'triangle', 0.14, 0.12); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.55, 'triangle', 0.16, i * 0.14)); }

  toggle() {
    this.enabled = !this.enabled;
    if (this.master) this.master.gain.value = this.enabled ? 0.5 : 0;
    if (this.enabled) this.start();
    return this.enabled;
  }
}
