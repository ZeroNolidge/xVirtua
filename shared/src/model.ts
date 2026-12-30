import type { ReminderSettings, UserReminders } from './reminders.js';
import type { FillerLevel, FillerStats, FillerTrend } from './fillers.js';
/** Firestore document shapes. See PLAN.md §2. */

export type Role = 'resident' | 'faculty';
export const METRICS = ['jargon', 'clarity', 'empathy', 'cue'] as const;
export type Metric = (typeof METRICS)[number];
export type PatientModel = 'claude-opus-5-5' | 'claude-sonnet-5-5' | 'claude-haiku-5-5';

export type ScoringWeights = Record<Metric, number>;

/**
 * How the patient talks. standard: our speech-to-text, Claude and Cartesia in
 * turns. live: OpenAI GPT-Live carries the conversation (full duplex) and asks
 * Claude for every reply. Test mode for now.
 */
export const VOICE_MODES = ['standard', 'live'] as const;
export type VoiceMode = (typeof VOICE_MODES)[number];
/** GPT-Live's voices (marin is its default). */
export const LIVE_VOICES = [
  'marin',
  'cinder',
  'stone',
  'beacon',
  'delta',
  'meridian',
  'tempo',
  'bossa',
  'quartz',
  'ripple',
  'vesper',
  'willow',
  'gleam',
] as const;
export type LiveVoice = (typeof LIVE_VOICES)[number];

/** GPT-Live's reply timing in a pause: low gives the resident more time, high answers sooner. */
export const SPEECH_EAGERNESS = ['low', 'medium', 'high'] as const;
export type SpeechEagerness = (typeof SPEECH_EAGERNESS)[number];

/** A voice faculty designed in OpenAI's voice Playground (prompt-to-voice): "voice_…". */
export const CUSTOM_VOICE_ID = /^voice_[A-Za-z0-9_-]{1,80}$/;
export const isCustomVoice = (v: unknown): v is string =>
  typeof v === 'string' && CUSTOM_VOICE_ID.test(v);
/** A preset name or a designed voice's id. */
export type LiveVoiceChoice = LiveVoice | string;

export interface CustomLiveVoice {
  /** OpenAI's id for the voice ("voice_…"). */
  id: string;
  /** What faculty call it ("Tessa, 30s, tired"). */
  name: string;
  /** The design prompt it was made from; repeated to GPT-Live so the delivery matches. */
  description: string;
  tag?: 'male' | 'female' | 'neutral';
}
export const MAX_CUSTOM_VOICES = 100;
/**
 * Who writes the patient's words in GPT-Live mode. steer: GPT-Live answers at
 * once, in character, and Claude steers it with private notes between turns.
 * claude: GPT-Live asks Claude for every line (slower, follows the script exactly).
 */
export const LIVE_BRAINS = ['steer', 'claude'] as const;
export type LiveBrain = (typeof LIVE_BRAINS)[number];

/** Which voice set a patient uses, from their pronouns. */
export type VoiceGroup = 'he' | 'she' | 'they';
export function voiceGroupOf(pronouns: string): VoiceGroup {
  const p = pronouns.toLowerCase();
  if (/\bhe\b|\bhim\b|\bhis\b/.test(p)) return 'he';
  if (/\bshe\b|\bher\b|\bhers\b/.test(p)) return 'she';
  return 'they';
}

