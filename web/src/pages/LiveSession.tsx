import { useCallback, useEffect, useRef, useState } from 'react';
import { isBackchannel, isCutIn, type NonverbalCue } from '@plainspeak/shared';
import { friendlyError } from '../lib/api';
import { reportError } from '../lib/errorReport';
import { sessionApi, streamTurn, type TurnInput, type Utterance } from '../lib/session';
import { LiveVoiceCall, toneNote } from '../lib/liveVoice';
import { ECHO_WINDOW_MS, isEcho, LiveReply, MIC_EVIDENCE_MS } from '../lib/liveReply';
import { NO_MIC_NOTICE, rememberMicFailed, rememberMicOpened, useNoMic } from '../lib/micNotice';
import { SessionRecorder } from '../lib/recorder';
import { PlainWordSearch } from '../components/PlainWordSearch';
import { UploadRetry } from '../components/UploadRetry';
import { SavingCard } from '../components/SavingCard';
import { useRecordingUpload } from '../lib/useRecordingUpload';
import { useCallGuard, type PauseReason } from '../lib/useCallGuard';
import { Paused, StillThere } from '../components/PauseCards';
import {
  CaptionsOff,
  CaptionsToggle,
  MicLevel,
  StatusPill,
  type TurnState,
} from '../components/ConversationBits';
import { useCaptions } from '../lib/useCaptions';
import { FACE_WAIT_MS, useAvatar } from '../lib/useAvatar';
import { useBodyLanguage } from '../lib/useBodyLanguage';
import { AvatarStage } from '../components/AvatarStage';
import { SoundQuiet } from '../components/SoundQuiet';
import { VolumeBoost } from '../components/VolumeBoost';
import { GettingReady } from '../components/GettingReady';
import { SoundChoice } from '../components/SoundChoice';
import { bluetoothMicPresent, openMic } from '../lib/micChoice';
import { Transcript, type Bubble } from './Session';
import { nonverbalLine } from '../lib/voiceRenderer';

type Persona = { name: string; age: number; pronouns: string };
type Phase = 'ready' | 'connecting' | 'live' | 'paused' | 'ending';

/** How long GPT-Live gets to answer the call before we fall back to the standard voice. */
const START_TIMEOUT_MS = 12_000;
/** How long our server gets to set up the call (it may be waking up). */
const SERVER_TIMEOUT_MS = 30_000;
/** If the patient hasn't started his opening line after this long, suggest saying hello. */
const SLOW_START_MS = 10_000;

/** Events we handle; samples of any others are sent with the diagnostics. */
const KNOWN_EVENTS = new Set([
  'session.started',
  'session.delegation.created',
  'session.input_transcript.delta',
  'session.output_transcript.delta',
  'session.output_audio.delta',
  'session.closed',
  'error',
]);

/** Resident words this soon after a reply was asked for (before the patient speaks) finish that turn. */
const LATE_WORDS_MS = 2500;
/**
 * The resident said something short ("Exactly.") and GPT-Live is still
 * waiting for more: after this much quiet, a little silence tells it the
 * turn is over (it waited 20 s once). Repeated at the same interval.
 */
const STALL_MS = 3000;
/** The resident is done once no new words (and no mic sound) for this long... */
/** A self-reply is done after this much quiet (he often pauses mid-thought). */
const SELF_DONE_MS = 1600;
/** He went on within this long, with nothing from the resident: same answer. */
const CONTINUE_MS = 8000;
const SETTLE_QUIET_MS = 700;
/** ...or after this long at most. */
const SETTLE_MAX_MS = 2500;
/** If GPT-Live asks before any words have come in, wait this long for them. */
const SETTLE_EMPTY_MS = 1500;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The resident's mic must stay loud this long while the patient talks before he is turned down. */
const MIC_TALK_MS = 150;
/**
 * A Bluetooth headset's mic (the phone-call profile) picks up the patient's
 * own voice and room noise, which read as the resident talking and turned
 * the patient down over and over ("the volume keeps dropping"). With one in
 * use, the mic has to sound like talking for longer, and the patient is only
 * turned down a little.
 */
const BT_MIC_TALK_MS = 450;
const BT_DUCK_LEVEL = 0.45;
/** If no words from the resident arrive this long after turning the patient down, it wasn't them. */
const DUCK_CONFIRM_MS = 1500;
/**
 * After a cut-off, GPT-Live may keep saying the rest of the old line. The
 * patient stays muted until it has stopped (no voice and no new words for
 * this long), or his next line starts...
 */
const RESUME_QUIET_MS = 1200;
/** ...or this long at most. */
const MAX_MUTE_MS = 15_000;
/** No transcript of the patient's speech this long after his line went out: show the line itself. */
const NO_TRANSCRIPT_MS = 4000;
/** His words are arriving but no sound has played for this long: warn. */
// Long enough that a late reply (the voice has arrived 4 s after its words) isn't called silence.
const NO_SOUND_MS = 6500;

export interface LiveConversationProps {
  sessionId: string;
  persona: Persona;
  opening?: Utterance;
  resumeFrom?: Bubble[];
  /** Live voice failed or was switched off: carry on with the standard voice. */
  onFallback(reason: string, bubbles: Bubble[] | null): void;
  /** Date.now() when the conversation started (for the time limit). */
  startedAtMs?: number;
}

