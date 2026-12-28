import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundChoice } from './SoundChoice';

let headset = true;
const listeners = new Set<() => void>();
function devices() {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      enumerateDevices: async () =>
        headset ? [{ kind: 'audioinput', label: 'Bluetooth headset', deviceId: 'b' }] : [],
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    },
  });
}
beforeEach(() => {
  headset = true;
  listeners.clear();
  localStorage.clear();
  devices();
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
    'Mozilla/5.0 (Linux; Android 14) Chrome/159',
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
});

describe('SoundChoice', () => {
  it('with a headset: speaker is the default, and Start waits until the headset is gone', async () => {
    const onBlocked = vi.fn();
    render(<SoundChoice first="Ray" onBlocked={onBlocked} />);
    expect(await screen.findByText(/Still connected to the headset/)).toBeInTheDocument();
    expect(
      screen.getByText(/call volume, which is separate from the media volume/),
    ).toBeInTheDocument();
    expect(onBlocked).toHaveBeenLastCalledWith(true);
    headset = false;
    await act(async () => {
      listeners.forEach((fn) => fn());
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(onBlocked).toHaveBeenLastCalledWith(false);
    expect(screen.queryByText(/Where should Ray’s voice go/)).toBeNull();
  });

  it('“Start anyway” lifts the wait; choosing the headset shows the phone-mic option and is remembered', async () => {
    const onBlocked = vi.fn();
    render(<SoundChoice first="Ray" onBlocked={onBlocked} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start anyway' }));
    expect(onBlocked).toHaveBeenLastCalledWith(false);
    fireEvent.click(screen.getByRole('radio', { name: /Bluetooth headset/ }));
    expect(onBlocked).toHaveBeenLastCalledWith(false);
    expect(
      screen.getByRole('checkbox', { name: /Talk into the phone instead/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/phone-call quality on Android/)).toBeInTheDocument();
    expect(localStorage.getItem('ps.soundChoice')).toBe('headset');
  });

  it('without a headset: nothing, and Start is free', async () => {
    headset = false;
    const onBlocked = vi.fn();
    const { container } = render(<SoundChoice first="Ray" onBlocked={onBlocked} />);
    await new Promise((r) => setTimeout(r, 10));
    expect(container.textContent).toBe('');
    expect(onBlocked).toHaveBeenLastCalledWith(false);
  });
});
