let ctx = null;
let muted = true;

export function isMuted() {
  return muted;
}

export function setMuted(next) {
  muted = Boolean(next);
  return muted;
}

export function toggleMute() {
  muted = !muted;
  return muted;
}

function tone(freq, duration, type = 'triangle', gainVal = 0.08, delay = 0) {
  if (muted) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // Ignore audio context restrictions
  }
}

export function playSfx(kind) {
  if (muted) return;
  if (kind === 'select') tone(520, 0.06, 'sine', 0.05);
  else if (kind === 'move') {
    tone(240, 0.07, 'triangle', 0.06, 0);
    tone(310, 0.07, 'triangle', 0.05, 0.05);
  } else if (kind === 'hit') {
    tone(190, 0.12, 'sawtooth', 0.08, 0);
    tone(110, 0.14, 'square', 0.06, 0.04);
  } else if (kind === 'miss') {
    tone(320, 0.08, 'sine', 0.04, 0);
    tone(220, 0.1, 'sine', 0.04, 0.05);
  } else if (kind === 'heal') {
    tone(440, 0.1, 'sine', 0.06, 0);
    tone(660, 0.14, 'sine', 0.06, 0.07);
  } else if (kind === 'win') {
    tone(440, 0.12, 'triangle', 0.07, 0);
    tone(554, 0.12, 'triangle', 0.07, 0.1);
    tone(659, 0.22, 'triangle', 0.08, 0.2);
  }
}
