import { useEffect, useState } from 'react';

/**
 * The patient's voice, louder than the phone's own volume allows. On Android a
 * conversation plays on the phone's call volume (it runs as a voice call), which
 * is separate from the media volume and often set low; a web page cannot
 * change either. So the app can amplify its own output instead: every player
 * (live voice, the video face, standard mode) is routed through one gain with
 * a limiter behind it, and the resident picks ×1, ×2 or ×3 in the conversation.
 */
export const GAIN_LEVELS = [1, 2, 3] as const;
export type GainLevel = (typeof GAIN_LEVELS)[number];
const KEY = 'ps.patientGain';

export function patientGain(): GainLevel {
  try {
    const n = Number(localStorage.getItem(KEY));
    return (GAIN_LEVELS as readonly number[]).includes(n) ? (n as GainLevel) : 1;
  } catch {
    return 1;
  }
}

const listeners = new Set<(g: GainLevel) => void>();

export function setPatientGain(g: GainLevel) {
  try {
    if (g === 1) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(g));
  } catch {
    /* the choice just doesn't carry over */
  }
  if (g > 1 || booster) attachAll();
  booster?.setGain(g);
  listeners.forEach((fn) => fn(g));
}

/** The next level round: ×1 → ×2 → ×3 → ×1. */
export const nextGain = (g: GainLevel): GainLevel =>
  GAIN_LEVELS[(GAIN_LEVELS.indexOf(g) + 1) % GAIN_LEVELS.length]!;

export function usePatientGain(): [GainLevel, () => void] {
  const [gain, setGain] = useState<GainLevel>(patientGain);
  useEffect(() => {
    listeners.add(setGain);
    return () => void listeners.delete(setGain);
  }, []);
  return [gain, () => setPatientGain(nextGain(gain))];
}

/** The minimum of the Web Audio API this needs (so tests can fake it). */
export interface BoostContext {
  state: string;
  resume(): Promise<void>;
  createGain(): GainNode;
  createDynamicsCompressor(): DynamicsCompressorNode;
  createMediaElementSource(el: HTMLMediaElement): MediaElementAudioSourceNode;
  destination: AudioDestinationNode;
}

/** One gain (with a limiter behind it) that every patient player is routed through. */
export class Booster {
  private readonly gain: GainNode;
  private readonly attached = new WeakSet<HTMLMediaElement>();
  constructor(private readonly ctx: BoostContext) {
    this.gain = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    // Catches the peaks a ×3 gain pushes past full scale, and little else.
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    this.gain.connect(limiter).connect(ctx.destination);
    this.gain.gain.value = patientGain();
  }

  setGain(g: number) {
    this.gain.gain.value = g;
  }

  /**
   * Routes a player through the gain. Its own volume and mute still apply
   * (they come before the tap), so ducking and cut-offs work as before. Each
   * element can be tapped once in its lifetime; later calls are no-ops.
   */
  attach(el: HTMLMediaElement): boolean {
    if (this.attached.has(el)) return true;
    try {
      this.ctx.createMediaElementSource(el).connect(this.gain);
      this.attached.add(el);
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  }
}

let booster: Booster | null = null;
/** Players that take the boost once the resident asks for it. */
const players = new Set<HTMLMediaElement>();

function attachAll(): boolean {
  if (!booster) {
    try {
      if (typeof AudioContext === 'undefined') return false;
      booster = new Booster(new AudioContext());
    } catch {
      return false;
    }
  }
  let ok = true;
  players.forEach((el) => {
    if (!booster!.attach(el)) ok = false;
  });
  return ok;
}

/**
 * Registers a patient player for the boost. At ×1 the player's sound path is
 * left exactly as it is (no audio graph in the way); the tap is made only once
 * the resident picks ×2 or ×3, inside that tap. Returns false when Web Audio
 * isn't there.
 */
export function boostPlayer(el: HTMLMediaElement): boolean {
  players.add(el);
  if (patientGain() === 1 && !booster) return typeof AudioContext !== 'undefined';
  return attachAll();
}

/** Tests only. */
export function _setBooster(b: Booster | null) {
  booster = b;
  players.clear();
}