/**
 * GPT-Live test mode: one open call where the patient listens and talks at
 * the same time, like a real conversation. GPT-Live decides when the
 * resident has finished and asks us for each reply; Claude still writes every
 * word the patient says, and everything is saved and scored the same way.
 */
export function LiveConversation({
  sessionId,
  persona,
  opening,
  resumeFrom,
  onFallback,
  startedAtMs,
}: LiveConversationProps) {
  const first = persona.name.split(' ')[0];
  const [noMic] = useNoMic();
  const upload = useRecordingUpload(sessionId);
  const [phase, setPhase] = useState<Phase>('ready');
  const [bubbles, setBubblesState] = useState<Bubble[]>(resumeFrom ?? []);
  const bubblesRef = useRef<Bubble[]>(resumeFrom ?? []);
  const [heard, setHeard] = useState('');
  const [thinking, setThinking] = useState(false);
  /** Waiting for the patient's opening line (the call is up, nothing said yet). */
  const [openingWait, setOpeningWait] = useState(false);
  const [slowStart, setSlowStart] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The resident chose the phone speaker but a Bluetooth headset is still connected. */
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [pauseReason, setPauseReason] = useState<PauseReason>('hidden');
  const [startMs] = useState(() => startedAtMs ?? Date.now());
  /** The opening line has been handed to GPT-Live (not again after a pause). */
  const openingSent = useRef(false);
  /** We've told them we can't play his voice. */
  const soundWarned = useRef(false);
  const guard = useCallGuard({
    active: phase === 'live',
    startedAtMs: startMs,
    onPause: (why) => void pause(why),
    onWarn: (n) => setNotice(`${n} minutes left in this conversation.`),
    onTimeUp: () => {
      setNotice('Time’s up for this conversation, so we ended it.');
      void finish(true);
    },
  });

  const call = useRef<LiveVoiceCall | null>(null);
  const readMic = useCallback(() => call.current?.micLevel ?? 0, []);
  const [captions, toggleCaptions] = useCaptions();
  const {
    stage: faceStage,
    ready: faceReady,
    start: startFace,
    stop: stopFace,
    enabled: faceEnabled,
    everReady: faceEverReady,
    restart: restartFace,
    video: faceVideo,
    nextVideo: faceNextVideo,
    prepare: prepareFace,
    commit: commitFace,
    instance: faceInstance,
  } = useAvatar(sessionId);
  // His body language: clips over the live face while he isn't talking.
  const body = useBodyLanguage(persona.name, faceStage, {
    enabled: faceEnabled,
    ready: faceReady,
    restart: (m) => restartFace(m),
    video: faceVideo,
    nextVideo: faceNextVideo,
    prepare: prepareFace,
    commit: commitFace,
  });
  const bodyRef = useRef(body);
  useEffect(() => {
    bodyRef.current = body;
  });
  // A clip gives way to his live face as soon as he talks.
  useEffect(() => {
    bodyRef.current.setSpeaking(speaking);
  }, [speaking]);
  // The face is up (again, after switching to his relaxed face): it gets the
  // patient's voice and plays it in step. Gone: our own player plays it.
  useEffect(() => {
    const c = call.current;
    const a = faceInstance();
    if (!faceReady || !a || !c) return void c?.setOutput(null);
    const feed = (t: MediaStreamTrack) => a.feedTrack(t);
    if (c.remoteTrack) feed(c.remoteTrack);
    c.onRemoteTrack = feed;
    c.setOutput(a);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faceReady]);
  const mic = useRef<MediaStream | null>(null);
  const recorder = useRef<SessionRecorder | null>(null);
  const started = useRef(false);
  const ended = useRef(false);
  /** What the resident said since the last reply was asked for. */
  const heardBuf = useRef('');
  const heardAt = useRef(0);
  /** When GPT-Live was last nudged to answer a short turn it was sitting on. */
  const stallNudgedAt = useRef(0);
  /** Words heard while the patient was talking (or just after) that may be his own echo. */
  const suspect = useRef<string[]>([]);
  /** The patient's current reply, and the one before it (for echo checks). */
  const reply = useRef<LiveReply | null>(null);
  const prevSpoken = useRef('');
  const muteTimer = useRef<number | null>(null);
  /** When the patient was turned down because the resident's mic got loud (0: not). */
  const duckedAt = useRef(0);
  /** A Bluetooth headset's mic is in use (checked when the mic opens). */
  const btMic = useRef(false);
  const inFlight = useRef<Promise<void>>(Promise.resolve());
  /** Saves still on their way to the server; End waits for them. */
  const saves = useRef<Promise<unknown>[]>([]);
  const lastWaitMs = useRef<number | null>(null);
  const totalWaitMs = useRef(0);
  const delegationOf = useRef<string | null>(null);
  /** A reply is being fetched from Claude (GPT-Live asked for it). */
  const answering = useRef(false);
  const selfReplies = useRef(0);
  /** Which events GPT-Live sent, for diagnostics. */
  const census = useRef<{ counts: Record<string, number>; samples: string[] }>({
    counts: {},
    samples: [],
  });
  const bottom = useRef<HTMLDivElement>(null);

  const setBubbles = (f: (b: Bubble[]) => Bubble[]) => {
    bubblesRef.current = f(bubblesRef.current);
    setBubblesState(bubblesRef.current);
  };
  const setBubbleText = (key: string, text: string) =>
    setBubbles((b) => b.map((x) => (x.key === key ? { ...x, text } : x)));

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [bubbles, heard, thinking, phase]);

  /** Shows (or updates) the patient's bubble for this reply. */
  function showPatient(r: LiveReply, text: string) {
    if (r.idx === null && !r.key) return;
    const key = r.key ?? `t${r.idx}`;
    r.shown = text;
    setBubbles((b) =>
      b.some((x) => x.key === key)
        ? b.map((x) => (x.key === key ? { ...x, text } : x))
        : [...b, { key, who: 'patient', text, nonverbal: r.nonverbal }],
    );
  }

  /**
   * GPT-Live answered the resident itself (it never asked us for the line).
   * Saves the exchange so the conversation is complete for scoring.
   */
  function saveSelfReply(r: LiveReply) {
    if (r.saved) return;
    r.saved = true;
    const resident = r.residentText.trim();
    const patient = (r.cut !== null ? (r.cut ? `${r.cut} —` : '') : r.spoken).trim();
    // A later part of the same answer (he paused, then went on): update his turn.
    if (r.exchange) {
      const spoken = r.spoken;
      saves.current.push(
        r.exchange
          .then(() =>
            r.idx === null ? undefined : sessionApi.saveHeard({ sessionId, idx: r.idx, spoken }),
          )
          .catch((e: unknown) => reportError('live.selfReply', e)),
      );
      return;
    }
    if (!resident) return;
    r.exchange = sessionApi
      .saveLiveExchange({ sessionId, resident, patient })
      .then(({ data }) => {
        r.idx = data.patientIdx;
        // The patient's mood follows the conversation (the face changes once they're quiet).
        if (data.mood) bodyRef.current.moveTo(data.mood);
        else if (data.atEase) bodyRef.current.relax();
        // Claude's private note steers the patient's next reply (never spoken).
        if (data.note)
          call.current?.note(
            null,
            `Director note for your next reply (private; never say it aloud): ${data.note}`,
          );
      })
      .catch((e: unknown) => reportError('live.selfReply', e));
    saves.current.push(r.exchange);
  }

  /**
   * A self-reply turned out to be a real answer: close the resident's turn
   * (their bubble goes before the patient's) and count it.
   */
  function commitSelfReply(r: LiveReply) {
    if (r.committed) return;
    r.committed = true;
    selfReplies.current++;
    const text = heardBuf.current.trim();
    heardBuf.current = '';
    setHeard('');
    r.residentText = text;
    if (text) setBubbles((b) => [...b, { key: `r${Date.now()}`, who: 'resident', text }]);
  }

  /** The resident has said something real since the patient's last words. */
  function residentSpokeSince() {
    const t = heardBuf.current.trim();
    return !!t && !isBackchannel(t);
  }

  /** Words GPT-Live is speaking while we didn't ask: it's answering on its own. */
  function onSpoken(delta: string, startMs?: number) {
    guard.activity();
    const cur = reply.current;
    // Still the tail of a line the resident cut off (muted on our side): not a new reply.
    if (cur?.cut != null && muteTimer.current !== null) return void cur.add(delta, startMs);
    // A line that never got spoken (no words for a while) is over too.
    const stale =
      !!cur &&
      !cur.pieces.length &&
      cur.sentAt !== null &&
      performance.now() - cur.sentAt > NO_TRANSCRIPT_MS;
    // He paused mid-answer and went on, and the resident said nothing in
    // between: it's the same answer (one bubble, one turn), not a new one.
    if (
      !answering.current &&
      cur?.selfReply &&
      cur.committed &&
      cur.cut === null &&
      cur.saved &&
      !residentSpokeSince() &&
      performance.now() - cur.lastPieceAt < CONTINUE_MS
    ) {
      cur.saved = false;
      cur.add(/^\s/.test(delta) ? delta : ` ${delta}`, startMs);
      return;
    }
    if (!answering.current && (!cur || cur.finished || stale)) {
      // GPT-Live is answering on its own. The resident's turn only closes once
      // this is more than a listening sound ("mm-hm", "okay"); see commitSelfReply.
      if (cur) prevSpoken.current = cur.cut ?? cur.spoken;
      const r = new LiveReply(null, null);
      r.selfReply = true;
      r.key = `s${Date.now()}`;
      reply.current = r;
    }
    reply.current!.add(delta, startMs);
  }

  /** Saves what was actually said, right away (survives a reload or an immediate End). */
  function save(r: LiveReply) {
    if (r.selfReply) return void saveSelfReply(r);
    if (r.idx === null) return;
    const jobs: Parameters<typeof sessionApi.saveHeard>[0][] = [];
    if (!r.saved && (r.cut !== null || r.spoken)) {
      r.saved = true;
      jobs.push({
        sessionId,
        idx: r.idx,
        ...(r.cut !== null ? { cutOff: { heard: r.cut } } : { spoken: r.spoken }),
      });
    }
    if (r.late && !r.lateSaved) {
      r.lateSaved = true;
      jobs.push({ sessionId, idx: r.idx, residentAppend: r.late.trim() });
    }
    for (const j of jobs) {
      saves.current.push(
        sessionApi.saveHeard(j).catch((e: unknown) => reportError('live.saveHeard', e)),
      );
    }
  }

  // Watches the patient's voice: talking or not, turning him down when the
  // resident starts over him (from the mic's sound alone; the words a second
  // later confirm it), and saving what he said once he's done.
  useEffect(() => {
    if (phase !== 'live') return;
    let tick = 0;
    const t = window.setInterval(() => {
      const c = call.current;
      if (!c) return;
      const now = performance.now();
      const audible = c.patientAudible();
      if (++tick % 3 === 0) setSpeaking(c.patientAudible(250));
      const r = reply.current;
      // Words heard, nothing being answered, everyone quiet for a while:
      // GPT-Live is waiting for more. Nudge it to take the turn.
      if (
        heardBuf.current.trim() &&
        !answering.current &&
        (!r || r.finished) &&
        !audible &&
        now - heardAt.current > STALL_MS &&
        now - c.lastMicLoudAt > STALL_MS &&
        now - stallNudgedAt.current > STALL_MS
      ) {
        stallNudgedAt.current = now;
        census.current.counts['app.stallNudge'] =
          (census.current.counts['app.stallNudge'] ?? 0) + 1;
        c.nudge();
      }
      if (r && r.firstAudibleAt === null && audible && r.pieces.length) {
        r.firstAudibleAt = now;
        setThinking(false);
        setOpeningWait(false);
        setSlowStart(false);
        if (soundWarned.current) setNotice((n) => (n?.startsWith('Can’t hear') ? null : n));
      }
      // His words appear as he says them, not before.
      if (r && (r.idx !== null || r.key) && r.cut === null && !r.saved) {
        let text = r.heardSoFar(now);
        if (!r.pieces.length && r.sentAt !== null && now - r.sentAt > NO_TRANSCRIPT_MS) {
          text = r.planned;
          setThinking(false);
        }
        if (r.selfReply && !r.committed) {
          // "Mm-hm" while the resident talks is listening, not a reply.
          if (text && !isBackchannel(text)) commitSelfReply(r);
        }
        if (text && text !== r.shown && (!r.selfReply || r.committed)) showPatient(r, text);
      }
      // He's talking (his words are arriving) but no sound reaches this phone:
      // usually the sound went to a Bluetooth device, or the volume is off.
      // Only when the meter is measuring: a suspended one hears nothing either way.
      if (
        r &&
        r.firstAudibleAt === null &&
        r.firstPieceAt !== null &&
        now - r.firstPieceAt > NO_SOUND_MS &&
        (c.meterRunning?.() ?? true)
      ) {
        setThinking(false);
        setOpeningWait(false);
        if (!soundWarned.current) {
          soundWarned.current = true;
          setNotice(
            `Can’t hear ${first}? ${first}’s voice isn’t playing on this phone. Check the volume, and turn off Bluetooth (a car or headset may be taking the sound).`,
          );
          reportError(
            'live.noSound',
            new Error(
              `Patient words arrived but no sound played: ${c.describe?.() ?? ''}; ${
                faceInstance()?.describe() ?? 'no avatar'
              }`,
            ),
          );
        }
      }
      // Done talking: what he said out loud becomes the saved line.
      if (
        r &&
        (r.idx !== null || r.selfReply) &&
        !r.saved &&
        r.cut === null &&
        r.pieces.length &&
        now - r.lastPieceAt > (r.selfReply ? SELF_DONE_MS : 900) &&
        !c.patientAudible(800)
      ) {
        if (r.selfReply && !r.committed && isBackchannel(r.spoken)) {
          // Only a listening sound: nothing to save, the resident's turn goes on.
          r.saved = true;
        } else {
          if (r.selfReply) commitSelfReply(r);
          save(r);
          showPatient(r, r.spoken);
          // He's done talking: his body language follows what he just said.
          const fromWords = bodyRef.current.cueFor(r.spoken);
          void bodyRef.current.cue([
            ...(r.nonverbal as NonverbalCue[]),
            ...(fromWords ? [fromWords] : []),
          ]);
        }
      }
      // Words held as possible echo that never turned out to be the resident.
      if (suspect.current.length && !audible && now - c.lastSoundAt > ECHO_WINDOW_MS)
        suspect.current = [];
      if (r?.cut != null) return;
      if (
        !duckedAt.current &&
        audible &&
        c.micLoudFor() >= (btMic.current ? BT_MIC_TALK_MS : MIC_TALK_MS)
      ) {
        duckedAt.current = now;
        c.duckLevel = btMic.current ? BT_DUCK_LEVEL : 0.08;
        c.duckPatient(true);
      } else if (duckedAt.current && now - duckedAt.current > DUCK_CONFIRM_MS) {
        duckedAt.current = 0;
        c.duckPatient(false);
      }
    }, 50);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  function release() {
    call.current?.hangUp();
    call.current = null;
    mic.current?.getTracks().forEach((t) => t.stop());
    mic.current = null;
    if (muteTimer.current) window.clearTimeout(muteTimer.current);
  }

  function fallBack(reason: string) {
    if (ended.current) return;
    ended.current = true;
    void recorder.current?.stop().catch(() => undefined);
    release();
    const said = bubblesRef.current;
    onFallback(reason, said.length > (opening ? 1 : 0) || resumeFrom ? said : null);
  }

  /** The resident is talking over the patient: silence him on our side until GPT-Live stops. */
  function cutPatientOff() {
    const c = call.current;
    const r = reply.current;
    if (!c || !r || r.cut !== null) return;
    const heardText = r.cutOff();
    c.truncate(delegationOf.current, r.cutAtMs ?? 0);
    c.note(
      delegationOf.current,
      'The doctor just started talking over you. Stop speaking now and listen. Do not finish or come back to this line.',
    );
    duckedAt.current = 0;
    c.mutePatient(true);
    if (r.idx !== null || r.selfReply) {
      showPatient(r, heardText ? `${heardText} —` : '—');
      save(r);
    }
    const mutedAt = performance.now();
    const check = () => {
      const now = performance.now();
      // Done with the old line: no voice and no new words for a while.
      const oldDone = !c.patientAudible(RESUME_QUIET_MS) && now - r.lastPieceAt > RESUME_QUIET_MS;
      // Or his next line has started.
      const next = reply.current;
      const nextStarted = next !== r && !!next?.pieces.length;
      if (oldDone || nextStarted || now - mutedAt > MAX_MUTE_MS) {
        c.mutePatient(false);
        muteTimer.current = null;
        return;
      }
      muteTimer.current = window.setTimeout(check, 150);
    };
    muteTimer.current = window.setTimeout(check, 150);
  }

  function onHeard(delta: string) {
    guard.activity();
    const c = call.current;
    if (!c) return;
    setOpeningWait(false);
    const now = performance.now();
    const r = reply.current;
    // Late words: the reply was already asked for but the patient hasn't
    // started. They finish the resident's last turn, not the next one.
    if (
      r &&
      r.residentKey &&
      r.firstAudibleAt === null &&
      !c.patientAudible() &&
      now - r.takenAt < LATE_WORDS_MS
    ) {
      r.late += delta;
      const key = r.residentKey;
      const base = bubblesRef.current.find((b) => b.key === key)?.text ?? '';
      setBubbleText(key, `${base} ${delta}`.replace(/\s+/g, ' ').trim());
      save(r);
      return;
    }
    // While the patient talks, and just after, mic input may be his own echo:
    // it only counts once it's clearly the resident (new words, and the mic was loud).
    // Talking on through the patient's "mm-hm" is just the resident carrying on.
    if (r?.selfReply && !r.committed && isBackchannel(r.spoken || 'mm')) {
      if (!isEcho(delta, `${r.spoken} ${prevSpoken.current}`)) {
        heardBuf.current += delta;
        heardAt.current = now;
        setHeard(heardBuf.current.trim());
      }
      return;
    }
    const inEcho = c.patientAudible() || now - c.lastSoundAt < ECHO_WINDOW_MS;
    if (inEcho && r?.cut == null) {
      suspect.current.push(delta);
      const his = `${r?.spoken ?? ''} ${prevSpoken.current}`;
      // "Mm-hm" or "right" while he talks is listening, not cutting in.
      const theirs =
        isCutIn(suspect.current.join(''), his) &&
        (!!duckedAt.current || now - c.lastMicLoudAt < MIC_EVIDENCE_MS);
      if (!theirs) return;
      // Keep the resident's words; drop pieces that were only his echo.
      delta = suspect.current.filter((x) => !isEcho(x, his)).join('');
      suspect.current = [];
      heardBuf.current += delta;
      heardAt.current = now;
      setHeard(heardBuf.current.trim());
      if (c.patientAudible()) cutPatientOff();
      return;
    }
    heardBuf.current += delta;
    heardAt.current = now;
    setHeard(heardBuf.current.trim());
  }

  /** Waits for the resident's last words to come in (GPT-Live's transcript lags the voice). */
  async function settle() {
    const c = call.current;
    const start = performance.now();
    for (;;) {
      const now = performance.now();
      const quietFor = now - Math.max(heardAt.current, c?.lastMicLoudAt ?? 0);
      if (heardBuf.current.trim() && quietFor >= SETTLE_QUIET_MS) return;
      if (now - start > (heardBuf.current.trim() ? SETTLE_MAX_MS : SETTLE_EMPTY_MS)) return;
      await new Promise((res) => setTimeout(res, 50));
    }
  }

  async function answer(delegationId: string) {
    answering.current = true;
    try {
      await answerInner(delegationId);
    } finally {
      answering.current = false;
    }
  }

  async function answerInner(delegationId: string) {
    const c = call.current;
    if (!c || ended.current) return;
    const askedAt = performance.now();
    await settle();
    const text = heardBuf.current.trim();
    heardBuf.current = '';
    setHeard('');
    if (!text) {
      c.note(delegationId, 'The doctor has not said anything new. Do not reply; keep listening.');
      return;
    }
    const residentKey = `r${Date.now()}`;
    setBubbles((b) => [...b, { key: residentKey, who: 'resident', text }]);
    // The previous reply: tell the server what was really said, if not saved yet.
    const prev = reply.current;
    const prevUnsaved = prev && !prev.saved && prev.idx !== null;
    if (prev) {
      prev.saved = true;
      prevSpoken.current = prev.cut ?? prev.spoken;
    }
    const input: TurnInput = {
      sessionId,
      text,
      source: 'voice',
      live: true,
      ...(prevUnsaved && prev.cut === null && prev.spoken ? { prevSpoken: prev.spoken } : {}),
      ...(prevUnsaved && prev.cut !== null ? { prevInterrupted: { heard: prev.cut } } : {}),
      ...(lastWaitMs.current != null ? { prevAppWaitMs: lastWaitMs.current } : {}),
    };
    const r = new LiveReply(null, residentKey);
    const wasCut = prev?.cut != null;
    reply.current = r;
    delegationOf.current = delegationId;
    lastWaitMs.current = null;
    setThinking(true);
    try {
      // The whole line goes to GPT-Live at once: lines sent in pieces were
      // sometimes cut short (a later piece arriving while it was talking).
      const result = await streamTurn(input, () => undefined);
      const u = result.patient;
      r.idx = u.idx;
      r.planned = u.text;
      r.nonverbal = u.nonverbal;
      lastWaitMs.current = Math.round(performance.now() - askedAt);
      totalWaitMs.current += lastWaitMs.current;
      if (wasCut)
        c.note(
          delegationId,
          'You were cut off earlier. Never finish or repeat that line. Say only this new line.',
        );
      c.say(delegationId, toneNote(u.delivery) + u.text);
      r.sentAt = performance.now();
      // Cut off (or late words) before the server answered: save now.
      if (r.cut !== null) showPatient(r, r.cut ? `${r.cut} —` : '—');
      save(r);
    } catch (e) {
      reportError('live.turn', e);
      setNotice(friendlyError(e));
      c.say(delegationId, 'Sorry, what was that?');
      setThinking(false);
    }
  }

  async function begin() {
    // The video face (if on) starts inside this tap, alongside the call.
    const facing = startFace(body.mood() ?? body.startMood ?? undefined);
    setPhase('connecting');
    setNotice(null);
    started.current = false;
    // Events from an earlier call (before a pause) don't count.
    const mine = (): boolean => call.current === c && !ended.current;
    const c: LiveVoiceCall = new LiveVoiceCall({
      onStarted: () => {
        if (started.current || !mine()) return;
        started.current = true;
        setPhase('live');
        if (!openingSent.current)
          window.setTimeout(() => !ended.current && reportCensus('first 30s'), 30_000);
        if (opening && !openingSent.current) {
          openingSent.current = true;
          setThinking(true);
          setOpeningWait(true);
          // Hold his first words until his face is up (or has failed), so the
          // voice and the face start together; a slow face joins later.
          void Promise.race([
            facing,
            new Promise<null>((r) => setTimeout(() => r(null), FACE_WAIT_MS)),
          ]).then(() => {
            if (!mine()) return;
            const r = new LiveReply(0, null);
            r.planned = opening.text;
            r.nonverbal = opening.nonverbal;
            reply.current = r;
            delegationOf.current = null;
            c.say(null, toneNote(opening.delivery) + opening.text);
            c.nudge();
            r.sentAt = performance.now();
            window.setTimeout(() => {
              if (!r.firstAudibleAt) setSlowStart(true);
            }, SLOW_START_MS);
          });
        } else if (bubblesRef.current.length) {
          const recent = bubblesRef.current
            .slice(-8)
            .map((b) => `${b.who === 'patient' ? first : 'Doctor'}: ${b.text}`)
            .join('\n');
          c.note(
            null,
            `This visit is picking up after a break. So far:\n${recent}\nWait for the doctor to speak.`,
          );
        }
      },
      onDelegation: (id) => {
        if (!mine()) return;
        inFlight.current = inFlight.current.then(() => answer(id)).catch(() => undefined);
      },
      onHeard: (d) => mine() && onHeard(d),
      onSpoken: (d, ms) => mine() && onSpoken(d, ms),
      onEvent: (type, ev) => {
        const n = (census.current.counts[type] ?? 0) + 1;
        census.current.counts[type] = n;
        // Errors are kept too: a hushed one (a best-effort nudge) is otherwise never seen.
        if ((!KNOWN_EVENTS.has(type) || type === 'error') && n <= 2)
          census.current.samples.push(JSON.stringify(ev).slice(0, type === 'error' ? 900 : 300));
      },
      onError: (m) => {
        if (!mine()) return;
        reportError('live.call', new Error(m));
        if (!started.current)
          fallBack('The live voice couldn’t connect, so this uses the standard voice.');
        else setNotice(m);
      },
      onLost: () => {
        if (!mine()) return;
        reportError('live.call', new Error('Live voice connection lost.'));
        fallBack('The live voice connection dropped, so this continues with the standard voice.');
      },
      onClosed: () => {
        if (mine())
          fallBack('The live voice call ended, so this continues with the standard voice.');
      },
    });
    call.current = c;
    c.unlockAudio(); // inside the tap (iOS)
    void facing.then((a) => {
      if (!a || !mine()) return;
      // Simli gets the patient's voice and plays it in step with the face.
      const feed = (t: MediaStreamTrack) => a.feedTrack(t);
      if (c.remoteTrack) feed(c.remoteTrack);
      c.onRemoteTrack = feed;
      c.setOutput(a);
    });

    let stream: MediaStream;
    try {
      stream = await openMic();
      btMic.current = await bluetoothMicPresent().catch(() => false);
    } catch {
      rememberMicFailed();
      return fallBack(NO_MIC_NOTICE);
    }
    // They left (or ended) while we waited for the mic: never leave it on.
    if (!mine()) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    mic.current = stream;
    rememberMicOpened();
    if (recorder.current) recorder.current.resume(stream);
    else {
      recorder.current = new SessionRecorder(stream);
      void recorder.current.start();
    }
    const tooSlow = () => {
      if (started.current || !mine()) return;
      // Nothing else records a start that never came: say what state the call was in.
      reportError(
        'live.timeout',
        new Error(
          `GPT-Live never started: ${c.describe?.() ?? ''}; events ${JSON.stringify(census.current.counts)}; ${
            faceInstance()?.describe() ?? 'no avatar'
          }`,
        ),
      );
      fallBack('The live voice didn’t answer in time, so this uses the standard voice.');
    };
    // Our server can take a while to wake up, so it gets its own, longer limit.
    window.setTimeout(tooSlow, SERVER_TIMEOUT_MS);
    try {
      await c.start(stream, async (sdp) => {
        const { data } = await sessionApi.startLiveCall({ sessionId, sdp });
        return data.sdp;
      });
      if (!mine()) return c.hangUp();
      // Then GPT-Live itself has START_TIMEOUT_MS to start talking.
      window.setTimeout(tooSlow, START_TIMEOUT_MS);
    } catch (e) {
      if (!mine()) return c.hangUp();
      // Include OpenAI's reason (status and message) so the cause shows up in diagnostics.
      const details = (e as { details?: unknown }).details;
      reportError(
        'live.start',
        details ? new Error(`${(e as Error).message} ${JSON.stringify(details)}`) : e,
      );
      fallBack('The live voice isn’t available right now, so this uses the standard voice.');
    }
  }

  /** Tells us which events GPT-Live sent and how often it answered on its own. */
  function reportCensus(when: string) {
    const { counts, samples } = census.current;
    const e = new Error(
      `GPT-Live events (${when}): ${selfReplies.current} self-replies; ${JSON.stringify(counts)}`.slice(
        0,
        500,
      ),
    );
    e.stack = samples.join('\n').slice(0, 2000);
    reportError('live.events', e);
  }

  /** Saves whatever the patient said so far, and waits (briefly) for every save. */
  async function flushSaves() {
    await Promise.race([inFlight.current, wait(3000)]);
    const r = reply.current;
    if (r) save(r);
    await Promise.race([Promise.allSettled(saves.current), wait(4000)]);
  }

  /**
   * Nobody's using the call (app hidden, or quiet): save, then turn the mic
   * and the voice connection off. "Continue" starts a fresh call.
   */
  async function pause(why: PauseReason) {
    if (ended.current || !call.current) return;
    setPauseReason(why);
    setPhase('paused');
    setThinking(false);
    setSpeaking(false);
    setOpeningWait(false);
    setSlowStart(false);
    const c = call.current;
    call.current = null;
    stopFace();
    recorder.current?.pause();
    mic.current?.getTracks().forEach((t) => t.stop());
    mic.current = null;
    if (muteTimer.current) window.clearTimeout(muteTimer.current);
    void c.close().catch(() => c.hangUp());
    await flushSaves();
    const r = reply.current;
    if (r?.selfReply && r.committed && !r.cut) r.saved = true;
    reply.current = null;
    heardBuf.current = '';
    setHeard('');
  }

  async function finish(skipConfirm = false) {
    if (!skipConfirm && !window.confirm('End and get feedback?')) return;
    if (ended.current) return;
    ended.current = true;
    stopFace();
    setPhase('ending');
    setSaving('Saving the conversation…');
    await flushSaves();
    reportCensus('end');
    await call.current?.close().catch(() => undefined);
    release();
    try {
      const bodyStats = bodyRef.current.stats();
      const avatarStats = faceEverReady ? await faceInstance()?.qualitySummary() : undefined;
      await sessionApi.end({
        sessionId,
        appWaitSec: Math.round(totalWaitMs.current / 1000),
        ...(bodyStats ? { bodyStats } : {}),
        ...(avatarStats ? { avatarStats } : {}),
      });
    } catch (e) {
      console.warn('end failed', e);
    }
    const blob = await recorder.current?.stop().catch(() => null);
    setSaving('Saving your recording…');
    await upload.save(blob, recorder.current?.ext ?? 'webm');
  }

  useEffect(
    () => () => {
      ended.current = true;
      call.current?.hangUp();
      mic.current?.getTracks().forEach((t) => t.stop());
      // Left without ending: close the recorder's audio too.
      void recorder.current?.stop().catch(() => undefined);
    },
    [],
  );

  const status: Record<Phase, string> = {
    ready: 'Ready when you are',
    connecting: `Connecting to ${first}…`,
    live: speaking
      ? `${first} is talking…`
      : openingWait
        ? `${first} is getting ready…`
        : thinking
          ? `${first} is thinking…`
          : 'Your turn — just talk',
    paused: 'Paused · mic off',
    ending: saving ?? 'Wrapping up…',
  };
  const turnState: TurnState = speaking
    ? 'patient'
    : openingWait || thinking || phase === 'connecting'
      ? 'thinking'
      : 'you';
  const lastPatient = [...bubbles].reverse().find((b) => b.who === 'patient');
  const cue = nonverbalLine(lastPatient?.nonverbal);

  return (
    <section className="session">
      <header className="session-head">
        <div className={`avatar ${speaking ? 'speaking' : ''}`} aria-hidden="true">
          {persona.name
            .split(' ')
            .map((x) => x[0])
            .join('')}
        </div>
        <div>
          <div className="patient-name">{persona.name}</div>
          {phase === 'live' ? (
            // With captions off, body language goes here instead of above the words.
            !captions && cue && <div className="patient-cue">{cue}</div>
          ) : (
            <div className="muted small" role="status" aria-live="polite">
              {status[phase]}
            </div>
          )}
        </div>
      </header>

      <AvatarStage
        ref={faceStage}
        show={faceEverReady && (phase === 'live' || phase === 'connecting')}
        name={persona.name}
        poster={body.poster}
      />

      {phase === 'connecting' && <GettingReady first={first ?? 'the patient'} from={1} />}
      {phase === 'live' && openingWait && !slowStart && (
        <GettingReady first={first ?? 'the patient'} from={2} />
      )}
      {slowStart && openingWait && !notice && (
        <p className="notice" role="status">
          Taking a moment… you can say hello to start.
        </p>
      )}

      {notice && (
        <p className="notice" role="alert">
          {notice}
        </p>
      )}

      {phase === 'ready' && (
        <div className="card">
          {noMic ? (
            <>
              <p>
                You’ll type your side, and {first}’s replies show here as text. When you’re done,
                tap <strong>End</strong> to get feedback.
              </p>
              <p className="muted small">
                We’ll save this conversation so you can review it and get feedback (kept up to 3
                years).
              </p>
            </>
          ) : (
            <>
              <p>
                Talk naturally, like you’re in the room. {first} listens while talking, so you can
                pause, carry on, or cut in. When you’re done, tap <strong>End</strong> to get
                feedback.
              </p>
              <p className="muted small">
                Live voice. Everything your mic picks up, including the room around you, goes to
                OpenAI, which also speaks as {first}.
              </p>
              <p className="muted small">
                We’ll record this practice so you can review it and get feedback (kept up to 3
                years).
              </p>
              <SoundChoice first={first} onBlocked={setSoundBlocked} />
            </>
          )}
          <button className="btn" disabled={soundBlocked} onClick={() => void begin()}>
            {resumeFrom
              ? 'Continue the conversation'
              : noMic
                ? 'Start the conversation'
                : 'Start talking'}
          </button>
        </div>
      )}

      {(phase !== 'ready' || resumeFrom) &&
        (captions || phase === 'ready' || phase === 'ending' ? (
          <Transcript
            bubbles={bubbles}
            partial={heard}
            thinking={(thinking && !speaking) || phase === 'connecting'}
            patientFirstName={first}
          />
        ) : (
          <CaptionsOff first={first} />
        ))}
      {phase === 'ending' && !upload.failed && (
        <SavingCard step={saving ?? 'Wrapping up…'} progress={upload.progress} />
      )}

      <div ref={bottom} />

      {phase === 'live' && guard.askingStillThere && (
        <StillThere onHere={guard.stillHere} onEnd={() => void finish(true)} />
      )}
      {phase === 'paused' && (
        <Paused
          reason={pauseReason}
          onContinue={() => void begin()}
          onEnd={() => void finish(true)}
        />
      )}

      {upload.failed && (
        <UploadRetry busy={upload.busy} onRetry={upload.retry} onSkip={upload.skip} />
      )}

      {phase !== 'ready' && phase !== 'ending' && phase !== 'paused' && (
        <div className="session-controls">
          <div className="status-row">
            <StatusPill
              state={turnState}
              text={phase === 'connecting' ? `Connecting to ${first}…` : status.live}
            />
            {phase === 'live' && <MicLevel read={readMic} />}
          </div>
          <div className="session-buttons">
            <button className="btn btn-secondary btn-inline" onClick={() => setLookupOpen(true)}>
              Plain words
            </button>
            <CaptionsToggle on={captions} onToggle={toggleCaptions} />
            <VolumeBoost first={first} />
            <SoundQuiet sessionId={sessionId} first={first} />
            <button
              className="btn btn-text btn-inline"
              onClick={() => fallBack('Switched to the standard voice.')}
            >
              Standard voice
            </button>
            <button className="btn btn-outline btn-inline end" onClick={() => void finish()}>
              End
            </button>
          </div>
        </div>
      )}

      {lookupOpen && (
        <div className="sheet-backdrop" onClick={() => setLookupOpen(false)}>
          <div
            className="sheet"
            role="dialog"
            aria-label="Plain words"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-head">
              <strong>Plain words</strong>
              <button className="btn btn-text btn-inline" onClick={() => setLookupOpen(false)}>
                Close
              </button>
            </div>
            <PlainWordSearch autoFocus />
          </div>
        </div>
      )}
    </section>
  );
}
