// Small synthesized game sounds (no audio files). Browser-only; call from effects or handlers.
export type Sound = 'pick' | 'discard' | 'turn' | 'start' | 'end' | 'declare' | 'drop' | 'alert';
const KEY = 'jsk-sound';
const TONES: Record<Sound, [number, number, OscillatorType][]> = {
  pick: [[520, 0.06, 'triangle']], discard: [[340, 0.07, 'triangle']], turn: [[660, 0.1, 'sine'], [880, 0.12, 'sine']],
  start: [[440, 0.1, 'sine'], [554, 0.1, 'sine'], [659, 0.16, 'sine']], end: [[659, 0.12, 'sine'], [523, 0.12, 'sine'], [784, 0.25, 'sine']],
  declare: [[523, 0.1, 'square'], [784, 0.2, 'square']], drop: [[300, 0.12, 'sawtooth'], [200, 0.16, 'sawtooth']], alert: [[990, 0.08, 'square']],
};
let ctx: AudioContext | null = null;
export const soundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export const setSoundOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* ignore */ } };
/** Table volume, 0 to 100 (100 = the normal loudness), remembered on this device. */
const VOL_KEY = 'jsk-volume';
export const clampVolume = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 100);
export const getVolume = (): number => { try { const raw = localStorage.getItem(VOL_KEY); return raw === null ? 100 : clampVolume(Number(raw)); } catch { return 100; } };
export const setVolume = (v: number): void => { try { localStorage.setItem(VOL_KEY, String(clampVolume(v))); } catch { /* ignore */ } };
export function play(s: Sound) {
  if (typeof window === 'undefined' || !soundOn()) return;
  try {
    ctx ??= new AudioContext();
    let t = ctx.currentTime;
    const level = 0.12 * (getVolume() / 100);
    if (level <= 0) return;
    for (const [f, d, type] of TONES[s]) {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.type = type; o.frequency.value = f; g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + d); t += d;
    }
  } catch { /* audio unavailable */ }
}
