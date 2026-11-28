import { useEffect, useState } from 'react';
import type { UserDoc } from '@plainspeak/shared';
import { friendlyError } from '../lib/api';
import {
  disableReminders,
  enableReminders,
  reminderSupport,
  type ReminderSupport,
} from '../lib/reminders';

/**
 * Residents: practice reminders on this phone. A push when they've been
 * away a while (the program sets how long); nothing clinical in it.
 */
export function RemindersCard({ userDoc }: { userDoc: UserDoc | null }) {
  const [support, setSupport] = useState<ReminderSupport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSet, setJustSet] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void reminderSupport().then((s) => live && setSupport(s));
    return () => {
      live = false;
    };
  }, []);
  const on = justSet ?? userDoc?.reminders?.on ?? false;

  async function toggle(next: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (next) await enableReminders();
      else await disableReminders();
      setJustSet(next);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  if (support === 'no-key') return null;
  return (
    <div className="card">
      <h2>Practice reminders</h2>
      {support === 'ios-home-screen' ? (
        <p className="muted small">
          On an iPhone, reminders need the app on your Home Screen: tap Share, then “Add to Home
          Screen”, open PlainSpeak from there, and turn this on.
        </p>
      ) : support === 'no-push' ? (
        <p className="muted small">This browser can’t show reminders.</p>
      ) : (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={on}
              disabled={busy || support === null}
              onChange={(e) => void toggle(e.target.checked)}
            />
            <span>Remind me on this phone when it’s been a while since my last conversation</span>
          </label>
          <p className="muted small">
            A short note with a patient’s name, nothing else. Your program sets how long “a while”
            is.
          </p>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
