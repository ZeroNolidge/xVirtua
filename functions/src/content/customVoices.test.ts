import { describe, expect, it } from 'vitest';
import { customVoicesInput } from './customVoices.js';

describe('designed voices', () => {
  it('takes Playground voice ids with a name and the design description', () => {
    const r = customVoicesInput.safeParse({
      voices: [
        {
          id: 'voice_abc123',
          name: 'Tessa',
          description: 'A tired adult voice in her 30s, General American, medium pitch.',
          tag: 'female',
        },
      ],
    });
    expect(r.success).toBe(true);
  });
  it('refuses anything that is not a voice id, or a description too short to mean anything', () => {
    expect(
      customVoicesInput.safeParse({
        voices: [{ id: 'marin', name: 'x', description: 'A long enough description here.' }],
      }).success,
    ).toBe(false);
    expect(
      customVoicesInput.safeParse({
        voices: [{ id: 'voice_abc', name: 'x', description: 'short' }],
      }).success,
    ).toBe(false);
  });
});
