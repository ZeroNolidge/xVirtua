import { useEffect, useState } from 'react';
import { useBluetoothMic } from '../lib/micChoice';

/**
 * A sound choice before the conversation starts, shown only when a Bluetooth
 * headset is connected. A web page cannot pick the phone's speaker over the
 * headset (phones offer no output picker), so "speaker" means: disconnect
 * Bluetooth, and the app waits until the headset is gone before Start lights
 * up. "Headset" keeps the earlier choice of talking into the phone's own mic.
 */
export type SoundChoiceValue = 'speaker' | 'headset';
const KEY = 'ps.soundChoice';

export function rememberedSoundChoice(): SoundChoiceValue {
  try {
    return localStorage.getItem(KEY) === 'headset' ? 'headset' : 'speaker';
  } catch {
    return 'speaker';
  }
}

export function SoundChoice({
  first = 'the patient',
  onBlocked,
}: {
  first: string | undefined;
  /** Start should wait: the resident chose the speaker but the headset is still connected. */
  onBlocked: (blocked: boolean) => void;
}) {
  const bt = useBluetoothMic();
  const [choice, setChoice] = useState<SoundChoiceValue>(rememberedSoundChoice);
  const [anyway, setAnyway] = useState(false);
  const android = /android/i.test(navigator.userAgent);
  const blocked = bt.present && choice === 'speaker' && !anyway;
  useEffect(() => onBlocked(blocked), [blocked, onBlocked]);

  function choose(v: SoundChoiceValue) {
    setChoice(v);
    setAnyway(false);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* the choice just doesn't carry over */
    }
  }

  if (!bt.present) return null;
  return (
    <fieldset className="bluetooth-note sound-choice">
      <legend>A Bluetooth headset is connected. Where should {first}’s voice go?</legend>
      <label className="check">
        <input
          type="radio"
          name="sound"
          checked={choice === 'speaker'}
          onChange={() => choose('speaker')}
        />
        <span>
          <strong>Phone speaker</strong> — the best sound. Turn Bluetooth off, or disconnect the
          headset, and this will clear.
        </span>
      </label>
      <label className="check">
        <input
          type="radio"
          name="sound"
          checked={choice === 'headset'}
          onChange={() => choose('headset')}
        />
        <span>
          <strong>Bluetooth headset</strong> — phone-call quality
          {android ? ' on Android' : ''}: narrower, sometimes choppy.
        </span>
      </label>
      {choice === 'speaker' && android && (
        <p className="small muted">
          Once {first} starts talking, press volume up if it’s quiet: a conversation uses the
          phone’s call volume, which is separate from the media volume.
        </p>
      )}
      {choice === 'speaker' && (
        <p className="small muted" role="status">
          {anyway ? (
            'Starting with the headset connected.'
          ) : (
            <>
              Still connected to the headset…{' '}
              <button
                type="button"
                className="btn btn-text btn-inline"
                onClick={() => setAnyway(true)}
              >
                Start anyway
              </button>
            </>
          )}
        </p>
      )}
      {choice === 'headset' && (
        <label className="check small">
          <input
            type="checkbox"
            checked={bt.phoneMic}
            onChange={(e) => bt.setPhoneMic(e.target.checked)}
          />
          <span>
            Talk into the phone instead: you listen on the headset, and the phone’s own mic picks
            you up.
          </span>
        </label>
      )}
    </fieldset>
  );
}
