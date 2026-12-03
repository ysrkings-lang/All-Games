// Small synthesised sound effects (no audio files). Browser-only: call from event handlers/effects.
let ctx: AudioContext | null = null;
let muted = false;
let hum: { osc: OscillatorNode; gain: GainNode } | null = null;

function audio(): AudioContext | null {
  if (typeof window === "undefined" || muted) return null;
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx.state === "running" ? ctx : null;
}

function tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number) {
  const a = audio();
  if (!a) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + dur);
  gain.gain.setValueAtTime(vol, a.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  osc.connect(gain).connect(a.destination);
  osc.start();
  osc.stop(a.currentTime + dur + 0.02);
}

function stopHum() {
  if (!hum) return;
  try {
    hum.osc.stop();
  } catch {
    // already stopped
  }
  hum = null;
}

export const sounds = {
  unlock() {
    audio();
  },
  setMuted(m: boolean) {
    muted = m;
    if (m) stopHum();
  },
  bet() {
    tone(520, 0.09, "triangle", 0.07);
  },
  cashout() {
    tone(660, 0.1, "sine", 0.09);
    setTimeout(() => tone(990, 0.2, "sine", 0.09), 90);
  },
  takeoff() {
    const a = audio();
    if (!a) return;
    stopHum();
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(60, a.currentTime);
    osc.frequency.linearRampToValueAtTime(190, a.currentTime + 25);
    gain.gain.setValueAtTime(0.0001, a.currentTime);
    gain.gain.linearRampToValueAtTime(0.018, a.currentTime + 0.4);
    osc.connect(gain).connect(a.destination);
    osc.start();
    hum = { osc, gain };
  },
  crash() {
    stopHum();
    tone(240, 0.55, "sawtooth", 0.09, 45);
  },
};
