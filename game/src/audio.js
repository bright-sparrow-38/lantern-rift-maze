// audio.js — synthesized sound effects for Lantern Rift Maze.
//
// No audio files: every effect is a short WebAudio oscillator/noise gesture.
// The context is created lazily on the first user gesture and every call is
// guarded, so headless screenshot runs and browsers without audio stay silent
// instead of erroring. M toggles mute. Key technique: each tone is one
// oscillator through a gain envelope with exponential attack/decay ramps;
// footsteps and door scrapes are filtered noise bursts instead.

let ctx = null;
let muted = false;
let lastStepAt = 0;

function ensureContext() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    return ctx;
  } catch {
    return null;
  }
}

/** Call from a user gesture (key/click) so the context may start. */
export function unlockAudio() {
  ensureContext();
}

export function setMuted(value) {
  muted = value;
}

export function isMuted() {
  return muted;
}

function tone(freq, dur, { type = 'sine', gain = 0.12, slideTo = null, delay = 0 } = {}) {
  if (muted) return;
  const ac = ensureContext();
  if (!ac) return;
  try {
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  } catch {
    /* audio is decoration; never break the game for it */
  }
}

function noiseBurst(dur, gain = 0.05, freq = 900) {
  if (muted) return;
  const ac = ensureContext();
  if (!ac) return;
  try {
    const len = Math.max(1, Math.floor(ac.sampleRate * dur));
    const buffer = ac.createBuffer(1, len, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = freq;
    const g = ac.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(ac.destination);
    src.start();
  } catch {
    /* ignore */
  }
}

export const sfx = {
  step() {
    const now = performance.now();
    if (now - lastStepAt < 90) return;
    lastStepAt = now;
    noiseBurst(0.05, 0.025, 700);
  },
  shard() {
    tone(1318, 0.09, { gain: 0.1 });
    tone(1760, 0.14, { gain: 0.09, delay: 0.05 });
  },
  key() {
    tone(784, 0.08, { type: 'triangle', gain: 0.12 });
    tone(988, 0.08, { type: 'triangle', gain: 0.12, delay: 0.06 });
    tone(1319, 0.16, { type: 'triangle', gain: 0.12, delay: 0.12 });
  },
  door() {
    tone(196, 0.35, { type: 'sawtooth', gain: 0.06, slideTo: 392 });
    noiseBurst(0.25, 0.04, 500);
  },
  bump() {
    tone(110, 0.09, { type: 'square', gain: 0.05 });
  },
  hit() {
    tone(440, 0.25, { type: 'sawtooth', gain: 0.09, slideTo: 110 });
  },
  win() {
    [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.22, { type: 'triangle', gain: 0.11, delay: i * 0.09 }));
  },
  start() {
    tone(659, 0.1, { type: 'triangle', gain: 0.1 });
    tone(880, 0.16, { type: 'triangle', gain: 0.1, delay: 0.07 });
  },
  echo() {
    // a lantern ping that bounces back twice, quieter each time
    tone(1568, 0.3, { gain: 0.09 });
    tone(1568, 0.26, { gain: 0.05, delay: 0.17 });
    tone(2093, 0.34, { gain: 0.045, delay: 0.34 });
  },
};
