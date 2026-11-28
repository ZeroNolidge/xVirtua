/**
 * Practice reminders: a push to a resident's phone when they haven't
 * practised for a while. Faculty set the cadence per program; each resident
 * turns reminders on for their own phone. The message never carries anything
 * clinical: only a patient's first name and the days since they last practised.
 */
export interface ReminderSettings {
  /** Remind after this many days without a conversation; 0 means reminders are off for the program. */
  afterDays: number;
  /** Then again every this many days while they still haven't practised. */
  repeatDays: number;
}

export const DEFAULT_REMINDERS: ReminderSettings = { afterDays: 7, repeatDays: 7 };
export const MAX_REMINDER_DAYS = 60;

/** What a resident's own record holds (written by the server only). */
export interface UserReminders {
  on: boolean;
  /** Push tokens for their phones (one per browser that turned reminders on). */
  tokens: string[];
  /** When the last reminder went out (ISO), so they aren't nagged daily. */
  lastSentAt?: string | null;
}

const DAY = 24 * 3600 * 1000;

export const daysSince = (ms: number | null | undefined, now: number) =>
  ms == null ? null : Math.floor((now - ms) / DAY);

/**
 * Whether a reminder is due now. `lastPracticeAt` is their latest conversation
 * (or when they joined, if they never had one); `lastSentAt` the last reminder.
 */
export function reminderDue(
  args: {
    lastPracticeAt: number | null;
    lastSentAt: number | null;
    now: number;
  },
  settings: ReminderSettings = DEFAULT_REMINDERS,
): boolean {
  if (settings.afterDays <= 0) return false;
  const idle = daysSince(args.lastPracticeAt, args.now);
  if (idle === null || idle < settings.afterDays) return false;
  const sinceSent = daysSince(args.lastSentAt, args.now);
  return sinceSent === null || sinceSent >= Math.max(1, settings.repeatDays);
}

/** The words of the reminder: a patient's first name and how long it's been. */
export function reminderText(
  first: string | null,
  idleDays: number,
): { title: string; body: string } {
  const since =
    idleDays >= 14 ? `It’s been ${Math.floor(idleDays / 7)} weeks` : `It’s been ${idleDays} days`;
  return {
    title: 'Time for a conversation?',
    body: first
      ? `${since}. ${first} is ready when you are.`
      : `${since} since you last practised.`,
  };
}

/** The line on the Practice tab for a resident who has been away. */
export function nudgeLine(idleDays: number | null, settings: ReminderSettings = DEFAULT_REMINDERS) {
  if (idleDays === null || settings.afterDays <= 0 || idleDays < settings.afterDays) return null;
  return idleDays >= 14
    ? `It’s been ${Math.floor(idleDays / 7)} weeks since your last conversation. Pick a patient and pick it back up.`
    : `It’s been ${idleDays} days since your last conversation. Pick a patient and pick it back up.`;
}