export interface Program {
  name: string;
  timezone: string;
  audioRetentionMonths: number;
  transcriptRetentionMonths: number;
  scoringWeights: ScoringWeights;
  patientModel: PatientModel;
  currentRubricVersion: string;
  /** Unset means standard. */
  voiceMode?: VoiceMode;
  liveVoice?: LiveVoiceChoice;
  /** GPT-Live voice by the patient's pronouns (falls back to liveVoice). */
  liveVoices?: Partial<Record<VoiceGroup, LiveVoiceChoice>>;
  /** Voices faculty designed in OpenAI's voice Playground, usable like the presets. */
  customLiveVoices?: CustomLiveVoice[];
  /** Unset means steer. */
  liveBrain?: LiveBrain;
  /** How readily the patient starts replying in a pause (GPT-Live 1.2+). Unset: medium. */
  speechEagerness?: SpeechEagerness;
  /** Faculty's own notes on how each GPT-Live voice sounds. */
  liveVoiceTags?: Partial<Record<LiveVoice, 'male' | 'female' | 'neutral'>>;
  /** Captions (the live transcript) on by default during conversations. Unset: off. */
  captionsDefault?: boolean;
  /** Practice reminders for residents (push). Unset: the defaults. */
  reminders?: ReminderSettings;
  /** Test: show the patient as a lip-synced video avatar (Simli). Unset: off. */
  avatarOn?: boolean;
  /** Simli face ids by the patient's pronouns. */
  avatarFaces?: Partial<Record<VoiceGroup, string>>;
  /** Simli face ids for the patient's moods (guarded at first, at ease once he relaxes). */
  avatarMoodFaces?: Partial<Record<'guarded' | 'at_ease', string>>;
}

/** Custom claims set on the Firebase Auth token by the server. */
export interface UserClaims {
  role: Role;
  programId: string;
}

export interface UserDoc {
  programId: string;
  role: Role;
  displayName: string;
  email: string;
  consent: { version: number; acceptedAt: string } | null;
  /** They chose the name we greet them by (asked once; before, it was the email's first part). */
  nameChosen?: boolean;
  /** A name faculty gave on the invite, offered when they choose theirs. */
  suggestedName?: string | null;
  /** Practice reminders on this person's phones (server-written). */
  reminders?: UserReminders;
  createdAt: string;
}

export type Difficulty = 1 | 2 | 3;
export type HealthLiteracy = 'low' | 'moderate' | 'high';

export type CueTrigger =
  | { type: 'resident_turn_words_gt'; value: number }
  | { type: 'jargon_in_turn_gte'; value: number }
  | { type: 'turn_index'; value: number }
  | { type: 'topic_mentioned'; topics: string[] }
  | { type: 'no_understanding_check_for_turns'; value: number };

export interface CueScriptEntry {
  id: string;
  cue: string;
  trigger: CueTrigger;
  maxFires: number;
  performance: {
    say: string;
    delivery: Partial<import('./patient.js').Delivery>;
    nonverbal: import('./patient.js').NonverbalCue[];
  };
  expectedResidentResponse: string;
}

/** Public part of a scenario version: what the resident sees in the briefing. */
export interface ScenarioBriefing {
  title: string;
  difficulty: Difficulty;
  persona: { name: string; age: number; pronouns: string };
  reasonForVisit: string;
  /** What the resident needs to explain. */
  residentTask: string;
  /** Chart facts the resident would know walking in. */
  residentFacts: string[];
  learningObjectives: string[];
  estimatedMinutes: number;
}

/**
 * Private part: drives the AI patient. Readable by faculty and the server only
 * (stored at scenarios/{id}/versions/{v}/private/script).
 */
export interface ScenarioScript {
  background: string;
  healthLiteracy: HealthLiteracy;
  emotionalState: string;
  hiddenConcern: string;
  openingLine: string;
  /** Facts the patient knows and can share if asked. */
  patientKnows: string[];
  speakingStyle: string;
  cueScript: CueScriptEntry[];
  /** Cue ids the conversation turns on (completing the patient needs them); see KEY_MOMENTS. */
  keyCueIds?: string[];
}

export type ScenarioStatus = 'draft' | 'active' | 'archived';

/** scenarios/{id}: summary for the picker. */
export interface ScenarioDoc {
  programId: string;
  status: ScenarioStatus;
  currentVersion: string;
  title: string;
  difficulty: Difficulty;
  patientName: string;
  patientAge: number;
  reasonForVisit: string;
  tags: string[];
  /** GPT-Live voice for this patient, chosen by faculty (else the pronoun default). */
  liveVoice?: LiveVoiceChoice | null;
  /** Standard (Cartesia) voice id for this patient, chosen by faculty (else a stable pick). */
  ttsVoice?: string | null;
  /** This patient's own Simli faces and room, chosen by faculty (else the built-in ones). */
  avatar?: ScenarioAvatar | null;
}

