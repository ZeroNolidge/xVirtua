import { FieldValue, Timestamp, type Firestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { z } from 'zod';
import {
  DEFAULT_REMINDERS,
  reminderDue,
  reminderText,
  type ReminderSettings,
  type UserReminders,
} from '@plainspeak/shared';
import { parse, type Caller } from './lib/callable.js';

const input = z.object({
  on: z.boolean(),
  /** This phone's push token (needed to turn on; also removed when turning off). */
  token: z.string().min(20).max(4096).optional(),
});

/** A resident turns practice reminders on or off for this phone. */
export async function setReminders(
  db: Firestore,
  caller: Caller | null,
  data: unknown,
): Promise<{ on: boolean; phones: number }> {
  if (!caller) throw new HttpsError('unauthenticated', 'Please sign in.');
  const { on, token } = parse(input, data);
  if (on && !token) throw new HttpsError('invalid-argument', 'This phone has no push token yet.');
  const ref = db.doc(`users/${caller.uid}`);
  const before = ((await ref.get()).get('reminders') as UserReminders | undefined) ?? {
    on: false,
    tokens: [],
  };
  const tokens = on
    ? Array.from(new Set([...before.tokens, token!]))
    : before.tokens.filter((t) => t !== token);
  await ref.update({
    'reminders.on': on,
    'reminders.tokens': tokens,
    'reminders.updatedAt': FieldValue.serverTimestamp(),
  });
  return { on, phones: tokens.length };
}

export interface ReminderCandidate {
  uid: string;
  tokens: string[];
  lastPracticeAt: number | null;
  lastSentAt: number | null;
}

/** Who gets a reminder now (pure, for tests): those with phones and a due reminder. */
export function planReminders(
  people: ReminderCandidate[],
  settings: ReminderSettings,
  now: number,
): ReminderCandidate[] {
  return people.filter(
    (p) =>
      p.tokens.length > 0 &&
      reminderDue({ lastPracticeAt: p.lastPracticeAt, lastSentAt: p.lastSentAt, now }, settings),
  );
}

export interface PushMessage {
  title: string;
  body: string;
  /** Where the app opens from the notification. */
  link: string;
}

/** Sends one message to these tokens; returns the tokens that no longer work. */
export type PushSender = (tokens: string[], message: PushMessage) => Promise<{ invalid: string[] }>;

const ms = (v: unknown): number | null =>
  v instanceof Timestamp ? v.toMillis() : typeof v === 'string' ? Date.parse(v) || null : null;

/**
 * Daily: for every program with reminders on, every resident who turned them
 * on and has been quiet long enough gets one push naming a patient they
 * haven't finished with. Tokens the push service rejects are dropped.
 */
export async function sendPracticeReminders(
  db: Firestore,
  send: PushSender,
  now = Date.now(),
): Promise<{ sent: number; dropped: number }> {
  let sent = 0;
  let dropped = 0;
  const programs = await db.collection('programs').get();
  for (const program of programs.docs) {
    const settings: ReminderSettings = {
      ...DEFAULT_REMINDERS,
      ...((program.get('reminders') as Partial<ReminderSettings> | undefined) ?? {}),
    };
    if (settings.afterDays <= 0) continue;
    const people = await db
      .collection('users')
      .where('programId', '==', program.id)
      .where('reminders.on', '==', true)
      .get();
    if (people.empty) continue;
    const scenarios = await db
      .collection('scenarios')
      .where('programId', '==', program.id)
      .where('status', '==', 'active')
      .get();
    const patients = scenarios.docs.map((d) => ({
      id: d.id,
      first: String(d.get('patientName') ?? '').split(' ')[0] || null,
    }));

    const candidates: ReminderCandidate[] = [];
    const first = new Map<string, { id: string; first: string | null } | undefined>();
    for (const u of people.docs) {
      const r = u.get('reminders') as UserReminders;
      const last = await db
        .collection('sessions')
        .where('uid', '==', u.id)
        .orderBy('startedAt', 'desc')
        .limit(1)
        .get();
      const lastPracticeAt = ms(last.docs[0]?.get('startedAt')) ?? ms(u.get('createdAt'));
      candidates.push({
        uid: u.id,
        tokens: r.tokens ?? [],
        lastPracticeAt,
        lastSentAt: ms(r.lastSentAt),
      });
      // A patient they haven't finished with, else any.
      const done = (await db.doc(`userProgress/${u.id}`).get()).get('scenariosCompleted') as
        string[] | undefined;
      first.set(u.id, patients.find((p) => !done?.includes(p.id)) ?? patients[0]);
    }

    for (const p of planReminders(candidates, settings, now)) {
      const patient = first.get(p.uid);
      const idle = Math.floor((now - (p.lastPracticeAt ?? now)) / (24 * 3600 * 1000));
      const text = reminderText(patient?.first ?? null, idle);
      const { invalid } = await send(p.tokens, {
        ...text,
        link: patient ? `/scenario/${patient.id}` : '/',
      });
      const keep = p.tokens.filter((t) => !invalid.includes(t));
      dropped += invalid.length;
      if (keep.length) sent += 1;
      await db.doc(`users/${p.uid}`).update({
        'reminders.tokens': keep,
        'reminders.on': keep.length > 0,
        'reminders.lastSentAt': new Date(now).toISOString(),
      });
    }
  }
  return { sent, dropped };
}
