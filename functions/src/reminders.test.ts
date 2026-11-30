import { describe, expect, it } from 'vitest';
import { planReminders } from './reminders.js';

const DAY = 24 * 3600 * 1000;
const now = Date.UTC(2026, 10, 28, 15);

describe('practice reminders: who gets one', () => {
  it('only residents with a phone registered and a reminder due', () => {
    const people = [
      { uid: 'quiet', tokens: ['t1'], lastPracticeAt: now - 10 * DAY, lastSentAt: null },
      { uid: 'active', tokens: ['t2'], lastPracticeAt: now - 2 * DAY, lastSentAt: null },
      { uid: 'no-phone', tokens: [], lastPracticeAt: now - 30 * DAY, lastSentAt: null },
      {
        uid: 'just-sent',
        tokens: ['t4'],
        lastPracticeAt: now - 30 * DAY,
        lastSentAt: now - 3 * DAY,
      },
      { uid: 'never', tokens: ['t5'], lastPracticeAt: null, lastSentAt: null },
    ];
    expect(planReminders(people, { afterDays: 7, repeatDays: 7 }, now).map((p) => p.uid)).toEqual([
      'quiet',
    ]);
    expect(planReminders(people, { afterDays: 0, repeatDays: 7 }, now)).toEqual([]);
  });
});