/** A patient's Simli faces by mood (guarded is the start) and their room. */
export interface ScenarioAvatar {
  faces: Partial<Record<'upset' | 'guarded' | 'at_ease' | 'happy', string>>;
  background?: string | null;
}

export interface ScenarioSeed {
  id: string;
  tags: string[];
  briefing: ScenarioBriefing;
  script: ScenarioScript;
}

export interface Evidence {
  turnIdx: number;
  quote: string;
}

/** One coaching moment from the transcript. */
export interface Moment {
  metric: Metric;
  turnIdx: number;
  quote: string;
  /** Why it worked, or what to change. */
  note: string;
  /** "Try saying this instead" line (fixes only). */
  rewrite?: string;
  /** What the patient said just before (so the resident remembers the moment). */
  before?: string;
}

export interface MetricScore {
  score: number;
  /** One-line plain summary for the resident. */
  summary: string;
  evidence: (Evidence & { note: string })[];
  tryThisInstead: { turnIdx: number; original: string; rewrite: string } | null;
}

export interface JargonMetricScore extends MetricScore {
  flagged: { term: string; plain: string[]; uses: number; turns: number[] }[];
  explained: { term: string; turnIdx: number }[];
}

export interface CueResult {
  cueId: string;
  cue: string;
  patientTurnIdx: number;
  residentTurnIdx: number | null;
  addressed: boolean;
  quote: string | null;
  /** The script never voiced this cue; the patient raised the worry themselves. */
  raisedByPatient?: boolean;
  /** Their own words raising it (when raisedByPatient). */
  patientQuote?: string | null;
}

/** sessions/{id}/scores/{rubricVersion}. Written by the server only. */
export interface ScoreDoc {
  rubricVersion: string;
  overall: number | null;
  weights: ScoringWeights;
  metrics: {
    jargon: JargonMetricScore;
    clarity: MetricScore;
    empathy: MetricScore;
    cue: MetricScore & {
      cueResults: CueResult[];
      steamrolls: { patientTurnIdx: number; residentTurnIdx: number }[];
    };
  };
  /** The one moment that went well, shown first. */
  highlight: Moment | null;
  /** At most two things to work on, from two different areas, each with a rewrite. */
  fixes: Moment[];
  understandingCheck: 'teachback' | 'weak' | null;
  needsReview: boolean;
  /** Rewrites that added facts the resident didn't say (hidden from the resident). */
  rewriteFlags?: { where: string; rewrite: string; reasons: string[] }[];
  /** Clear medical errors that would mislead the patient (not scored). */
  accuracyFlags?: AccuracyFlag[];
  /** Overall score of the resident's previous scored conversation, for the trend. */
  previousOverall?: number | null;
  /** Filler words in spoken turns (not scored); absent when nothing was spoken. */
  fillers?: FillerStats;
  /** Fillers per 100 words in their previous spoken conversation, for the trend. */
  previousFillersPer100?: number | null;
  model: string;
  promptHash: string;
  createdAt: string;
}

/** Words residents see instead of numbers. Exact scores stay in the faculty-only record. */
export const BANDS = ['Just starting', 'Getting there', 'Solid', 'Strong'] as const;
export type Band = (typeof BANDS)[number];

export function bandFor(score: number): Band {
  if (score >= 85) return 'Strong';
  if (score >= 70) return 'Solid';
  if (score >= 50) return 'Getting there';
  return 'Just starting';
}

export type Trend = 'first' | 'up' | 'up_more' | 'same' | 'down' | 'down_more';

/** A change of this many points or more is no longer "a little". */
export const TREND_BIG = 15;

/** Compares with the resident's previous scored conversation (5-point dead zone). */
export function trendFor(now: number, previous: number | null | undefined): Trend {
  if (previous == null) return 'first';
  const d = now - previous;
  if (d >= TREND_BIG) return 'up_more';
  if (d >= 5) return 'up';
  if (d <= -TREND_BIG) return 'down_more';
  if (d <= -5) return 'down';
  return 'same';
}

export const TREND_TEXT: Record<Trend, string> = {
  first: 'your first one',
  up: 'a little higher than last time',
  up_more: 'up from last time',
  same: 'about the same as last time',
  down: 'a little lower than last time',
  down_more: 'lower than last time',
};

