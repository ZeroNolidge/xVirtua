import { usePatientGain } from '../lib/loudness';

/** The patient's voice louder than the phone's call volume allows: ×1, ×2, ×3. */
export function VolumeBoost({ first = 'the patient' }: { first: string | undefined }) {
  const [gain, cycle] = usePatientGain();
  return (
    <button
      type="button"
      className="btn btn-text btn-inline"
      aria-label={`${first}’s volume: ×${gain}. Tap for the next level.`}
      title="Louder than the phone’s own volume allows"
      onClick={cycle}
    >
      Volume ×{gain}
    </button>
  );
}
