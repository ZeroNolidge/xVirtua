import { describe, expect, it } from 'vitest';
import { SEED_SCENARIOS } from '@plainspeak/shared/seed';
import {
  answerSdp,
  buildLiveInstructions,
  liveRequests,
  liveVoiceOf,
  voiceDesignNote,
} from './live.js';

describe('GPT-Live', () => {
  it('finds the SDP answer wherever the API puts it', () => {
    expect(answerSdp({ transport: { sdp: 'v=0 a' } }, '')).toBe('v=0 a');
    expect(answerSdp({ sdp: 'v=0 b' }, '')).toBe('v=0 b');
    expect(answerSdp(null, 'v=0 raw')).toBe('v=0 raw');
    expect(answerSdp({ id: 'x' }, '{"id":"x"}')).toBeNull();
  });

  it('falls back to the default voice for unknown ones; a designed voice goes through by id', () => {
    expect(liveVoiceOf('cinder')).toBe('cinder');
    expect(liveVoiceOf('alloy')).toBe('marin');
    expect(liveVoiceOf(undefined)).toBe('marin');
    expect(liveVoiceOf('voice_abc123')).toBe('voice_abc123');
    expect(liveVoiceOf('voice_')).toBe('marin');
  });

  it('passes the program’s reply timing through, and leaves the service’s default alone', () => {
    const body = (e?: 'low' | 'medium' | 'high') =>
      liveRequests('hi', 'cinder', 'v=0', e)[0]!.body as { session: Record<string, unknown> };
    expect(body().session.speech_eagerness).toBeUndefined();
    expect(body('medium').session.speech_eagerness).toBeUndefined();
    expect(body('high').session.speech_eagerness).toBe('high');
    expect(body('low').session.speech_eagerness).toBe('low');
  });

  it('sends a preset by name and a designed voice by id, with its description in the instructions', () => {
    const preset = liveRequests('hi', 'cinder', 'v=0')[0]!.body as {
      session: { audio: { output: { voice: unknown } } };
    };
    expect(preset.session.audio.output.voice).toBe('cinder');
    const designed = liveRequests('hi', 'voice_abc123', 'v=0')[0]!.body as {
      session: { audio: { output: { voice: unknown } } };
    };
    expect(designed.session.audio.output.voice).toEqual({ id: 'voice_abc123' });
    expect(
      voiceDesignNote({ id: 'voice_abc123', name: 'Tessa', description: ' A tired adult voice. ' }),
    ).toBe('\n\nYour voice (keep this sound throughout): A tired adult voice.');
  });

  it('tells GPT-Live to voice our lines and always delegate, without the hidden script', () => {
    const s = SEED_SCENARIOS[0]!;
    const p = buildLiveInstructions(s.briefing, s.script);
    expect(p).toContain(s.briefing.persona.name);
    expect(p).toContain('Delegate to the backend when');
    expect(p).toContain('never say the note aloud');
    expect(p).not.toContain(s.script.hiddenConcern);
    for (const k of s.script.patientKnows) expect(p).not.toContain(k);
  });
});
