import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

let displayName: string | undefined;
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    claims: { role: 'resident', programId: 'irmc' },
    user: { uid: 'u1' },
    userDoc: { displayName },
  }),
}));
vi.mock('../lib/scenarios', () => ({ useScenarioList: () => [] }));
vi.mock('../lib/patientProgress', () => ({ usePatientProgress: () => ({}) }));
let lastPracticeDaysAgo: number | null = null;
vi.mock('./Progress', () => ({
  useHistory: () =>
    lastPracticeDaysAgo === null
      ? []
      : // An hour past the whole number of days, so the floor never lands a day short
        // (the page reads its clock a few milliseconds before this runs).
        [
          {
            id: 'a',
            startedAt: { toMillis: () => Date.now() - lastPracticeDaysAgo! * 864e5 - 3600e3 },
          },
        ],
}));
vi.mock('../lib/program', () => ({
  useReminderSettings: () => ({ afterDays: 7, repeatDays: 7 }),
}));

const { Home } = await import('./Home');

function greeting(name: string | undefined) {
  displayName = name;
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );
  return screen.getByRole('heading', { level: 1 }).textContent;
}

describe('Home greeting', () => {
  it('uses the preferred name exactly as typed, never shortened', () => {
    expect(greeting('Dr. Lee')).toBe('Ready to practice, Dr. Lee?');
  });
  it('a single name', () => {
    expect(greeting('Sam')).toBe('Ready to practice, Sam?');
  });
  it('a two-word first name, with spaces trimmed', () => {
    expect(greeting('  Mary Ann ')).toBe('Ready to practice, Mary Ann?');
  });
  it('no name yet', () => {
    expect(greeting(undefined)).toBe('Ready to practice?');
  });
});

describe('Practice tab nudge', () => {
  it('says how long it has been once the resident has been away as long as the program’s reminder cadence', () => {
    lastPracticeDaysAgo = 9;
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('9 days since your last conversation');
  });
  it('nothing when they practised recently', () => {
    lastPracticeDaysAgo = 2;
    render(
      <MemoryRouter>
        <Home />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('status')).toBeNull();
  });
});
