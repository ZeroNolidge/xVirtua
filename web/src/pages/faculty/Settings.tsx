import { useEffect, useState } from 'react';
import { doc, onSnapshot, updateDoc } from 'firebase/firestore';
import {
  DEFAULT_REMINDERS,
  MAX_REMINDER_DAYS,
  LIVE_VOICES,
  MAX_CUSTOM_VOICES,
  VIDEO_CHARACTERS,
  type CustomLiveVoice,
  type PatientModel,
  type SpeechEagerness,
  type Program,
  type VoiceGroup,
  type VoiceMode,
} from '@plainspeak/shared';
import { Link } from 'react-router-dom';
import { db } from '../../lib/firebase';
import { useAuth } from '../../lib/auth';
import { MODEL_LABELS } from '../../lib/models';
import { VoiceSamples } from './VoiceSamples';
import { api, friendlyError } from '../../lib/api';
import { TAG_LABEL } from './voiceTags';

const VOICE_GROUPS: [VoiceGroup, string][] = [
  ['he', 'Patients who use he/him'],
  ['she', 'Patients who use she/her'],
  ['they', 'Patients who use they/them'],
];

export function Settings() {
  const { claims } = useAuth();
  const [program, setProgram] = useState<Program | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!claims) return;
    return onSnapshot(doc(db, 'programs', claims.programId), (s) =>
      setProgram(s.data() as Program),
    );
  }, [claims]);

  async function save(change: Partial<Program>) {
    if (!claims) return;
    setSaved(false);
    await updateDoc(doc(db, 'programs', claims.programId), change);
    setSaved(true);
  }

  if (!program) return null;
  return (
    <div className="card">
      <h2>Program settings</h2>
      <label className="field">
        <span>Patient model for residents</span>
        <select
          value={program.patientModel}
          onChange={(e) => void save({ patientModel: e.target.value as PatientModel })}
        >
          {Object.entries(MODEL_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Patient voice for residents</span>
        <select
          value={program.voiceMode ?? 'standard'}
          onChange={(e) => void save({ voiceMode: e.target.value as VoiceMode })}
        >
          <option value="standard">Standard (turn by turn)</option>
          <option value="live">GPT-Live (test: talks and listens at once)</option>
        </select>
      </label>
      <fieldset className="field">
        <legend>Practice reminders (push to residents who turned them on)</legend>
        <label className="field">
          <span>Remind after this many days without a conversation (0 turns reminders off)</span>
          <input
            type="number"
            min={0}
            max={MAX_REMINDER_DAYS}
            value={program.reminders?.afterDays ?? DEFAULT_REMINDERS.afterDays}
            onChange={(e) =>
              void save({
                reminders: {
                  ...DEFAULT_REMINDERS,
                  ...program.reminders,
                  afterDays: Math.max(
                    0,
                    Math.min(MAX_REMINDER_DAYS, Math.round(+e.target.value || 0)),
                  ),
                },
              })
            }
          />
        </label>
        <label className="field">
          <span>Then again every this many days</span>
          <input
            type="number"
            min={1}
            max={MAX_REMINDER_DAYS}
            value={program.reminders?.repeatDays ?? DEFAULT_REMINDERS.repeatDays}
            onChange={(e) =>
              void save({
                reminders: {
                  ...DEFAULT_REMINDERS,
                  ...program.reminders,
                  repeatDays: Math.max(
                    1,
                    Math.min(MAX_REMINDER_DAYS, Math.round(+e.target.value || 1)),
                  ),
                },
              })
            }
          />
        </label>
      </fieldset>
      <label className="check">
        <input
          type="checkbox"
          checked={program.captionsDefault ?? false}
          onChange={(e) => void save({ captionsDefault: e.target.checked })}
        />
        <span>
          Captions on by default during conversations (residents can still switch them on or off on
          their own phone)
        </span>
      </label>
      <fieldset className="field">
        <legend>Video avatar (test)</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={program.avatarOn ?? false}
            onChange={(e) => void save({ avatarOn: e.target.checked })}
          />
          <span>
            Show the patient as a lip-synced video face (Simli). Only the patient’s voice is sent to
            Simli, never the resident’s.
          </span>
        </label>
        {VOICE_GROUPS.map(([group, label]) => (
          <FaceField
            key={group}
            label={label}
            value={program.avatarFaces?.[group] ?? ''}
            onSave={(id) =>
              void save({
                avatarFaces: Object.fromEntries(
                  Object.entries({ ...program.avatarFaces, [group]: id }).filter(([, v]) => v),
                ),
              })
            }
          />
        ))}
        <p className="small">
          <Link to="/faculty/face-check">Face check</Link>: a one-minute test of a patient’s face
          and clips, recorded for review.
        </p>
        <p className="small">
          <strong>Ready-made video characters</strong> (their own faces and body language, nothing
          to set up):{' '}
          {Object.values(VIDEO_CHARACTERS)
            .map((c) => c.name)
            .join(', ')}
          . Other patients use the face above for their pronouns.
        </p>
        <p className="small muted">
          For the faces above, copy a face ID from your Simli dashboard (Faces). The Simli key is
          added by the developer as a GitHub secret, never here.
        </p>
      </fieldset>
      <label className="field">
        <span>How quickly the patient starts replying in a pause (live voice)</span>
        <select
          value={program.speechEagerness ?? 'medium'}
          onChange={(e) => void save({ speechEagerness: e.target.value as SpeechEagerness })}
        >
          <option value="low">Patient: waits longer, so residents can think mid-sentence</option>
          <option value="medium">Balanced (the default)</option>
          <option value="high">Quick: answers sooner, even after a short reply like “Okay”</option>
        </select>
      </label>
      <fieldset className="field">
        <legend>GPT-Live voices (each patient gets the one for their pronouns)</legend>
        {VOICE_GROUPS.map(([group, label]) => (
          <label key={group} className="field">
            <span>{label}</span>
            <select
              value={program.liveVoices?.[group] ?? program.liveVoice ?? 'marin'}
              onChange={(e) =>
                void save({
                  liveVoices: { ...program.liveVoices, [group]: e.target.value },
                })
              }
            >
              {LIVE_VOICES.map((v) => (
                <option key={v} value={v}>
                  {v}
                  {program.liveVoiceTags?.[v] ? ` (${TAG_LABEL[program.liveVoiceTags[v]!]})` : ''}
                </option>
              ))}
              {(program.customLiveVoices?.length ?? 0) > 0 && (
                <optgroup label="Designed voices">
                  {program.customLiveVoices!.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                      {v.tag ? ` (${TAG_LABEL[v.tag]})` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        ))}
      </fieldset>
      <DesignedVoices voices={program.customLiveVoices ?? []} />
      <section aria-labelledby="voice-samples-h">
        <h3 id="voice-samples-h">Hear the GPT-Live voices</h3>
        <VoiceSamples
          tags={program.liveVoiceTags ?? {}}
          onTag={(voice, tag) =>
            void save({ liveVoiceTags: { ...program.liveVoiceTags, [voice]: tag } })
          }
        />
      </section>
      {saved && <p className="ok small">Saved. New conversations use these settings.</p>}
      <p className="muted small">
        Audio kept {program.audioRetentionMonths} months · transcripts kept{' '}
        {program.transcriptRetentionMonths} months
      </p>
    </div>
  );
}

const FACE_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** A Simli face id, saved once it looks right (or cleared). */
function FaceField({
  label,
  value,
  onSave,
}: {
  label: string;
  value: string;
  onSave(id: string): void;
}) {
  const [draft, setDraft] = useState(value);
  const ok = !draft.trim() || FACE_ID.test(draft.trim());
  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={draft}
        placeholder="Simli face ID"
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const id = draft.trim();
          if (ok && id !== value) onSave(id);
        }}
      />
      {!ok && <span className="small error">That doesn’t look like a Simli face ID.</span>}
    </label>
  );
}

/**
 * Voices faculty designed in OpenAI's voice Playground (prompt-to-voice).
 * Only the id and the description are kept here; the app sends the id when
 * a conversation starts and repeats the description to the voice.
 */
function DesignedVoices({ voices }: { voices: CustomLiveVoice[] }) {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tag, setTag] = useState<'' | CustomLiveVoice['tag']>('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(next: CustomLiveVoice[]) {
    setBusy(true);
    setError(null);
    try {
      await api.setCustomLiveVoices({ voices: next });
      setId('');
      setName('');
      setDescription('');
      setTag('');
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="field">
      <legend>Designed voices (made in OpenAI’s voice Playground)</legend>
      <p className="muted small">
        On platform.openai.com → Audio → Voices, describe a voice (accent, age, feminine or
        masculine, pitch, pace, warmth; adults only, no real people) and save it. Paste its id
        (voice_…) and the same description here. It then appears in the voice pickers.
      </p>
      {voices.length > 0 && (
        <ul className="list">
          {voices.map((v) => (
            <li key={v.id}>
              <strong>{v.name}</strong>
              {v.tag ? ` (${TAG_LABEL[v.tag]})` : ''} <span className="muted small">{v.id}</span>
              <div className="small muted">{v.description}</div>
              <button
                type="button"
                className="btn btn-text btn-inline"
                disabled={busy}
                onClick={() => void save(voices.filter((x) => x.id !== v.id))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {voices.length < MAX_CUSTOM_VOICES && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save([
              ...voices,
              {
                id: id.trim(),
                name: name.trim(),
                description: description.trim(),
                ...(tag ? { tag } : {}),
              },
            ]);
          }}
        >
          <label className="field">
            <span>Voice id</span>
            <input
              value={id}
              placeholder="voice_…"
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => setId(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Name (as faculty will see it)</span>
            <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>The description you designed it with</span>
            <textarea
              rows={3}
              maxLength={2000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Sounds</span>
            <select value={tag ?? ''} onChange={(e) => setTag(e.target.value as typeof tag)}>
              <option value="">Not tagged</option>
              <option value="male">{TAG_LABEL.male}</option>
              <option value="female">{TAG_LABEL.female}</option>
              <option value="neutral">{TAG_LABEL.neutral}</option>
            </select>
          </label>
          <button
            className="btn btn-secondary"
            type="submit"
            disabled={
              busy ||
              !/^voice_[A-Za-z0-9_-]{1,80}$/.test(id.trim()) ||
              !name.trim() ||
              description.trim().length < 10
            }
          >
            Add voice
          </button>
        </form>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
