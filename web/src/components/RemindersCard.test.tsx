import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const lib = {
  support: 'ok' as 'ok' | 'no-key' | 'no-push' | 'ios-home-screen',
  enable: vi.fn(async () => undefined),
  disable: vi.fn(async () => undefined),
};
vi.mock('../lib/reminders', () => ({
  reminderSupport: async () => lib.support,
  enableReminders: () => lib.enable(),
  disableReminders: () => lib.disable(),
}));
vi.mock('../lib/api', () => ({ friendlyError: (e: unknown) => String(e) }));

const { RemindersCard } = await import('./RemindersCard');
const user = {
  programId: 'irmc',
  role: 'resident' as const,
  displayName: 'Sam',
  email: 's@x.org',
  consent: null,
  createdAt: '',
};

describe('RemindersCard', () => {
  afterEach(() => {
    lib.support = 'ok';
    lib.enable.mockClear();
    lib.disable.mockClear();
  });

  it('turns reminders on for this phone, and off again', async () => {
    render(<RemindersCard userDoc={user} />);
    const box = await screen.findByRole('checkbox');
    await vi.waitFor(() => expect(box).toBeEnabled());
    fireEvent.click(box);
    await vi.waitFor(() => expect(lib.enable).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(box).toBeChecked());
    fireEvent.click(box);
    await vi.waitFor(() => expect(lib.disable).toHaveBeenCalledTimes(1));
    expect(
      screen.getByText(/A short note with a patient’s name, nothing else/),
    ).toBeInTheDocument();
  });

  it('shows the reason when the phone said no', async () => {
    lib.enable.mockRejectedValueOnce(new Error('Notifications are blocked for this site.'));
    render(<RemindersCard userDoc={user} />);
    const box = await screen.findByRole('checkbox');
    await vi.waitFor(() => expect(box).toBeEnabled());
    fireEvent.click(box);
    expect(await screen.findByRole('alert')).toHaveTextContent('Notifications are blocked');
    expect(box).not.toBeChecked();
  });

  it('on an iPhone not on the Home Screen, explains the one extra step', async () => {
    lib.support = 'ios-home-screen';
    render(<RemindersCard userDoc={user} />);
    expect(await screen.findByText(/Add to Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('nothing at all when the project has no push key', async () => {
    lib.support = 'no-key';
    const { container } = render(<RemindersCard userDoc={user} />);
    await new Promise((r) => setTimeout(r, 10));
    expect(container.textContent).toBe('');
  });
});
