// audio.js — tiny WebAudio synth for Lantern Rift Maze.
// No audio files: every sound is a few oscillators scheduled on the fly.
// The context is created lazily on the first user gesture (the start
// button), which is what browser autoplay policies require.

export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.stepFlip = false;
  }

  /** Create/resume the context; call from a click or key handler. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  /** One enveloped oscillator note. */
  note(freq, { type = 'sine', dur = 0.12, vol = 0.2, at = 0, slide = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + at;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t0 + dur);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  step() {
    this.stepFlip = !this.stepFlip;
    this.note(this.stepFlip ? 196 : 175, { type: 'triangle', dur: 0.06, vol: 0.07 });
  }

  bump() {
    this.note(82, { type: 'square', dur: 0.07, vol: 0.08 });
  }

  shard() {
    this.note(1318, { dur: 0.1, vol: 0.16 });
    this.note(1760, { dur: 0.14, vol: 0.14, at: 0.05 });
  }

  key() {
    this.note(784, { type: 'triangle', dur: 0.1, vol: 0.18 });
    this.note(1175, { type: 'triangle', dur: 0.16, vol: 0.18, at: 0.07 });
  }

  door() {
    this.note(147, { type: 'sawtooth', dur: 0.32, vol: 0.12, slide: 160 });
    this.note(294, { type: 'triangle', dur: 0.2, vol: 0.12, at: 0.18 });
  }

  shadowHit() {
    this.note(392, { type: 'sawtooth', dur: 0.22, vol: 0.16, slide: -220 });
    this.note(98, { type: 'square', dur: 0.18, vol: 0.1, at: 0.02 });
  }

  clear() {
    const notes = [523, 659, 784, 1047, 1319];
    notes.forEach((f, i) => this.note(f, { type: 'triangle', dur: 0.22, vol: 0.16, at: i * 0.09 }));
  }

  click() {
    this.note(660, { type: 'triangle', dur: 0.05, vol: 0.1 });
  }
}
