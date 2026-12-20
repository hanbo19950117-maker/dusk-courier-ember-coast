// Keyboard + mouse input. The mouse steers like a stick: offset from
// screen centre banks and pitches the plane; keys do the same in steps.

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.mouseX = 0;       // -1..1 from centre
    this.mouseY = 0;
    this.mouseActive = false;
    this.pressed = new Set();  // one-shot keys, cleared each frame
    addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    canvas.addEventListener('mousemove', (e) => {
      this.mouseX = (e.clientX / innerWidth) * 2 - 1;
      this.mouseY = (e.clientY / innerHeight) * 2 - 1;
      this.mouseActive = true;
    });
    canvas.addEventListener('mouseleave', () => { this.mouseActive = false; });
    // Touch: drag to steer, two-finger tap toggles throttle steps.
    let lastTouch = null;
    canvas.addEventListener('touchstart', (e) => { lastTouch = e.touches[0]; this.pressed.add('touch'); }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (lastTouch) {
        this.mouseX = Math.max(-1, Math.min(1, this.mouseX + (t.clientX - lastTouch.clientX) / 160));
        this.mouseY = Math.max(-1, Math.min(1, this.mouseY + (t.clientY - lastTouch.clientY) / 160));
        this.mouseActive = true;
      }
      lastTouch = t;
    }, { passive: true });
  }

  down(...names) { return names.some((n) => this.keys.has(n)); }
  hit(name) { return this.pressed.has(name); }
  endFrame() { this.pressed.clear(); }

  // Steering axes, -1..1. roll: + = bank right. pitch: + = nose up.
  axes() {
    let roll = 0, pitch = 0;
    if (this.down('a', 'arrowleft')) roll -= 1;
    if (this.down('d', 'arrowright')) roll += 1;
    if (this.down('w', 'arrowup')) pitch += 1;
    if (this.down('s', 'arrowdown')) pitch -= 1;
    if (roll === 0 && this.mouseActive && Math.abs(this.mouseX) > 0.08) roll = this.mouseX;
    if (pitch === 0 && this.mouseActive && Math.abs(this.mouseY) > 0.1) pitch = -this.mouseY;
    return { roll, pitch };
  }
}