/** The words to use for a patient, from their pronouns ("he/him": he, him, his). */
export function pronounWords(pronouns: string | undefined): {
  they: string;
  them: string;
  their: string;
  themself: string;
} {
  const p = (pronouns ?? '').toLowerCase();
  if (/\bshe\b|\bher\b/.test(p))
    return { they: 'she', them: 'her', their: 'her', themself: 'herself' };
  if (/\bhe\b|\bhim\b/.test(p))
    return { they: 'he', them: 'him', their: 'his', themself: 'himself' };
  return { they: 'they', them: 'them', their: 'their', themself: 'themself' };
}

/** The resident's own take on a conversation, given while the feedback is written. */
export const REFLECTION_RATINGS = ['rough', 'ok', 'good', 'great'] as const;
export type ReflectionRating = (typeof REFLECTION_RATINGS)[number];
export const RATING_LABEL: Record<ReflectionRating, string> = {
  rough: 'Rough',
  ok: 'OK',
  good: 'Good',
  great: 'Great',
};
/** Things that can go wrong technically, as the resident would name them. */
export const TECH_ISSUES = [
  { id: 'no-sound', label: 'Couldn’t hear the patient' },
  { id: 'cut-off', label: 'The patient cut me off or didn’t hear me' },
  { id: 'slow', label: 'Long waits' },
  { id: 'face', label: 'The face froze or never showed' },
  { id: 'wrong-output', label: 'Sound went to the wrong place' },
  { id: 'other', label: 'Something else' },
] as const;
export type TechIssue = (typeof TECH_ISSUES)[number]['id'];
export interface Reflection {
  rating: ReflectionRating;
  /** "One thing I'd do differently." */
  note?: string;
  issues?: TechIssue[];
  issueNote?: string;
  at: string;
}

/** What the resident saw and heard from the video avatar (saved on the session). */
export interface AvatarStats {
  seconds: number;
  delayMedianMs: number | null;
  delayMaxMs: number | null;
  delayCount: number;
  audioStutters: number;
  audioConcealedPct: number | null;
  audioJitterMs: number | null;
  packetsLost: number;
  videoFreezes: number;
  videoFreezeMs: number;
  fps: number | null;
  videoStalls: number;
  videoStallMs: number;
}

/** Something the resident told the patient that is medically wrong (not scored). */
export interface AccuracyFlag {
  turnIdx: number;
  quote: string;
  /** One or two plain sentences: what's wrong and what's true. */
  why: string;
}

/** One area of feedback as the resident sees it: no numbers. */
export interface AreaFeedback {
  band: Band;
  summary: string;
  evidence: (Evidence & { note: string })[];
  tryThisInstead: { turnIdx: number; original: string; rewrite: string } | null;
}

/**
 * sessions/{id}/feedback/current: what the resident sees. Written once by the
 * server; holds words and trends only, never the 0–100 scores.
 */
export interface ResidentFeedback {
  rubricVersion: string;
  overall: { band: Band; trend: Trend } | null;
  highlight: Moment | null;
  /** Two fixes from two different areas, most important first. */
  fixes: Moment[];
  areas: {
    jargon: AreaFeedback & {
      flagged: { term: string; plain: string[]; uses: number }[];
      explained: { term: string }[];
    };
    clarity: AreaFeedback;
    empathy: AreaFeedback;
    cue: AreaFeedback & {
      cueResults: {
        cue: string;
        addressed: boolean;
        quote: string | null;
        /** They brought this worry up themselves (the script never voiced it). */
        raisedByPatient?: boolean;
      }[];
    };
  };
  /** Filler words in what they said out loud (not scored): the goal is fewer each time. */
  fillers?: FillerStats & { level: FillerLevel; trend: FillerTrend };
  /** Progress with this patient: completed or mastered, or what's still needed. */
  completion?: import('./completion.js').CompletionResult;
  /** "Check the medicine": clear medical errors, not scored. Residents see at most 2. */
  accuracyFlags?: AccuracyFlag[];
  createdAt: string;
}
