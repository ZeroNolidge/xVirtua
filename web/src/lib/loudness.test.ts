import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Booster,
  _setBooster,
  boostPlayer,
  nextGain,
  patientGain,
  setPatientGain,
  type BoostContext,
} from './loudness';

function fakeContext() {
  const gainNode = { gain: { value: 1 }, connect: vi.fn(() => limiter) };
  const limiter = {
    threshold: { value: 0 },
    knee: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
    connect: vi.fn(),
  };
  const sources: unknown[] = [];
  const ctx = {
    state: 'suspended',
    resume: vi.fn(async () => undefined),
    createGain: () => gainNode,
    createDynamicsCompressor: () => limiter,
    createMediaElementSource: (el: HTMLMediaElement) => {
      sources.push(el);
      return { connect: vi.fn() };
    },
    destination: {},
  } as unknown as BoostContext;
  return { ctx, gainNode, sources };
}

afterEach(() => {
  localStorage.clear();
  _setBooster(null);
});

describe('patient volume boost', () => {
  it('cycles ×1 → ×2 → ×3 → ×1 and remembers the choice', () => {
    expect(patientGain()).toBe(1);
    setPatientGain(nextGain(1));
    expect(patientGain()).toBe(2);
    setPatientGain(nextGain(2));
    expect(patientGain()).toBe(3);
    setPatientGain(nextGain(3));
    expect(patientGain()).toBe(1);
    expect(localStorage.getItem('ps.patientGain')).toBeNull();
  });

  it('routes each player once through one gain, and follows the chosen level', () => {
    const { ctx, gainNode, sources } = fakeContext();
    localStorage.setItem('ps.patientGain', '2');
    const b = new Booster(ctx);
    _setBooster(b);
    expect(gainNode.gain.value).toBe(2);
    const el = document.createElement('audio');
    expect(b.attach(el)).toBe(true);
    expect(b.attach(el)).toBe(true);
    expect(sources).toHaveLength(1);
    expect(ctx.resume).toHaveBeenCalled();
    setPatientGain(3);
    expect(gainNode.gain.value).toBe(3);
  });

  it('at ×1 a registered player is left alone; the tap is made when ×2 is chosen', () => {
    const { ctx, sources } = fakeContext();
    vi.stubGlobal(
      'AudioContext',
      function FakeAudioContext() {
        return ctx;
      },
    );
    try {
      const el = document.createElement('audio');
      expect(boostPlayer(el)).toBe(true);
      expect(sources).toHaveLength(0);
      setPatientGain(2);
      expect(sources).toEqual([el]);
      // A player that arrives later, with ×2 already chosen, is tapped at once.
      const later = document.createElement('audio');
      boostPlayer(later);
      expect(sources).toEqual([el, later]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
