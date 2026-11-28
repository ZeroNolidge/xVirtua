import { DEFAULT_REMINDERS, type ReminderSettings } from '@plainspeak/shared';
import { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from './firebase';

const names = new Map<string, string>();

/** The program's display name ("IRMC"), from its document; the id until it loads. */
export function useProgramName(programId: string | undefined): string {
  const [name, setName] = useState(() => (programId && names.get(programId)) || programId || '');
  useEffect(() => {
    if (!programId) return;
    if (names.has(programId)) return setName(names.get(programId)!);
    let live = true;
    Promise.resolve()
      .then(() => getDoc(doc(db, 'programs', programId)))
      .then((s) => {
        const n = s.get('name');
        if (typeof n === 'string' && n.trim()) {
          names.set(programId, n.trim());
          if (live) setName(n.trim());
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [programId]);
  return name;
}

/** The program's practice-reminder cadence (the defaults until it loads or when unset). */
export function useReminderSettings(programId: string | undefined): ReminderSettings {
  const [settings, setSettings] = useState<ReminderSettings>(DEFAULT_REMINDERS);
  useEffect(() => {
    if (!programId) return;
    let live = true;
    Promise.resolve()
      .then(() => getDoc(doc(db, 'programs', programId)))
      .then((s) => {
        const r = s.get('reminders') as Partial<ReminderSettings> | undefined;
        if (live && r) setSettings({ ...DEFAULT_REMINDERS, ...r });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [programId]);
  return settings;
}
