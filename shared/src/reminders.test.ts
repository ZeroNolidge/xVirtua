import { describe, expect, it } from 'vitest';
import { nudgeLine, reminderDue, reminderText } from './reminders.js';

const DAY = 24 * 3600 * 1000;
const now = Date.UTC(2026, 10, 28, 15);

describe('practice reminders', () => {
  it('is due after the program’s quiet days, then repeats on its own cadence', () => {
    const s = { afterDays: 7, repeatDays: 7 };
    expect(reminderDue({ lastPracticeAt: now - 3 * DAY, lastSentAt: null, now }, s)).toBe(false);
    expect(reminderDue({ lastPracticeAt: now - 7 * DAY, lastSentAt: null, now }, s)).toBe(true);
    expect(reminderDue({ lastPracticeAt: now - 9 * DAY, lastSentAt: now - 2 * DAY, now }, s)).toBe(
      false,
    );
    expect(reminderDue({ lastPracticeAt: now - 20 * DAY, lastSentAt: now - 7 * DAY, now }, s)).toBe(
      true,
    );
  });

  it('never fires when the program turned reminders off, or with no starting point', () => {
    expect(
      reminderDue(
        { lastPracticeAt: now - 30 * DAY, lastSentAt: null, now },
        { afterDays: 0, repeatDays: 7 },
      ),
    ).toBe(false);
    expect(reminderDue({ lastPracticeAt: null, lastSentAt: null, now })).toBe(false);
  });

  it('says how long it has been, in days then weeks, and names the patient but nothing clinical', () => {
    expect(reminderText('Ray', 8)).toEqual({
      title: 'Time for a conversation?',
      body: 'It’s been 8 days. Ray is ready when you are.',
    });
    expect(reminderText(null, 21).body).toBe('It’s been 3 weeks since you last practised.');
    expect(nudgeLine(3)).toBeNull();
    expect(nudgeLine(9)).toMatch(/9 days since your last conversation/);
    expect(nudgeLine(15)).toMatch(/2 weeks/);
  });
});
