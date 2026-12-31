import { describe, expect, it, vi } from 'vitest';
import { LiveVoiceCall, type LiveCallbacks } from './liveVoice';

function call() {
  const cb: LiveCallbacks = {
    onStarted: vi.fn(),
    onDelegation: vi.fn(),
    onHeard: vi.fn(),
    onSpoken: vi.fn(),
    onError: vi.fn(),
    onClosed: vi.fn(),
  };
  const c = new LiveVoiceCall(cb);
  const dc = { readyState: 'open', send: vi.fn() };
  (c as unknown as { dc: typeof dc }).dc = dc;
  return { c, cb, dc };
}

describe('the nudge', () => {
  it('appends an instruction to speak now (the steer the service takes in client delegation)', () => {
    const { c, dc } = call();
    expect(c.nudge()).toBe(true);
    const sent = JSON.parse(dc.send.mock.calls[0]![0] as string);
    expect(sent.type).toBe('session.instructions.append');
    expect(sent.delegation_id).toBeNull();
    expect(sent.content).toMatch(/Speak now/);
    expect(sent.event_id).toMatch(/^ps_nudge_/);
  });

  it('an error about a nudge is kept out of the resident’s way', () => {
    const { c, cb, dc } = call();
    c.nudge();
    const id = (JSON.parse(dc.send.mock.calls[0]![0] as string) as { event_id: string }).event_id;
    (c as unknown as { handle(s: string): void }).handle(
      JSON.stringify({ type: 'error', error: { message: 'no', client_event_id: id } }),
    );
    expect(cb.onError).not.toHaveBeenCalled();
    (c as unknown as { handle(s: string): void }).handle(
      JSON.stringify({ type: 'error', error: { message: 'real', client_event_id: 'other' } }),
    );
    expect(cb.onError).toHaveBeenCalledWith('real');
  });
});
