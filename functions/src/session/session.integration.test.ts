import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  CONSENT_VERSION,
  DAILY_LIMITS,
  videoCharacterFor,
  voiceGroupOf,
  type PatientChunk,
} from '@plainspeak/shared';
import { dayKey } from '../lib/quota.js';
import { SEED_SCENARIOS } from '@plainspeak/shared/seed';
import {
  endSession,
  patientTurn,
  saveHeard,
  saveLiveExchange,
  saveReflection,
  startSession,
} from './session.js';
import { FakeBrain } from '../patient/fakeBrain.js';
import type { Caller } from '../lib/callable.js';
import { startLiveCall } from '../voice/live.js';
import { avatarSession, faceCheckToken } from '../voice/avatar.js';
import { FakeDirector } from '../patient/director.js';
import { measureSpeech } from '../voice/speechClarity.js';

const PROJECT_ID = 'demo-plainspeak';
let app: App;
let db: Firestore;
const resident: Caller = { uid: 'res1', claims: { role: 'resident', programId: 'irmc' } };
const otherResident: Caller = { uid: 'res2', claims: { role: 'resident', programId: 'irmc' } };
const faculty: Caller = { uid: 'fac1', claims: { role: 'faculty', programId: 'irmc' } };
const htn = SEED_SCENARIOS[0]!;

async function seedScenario(status: 'active' | 'draft', sc = htn) {
  const ref = db.doc(`scenarios/${sc.id}`);
  await ref.set({ programId: 'irmc', status, currentVersion: '1', title: sc.briefing.title });
  await ref.collection('versions').doc('1').set(sc.briefing);
  await ref.collection('versions').doc('1').collection('private').doc('script').set(sc.script);
}
/** A case whose patient isn't a ready-made video character. */
const plain = SEED_SCENARIOS.find((s) => !videoCharacterFor(s.briefing.persona.name))!;

beforeAll(() => {
  app = initializeApp({ projectId: PROJECT_ID }, 'session-test');
  db = getFirestore(app);
});
beforeEach(async () => {
  await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' },
  );
  await db.doc('programs/irmc').set({ patientModel: 'claude-sonnet-5-5' });
  for (const u of ['res1', 'res2', 'fac1']) {
    await db.doc(`users/${u}`).set({ programId: 'irmc', consent: { version: CONSENT_VERSION } });
  }
  await seedScenario('active');
});
afterAll(async () => {
  await deleteApp(app);
});

describe('startSession', () => {
  it('creates a live session with the opening line as turn 0, using the program model', async () => {
    const r = await startSession(db, resident, { scenarioId: htn.id });
    expect(r.opening.text).toBe(htn.script.openingLine);
    expect(r.patientModel).toBe('claude-sonnet-5-5');
    const s = (await db.doc(`sessions/${r.sessionId}`).get()).data()!;
    expect(s).toMatchObject({
      uid: 'res1',
      programId: 'irmc',
      status: 'live',
      turnCount: 1,
      audioPath: null,
      persona: htn.briefing.persona,
    });
    // Retention: deleted after 3 years at most.
    const years = (s.deleteAfter.toMillis() - Date.now()) / (365.25 * 86400000);
    expect(years).toBeGreaterThan(2.9);
    expect(years).toBeLessThanOrEqual(3.01);
    expect((await db.doc(`sessions/${r.sessionId}/turns/0`).get()).get('speaker')).toBe('patient');
  });

  it('requires consent', async () => {
    await db.doc('users/res1').set({ programId: 'irmc', consent: null });
    await expect(startSession(db, resident, { scenarioId: htn.id })).rejects.toMatchObject({
      code: 'failed-precondition',
    });
  });

  it('only faculty can practice drafts, and only faculty can pick the model', async () => {
    await seedScenario('draft');
    await expect(startSession(db, resident, { scenarioId: htn.id })).rejects.toMatchObject({
      code: 'not-found',
    });
    const f = await startSession(db, faculty, { scenarioId: htn.id, model: 'claude-haiku-5-5' });
    expect(f.patientModel).toBe('claude-haiku-5-5');
    await seedScenario('active');
    await expect(
      startSession(db, resident, { scenarioId: htn.id, model: 'claude-haiku-5-5' }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const r = await startSession(db, resident, { scenarioId: htn.id });
    expect(r.patientModel).toBe('claude-sonnet-5-5');
  });
});

describe('patientTurn', () => {
  it('saves both turns, fires scripted cues, and records cue context for scoring', async () => {
    const brain = new FakeBrain();
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });

    const r1 = await patientTurn(
      db,
      resident,
      { sessionId, text: 'Hi Ray. Your blood pressure is high.', source: 'typed' },
      brain,
    );
    expect(r1.patient.cueId).toBeUndefined();

    const r2 = await patientTurn(
      db,
      resident,
      { sessionId, text: 'I think we should start a pill for it.' },
      brain,
    );
    expect(r2.patient.cueId).toBe('job-worry');
    expect(brain.calls[1]!.message).toContain('DIRECTOR NOTE');
    expect(brain.calls[1]!.history.length).toBe(2); // resident 1 + patient 2

    const r3 = await patientTurn(
      db,
      resident,
      { sessionId, text: 'That is a fair worry. Treated blood pressure usually keeps your card.' },
      brain,
    );
    expect(r3.patient.idx).toBe(6);

    const turns = (
      await db.collection(`sessions/${sessionId}/turns`).orderBy('idx').get()
    ).docs.map((d) => d.data());
    expect(turns.map((t) => t.speaker)).toEqual([
      'patient',
      'resident',
      'patient',
      'resident',
      'patient',
      'resident',
      'patient',
    ]);
    expect(turns[5]).toMatchObject({ afterPatientCueId: 'job-worry', speaker: 'resident' });
    expect(turns[1]).toMatchObject({ source: 'typed', understandingCheck: null });
    const s = (await db.doc(`sessions/${sessionId}`).get()).data()!;
    expect(s.turnCount).toBe(7);
    expect(s.cueState.fired['job-worry']).toBe(1);
    expect(s.pending).toBe(false);
    expect(s.inputMode).toBe('mixed');
  });

  it('blocks other users, ended sessions and overlapping turns', async () => {
    const brain = new FakeBrain();
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await expect(
      patientTurn(db, otherResident, { sessionId, text: 'hi' }, brain),
    ).rejects.toMatchObject({ code: 'not-found' });
    await db.doc(`sessions/${sessionId}`).update({ pending: true });
    await expect(patientTurn(db, resident, { sessionId, text: 'hi' }, brain)).rejects.toMatchObject(
      { code: 'aborted' },
    );
    await db.doc(`sessions/${sessionId}`).update({ pending: false, status: 'ended' });
    await expect(patientTurn(db, resident, { sessionId, text: 'hi' }, brain)).rejects.toMatchObject(
      { code: 'failed-precondition' },
    );
  });

  it('times out old sessions and releases the lock when the brain fails', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const failing = {
      reply: async () => {
        throw new Error('boom');
      },
    };
    await expect(
      patientTurn(db, resident, { sessionId, text: 'hi' }, failing),
    ).rejects.toMatchObject({ code: 'unavailable' });
    expect((await db.doc(`sessions/${sessionId}`).get()).get('pending')).toBe(false);
    expect((await db.collection(`sessions/${sessionId}/turns`).get()).size).toBe(1);
    await db
      .doc(`sessions/${sessionId}`)
      .update({ startedAt: Timestamp.fromMillis(Date.now() - 50 * 60000) });
    await expect(
      patientTurn(db, resident, { sessionId, text: 'hi' }, new FakeBrain()),
    ).rejects.toMatchObject({ code: 'deadline-exceeded' });
  });

  it('can be picked up after a crash: a stuck reply unlocks, idle conversations close', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const ref = db.doc(`sessions/${sessionId}`);
    // App closed mid-reply 2 minutes ago: the lock is released.
    await ref.update({ pending: true, pendingAt: Timestamp.fromMillis(Date.now() - 120_000) });
    const r = await patientTurn(
      db,
      resident,
      { sessionId, text: 'Where were we?' },
      new FakeBrain(),
    );
    expect(r.patient.idx).toBe(2);
    // Idle for 40 minutes: closed.
    await ref.update({ lastActivityAt: Timestamp.fromMillis(Date.now() - 40 * 60000) });
    await expect(
      patientTurn(db, resident, { sessionId, text: 'hi' }, new FakeBrain()),
    ).rejects.toMatchObject({ code: 'deadline-exceeded' });
  });

  it('streams sentences with voice in order, then saves the turn and app-free timing', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const chunks: PatientChunk[] = [];
    const spoken: string[] = [];
    const voice = {
      voiceId: async () => 'voice-1',
      synthesize: async (_id: string, text: string) => {
        spoken.push(text);
        // Later sentences finish first: order must still hold.
        await new Promise((r) => setTimeout(r, text.length % 3 === 0 ? 5 : 1));
        return new TextEncoder().encode(`mp3:${text}`).buffer as ArrayBuffer;
      },
    };
    const brain = {
      reply: async (
        _req: unknown,
        onText?: (t: string, p: Record<string, unknown> | null) => void,
      ) => {
        const prefix = {
          delivery: { emotion: 'worried', pauseBeforeMs: 400 },
          nonverbal: ['frown'],
        };
        const text = 'Oh no, that sounds bad. (frowns) Will I need pills forever? I hate pills.';
        for (let i = 1; i <= text.length; i++) onText?.(text.slice(0, i), prefix);
        return {
          utterance: {
            text: 'Oh no, that sounds bad. Will I need pills forever? I hate pills.',
            askedQuestion: true,
            delivery: {
              emotion: 'worried' as const,
              volume: 'normal' as const,
              rate: 'normal' as const,
              pauseBeforeMs: 400,
            },
            nonverbal: ['frown' as const],
          },
          raw: '{}',
          model: 'test',
          latencyMs: 3,
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        };
      },
    };
    const r = await patientTurn(
      db,
      resident,
      { sessionId, text: 'Your blood pressure is high.', source: 'typed', responseGapMs: 2100 },
      brain,
      { send: async (c) => void chunks.push(c), voice },
    );
    expect(r.voiced).toBe(true);
    expect(chunks[0]).toMatchObject({
      t: 'meta',
      nonverbal: ['frown'],
      delivery: { emotion: 'worried', pauseBeforeMs: 400 },
    });
    const says = chunks.filter((c) => c.t === 'say');
    expect(says.map((c) => c.text)).toEqual([
      'Oh no, that sounds bad.',
      'Will I need pills forever?',
      'I hate pills.',
    ]);
    expect(spoken.join(' ')).not.toContain('(frowns)');
    // Every sentence's audio follows its text, in order, then an end marker
    // (so the last audio is never the last thing sent).
    const order = chunks
      .filter((c) => c.t !== 'meta')
      .map((c) => `${c.t}${'seq' in c ? c.seq : ''}`);
    expect(order).toEqual(['say0', 'audio0', 'say1', 'audio1', 'say2', 'audio2', 'end']);

    const s = (await db.doc(`sessions/${sessionId}`).get()).data()!;
    expect(s.voiceId).toBe('voice-1');
    const t1 = (await db.doc(`sessions/${sessionId}/turns/1`).get()).data()!;
    expect(t1.responseGapMs).toBe(2100);

    // The next turn reports how long the app made the resident wait for that reply.
    await patientTurn(
      db,
      resident,
      { sessionId, text: 'Let us talk about it.', prevAppWaitMs: 1800 },
      new FakeBrain(),
    );
    expect((await db.doc(`sessions/${sessionId}/turns/2`).get()).get('appWaitMs')).toBe(1800);
  });

  it('enforces the daily limit on patient replies', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await db.doc(`usage/res1/days/${dayKey()}`).set({ patientTurns: DAILY_LIMITS.patientTurns });
    await expect(
      patientTurn(db, resident, { sessionId, text: 'hi' }, new FakeBrain()),
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
  });
});

describe('endSession', () => {
  it('ends once, records duration, and attaches audio only if the upload exists', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const exists = new Set<string>();
    await endSession(db, resident, { sessionId }, async (p) => exists.has(p));
    const s = (await db.doc(`sessions/${sessionId}`).get()).data()!;
    expect(s.status).toBe('ended');
    expect(typeof s.durationSec).toBe('number');

    await expect(
      endSession(db, resident, { sessionId, audioExt: 'webm' }, async (p) => exists.has(p)),
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    const path = `audio/irmc/res1/${sessionId}/recording.webm`;
    exists.add(path);
    await endSession(db, resident, { sessionId, audioExt: 'webm' }, async (p) => exists.has(p));
    expect((await db.doc(`sessions/${sessionId}`).get()).get('audioPath')).toBe(path);
    await expect(
      endSession(db, otherResident, { sessionId }, async () => true),
    ).rejects.toMatchObject({ code: 'not-found' });
  });

  it('keeps what the resident saw and heard from the video avatar (numbers only)', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const avatarStats = {
      seconds: 185,
      delayMedianMs: 920,
      delayMaxMs: 1410,
      delayCount: 7,
      audioStutters: 6,
      audioConcealedPct: 0.4,
      audioJitterMs: 18,
      packetsLost: 0,
      videoFreezes: 2,
      videoFreezeMs: 800,
      fps: 24.6,
      videoStalls: 3,
      videoStallMs: 650,
    };
    await endSession(db, resident, { sessionId, avatarStats }, async () => false);
    expect((await db.doc(`sessions/${sessionId}`).get()).get('avatarStats')).toEqual(avatarStats);
  });
});

describe('callable null handling', () => {
  it('accepts nulls for optional fields (how callable clients send missing values)', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id, model: null });
    const r = await patientTurn(
      db,
      resident,
      { sessionId, text: 'Hello', source: 'typed', tStartMs: null, tEndMs: null },
      new FakeBrain(),
    );
    expect(r.patient.idx).toBe(2);
    await endSession(db, resident, { sessionId, audioExt: null }, async () => false);
  });
});

describe('two-way voice', () => {
  it('replaces an exchange whose reply never played, restoring the cue state', async () => {
    const brain = new FakeBrain();
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await patientTurn(db, resident, { sessionId, text: 'Hi Ray.' }, brain);
    // This one fires the "job worry" cue (mentions a pill)...
    const r = await patientTurn(db, resident, { sessionId, text: 'We could start a pill.' }, brain);
    expect(r.patient.cueId).toBe('job-worry');
    // ...but the resident kept talking before it played: replace that exchange.
    const r2 = await patientTurn(
      db,
      resident,
      {
        sessionId,
        text: 'We could start a pill. It is a small one, taken once a day.',
        supersedes: 3,
      },
      brain,
    );
    expect(r2.patient.idx).toBe(4);
    const turns = (
      await db.collection(`sessions/${sessionId}/turns`).orderBy('idx').get()
    ).docs.map((d) => d.data());
    expect(turns.map((t) => t.idx)).toEqual([0, 1, 2, 3, 4]);
    expect(turns[3]!.text).toBe('We could start a pill. It is a small one, taken once a day.');
    // The cue wasn't used up by the replaced reply, so it fires for the real one.
    expect(r2.patient.cueId).toBe('job-worry');
    const s = (await db.doc(`sessions/${sessionId}`).get()).data()!;
    expect(s.turnCount).toBe(5);
    expect(s.cueState.fired['job-worry']).toBe(1);
  });

  it('remembers when the resident talked over the patient, and the patient only "said" what was heard', async () => {
    const brain = new FakeBrain();
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await patientTurn(db, resident, { sessionId, text: 'Hi Ray.' }, brain);
    await patientTurn(
      db,
      resident,
      { sessionId, text: 'Sorry, go on.', prevInterrupted: { heard: 'Okay.' } },
      brain,
    );
    const p = (await db.doc(`sessions/${sessionId}/turns/2`).get()).data()!;
    expect(p).toMatchObject({ interrupted: true, heardText: 'Okay.' });
    const last = brain.calls.at(-1)!;
    expect(last.message).toContain('The resident talked over you');
    expect(last.history.at(-1)!.content).toContain('"text":"Okay. —"');
  });
});

describe('GPT-Live test mode', () => {
  const okFetch = (calls: { url: string; body: Record<string, unknown> }[]) =>
    (async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
      return new Response(JSON.stringify({ id: 'live_1', transport: { sdp: 'v=0 answer' } }), {
        status: 200,
      });
    }) as unknown as typeof fetch;

  it('is off unless the program (or faculty, per session) turns it on', async () => {
    const r = await startSession(db, resident, { scenarioId: htn.id });
    expect(r.voiceMode).toBe('standard');
    await expect(
      startLiveCall(
        db,
        resident,
        { sessionId: r.sessionId, sdp: 'v=0 offer....' },
        'sk-x',
        okFetch([]),
      ),
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    await expect(
      startSession(db, resident, { scenarioId: htn.id, voiceMode: 'live' }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    const f = await startSession(db, faculty, { scenarioId: htn.id, voiceMode: 'live' });
    expect(f.voiceMode).toBe('live');
  });

  it('connects the call with client delegation, the program voice, and no hidden script', async () => {
    await db
      .doc('programs/irmc')
      .set({ voiceMode: 'live', liveVoice: 'cinder', liveBrain: 'claude' }, { merge: true });
    const { sessionId, voiceMode } = await startSession(db, resident, { scenarioId: htn.id });
    expect(voiceMode).toBe('live');
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const r = await startLiveCall(
      db,
      resident,
      { sessionId, sdp: 'v=0 offer....' },
      'sk-x',
      okFetch(calls),
    );
    expect(r.sdp).toBe('v=0 answer');
    expect(calls[0]!.url).toBe('https://api.openai.com/v1/live/sessions');
    expect(calls[0]!.body).toMatchObject({
      session: {
        model: 'gpt-live-1.1',
        delegation: { type: 'client' },
        audio: { output: { voice: 'cinder' } },
      },
      transport: { type: 'webrtc', sdp: 'v=0 offer....' },
    });
    // GPT-Live only voices the patient: the hidden concern stays with Claude.
    const session = calls[0]!.body.session as Record<string, unknown>;
    expect(String(session.instructions)).not.toContain(htn.script.hiddenConcern);
    expect((await db.doc(`sessions/${sessionId}`).get()).get('liveCalls')[0].id).toBe('live_1');
    // Someone else's session is not theirs to call.
    await expect(
      startLiveCall(db, otherResident, { sessionId, sdp: 'v=0 offer....' }, 'sk-x', okFetch([])),
    ).rejects.toMatchObject({ code: 'not-found' });
  });

  it('a patient’s own faces (set by faculty) come before the program’s, by mood, with their room', async () => {
    await seedScenario('active', plain);
    const own = {
      guarded: 'aaaaaaaa-0000-4000-8000-000000000001',
      happy: 'aaaaaaaa-0000-4000-8000-000000000002',
    };
    const room = 'aaaaaaaa-0000-4000-8000-000000000003';
    await db.doc('programs/irmc').set(
      {
        avatarOn: true,
        avatarFaces: {
          he: 'bf13113a-355a-4d97-8b90-4edccd1da7b2',
          she: 'bf13113a-355a-4d97-8b90-4edccd1da7b3',
        },
      },
      { merge: true },
    );
    await db
      .doc(`scenarios/${plain.id}`)
      .set({ avatar: { faces: own, background: room } }, { merge: true });
    const { sessionId } = await startSession(db, resident, { scenarioId: plain.id });
    const bodies: Record<string, unknown>[] = [];
    const simli = (async (_url: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ session_token: 'tok', warnings: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    await avatarSession(db, resident, { sessionId }, 'sk-simli', simli);
    await avatarSession(db, resident, { sessionId, mood: 'happy' }, 'sk-simli', simli);
    await avatarSession(db, resident, { sessionId, mood: 'at_ease' }, 'sk-simli', simli); // no at_ease face: guarded
    expect(bodies.map((b) => b.faceId)).toEqual([own.guarded, own.happy, own.guarded]);
    expect(bodies.every((b) => b.background_id === room)).toBe(true);
  });

  it('mints a video avatar session only when faculty turned it on, with the face for the patient', async () => {
    await seedScenario('active', plain);
    const face = 'bf13113a-355a-4d97-8b90-4edccd1da7b2';
    const { sessionId } = await startSession(db, resident, { scenarioId: plain.id });
    const calls: { url: string; init: { headers: Record<string, string>; body: string } }[] = [];
    const simli = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ session_token: 'tok_1', warnings: [] }), {
        status: 200,
      });
    }) as unknown as typeof fetch;
    await expect(
      avatarSession(db, resident, { sessionId }, 'sk-simli', simli),
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    await db.doc('programs/irmc').set({ avatarOn: true }, { merge: true });
    // On, but no face for this patient's pronouns yet.
    await expect(
      avatarSession(db, resident, { sessionId }, 'sk-simli', simli),
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    const group = voiceGroupOf(plain.briefing.persona.pronouns);
    await db.doc('programs/irmc').set({ avatarFaces: { [group]: face } }, { merge: true });
    // Key not added yet.
    await expect(avatarSession(db, resident, { sessionId }, 'unset', simli)).rejects.toMatchObject({
      code: 'unavailable',
    });
    const r = await avatarSession(db, resident, { sessionId }, 'sk-simli', simli);
    expect(r.token).toBe('tok_1');
    expect(calls[0]!.url).toBe('https://api.simli.ai/compose/token');
    expect(calls[0]!.init.headers['x-simli-api-key']).toBe('sk-simli');
    expect(JSON.parse(calls[0]!.init.body)).toMatchObject({ faceId: face, handleSilence: true });
    await expect(
      avatarSession(db, otherResident, { sessionId }, 'sk-simli', simli),
    ).rejects.toMatchObject({ code: 'not-found' });
    await db.doc('programs/irmc').set({ avatarOn: false }, { merge: true });
  });

  it('a ready-made video character (Ray) brings a face for each mood', async () => {
    const ray = videoCharacterFor(htn.briefing.persona.name)!;
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const bodies: string[] = [];
    const simli = (async (_url: string, init: { body: string }) => {
      bodies.push(init.body);
      return new Response(JSON.stringify({ session_token: 'tok_r' }), { status: 200 });
    }) as unknown as typeof fetch;
    await db.doc('programs/irmc').set({ avatarOn: true }, { merge: true });
    await avatarSession(db, resident, { sessionId }, 'sk-simli', simli);
    await avatarSession(db, resident, { sessionId, mood: 'at_ease' }, 'sk-simli', simli);
    expect(JSON.parse(bodies[0]!)).toMatchObject({ faceId: ray.faces.guarded });
    expect(JSON.parse(bodies[1]!)).toMatchObject({ faceId: ray.faces.at_ease });
    // His own room behind every face (when he has one).
    expect(JSON.parse(bodies[1]!).background_id).toBe(ray.background);
    await db.doc('programs/irmc').set({ avatarOn: false }, { merge: true });
  });

  it('face check: faculty can open either face of a video character, outside any conversation', async () => {
    const ray = videoCharacterFor(htn.briefing.persona.name)!;
    const bodies: string[] = [];
    const simli = (async (_url: string, init: { body: string }) => {
      bodies.push(init.body);
      return new Response(JSON.stringify({ session_token: 'tok_c' }), { status: 200 });
    }) as unknown as typeof fetch;
    await db.doc('programs/irmc').set({ avatarOn: true }, { merge: true });
    const ask = (who: Caller, patient: string) =>
      faceCheckToken(db, who, { patient, mood: 'at_ease' }, 'sk-simli', simli);
    await expect(ask(resident, 'ray-kowalski')).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(ask(faculty, 'nobody')).rejects.toMatchObject({ code: 'not-found' });
    const r = await ask(faculty, 'ray-kowalski');
    expect(r).toEqual({ token: 'tok_c', faceId: ray.faces.at_ease });
    expect(JSON.parse(bodies[0]!)).toMatchObject({ maxSessionLength: 180 });
    await db.doc('programs/irmc').set({ avatarOn: false }, { merge: true });
  });

  it('skips the Cartesia voice for live turns and keeps what GPT-Live actually said', async () => {
    await db.doc('programs/irmc').set({ voiceMode: 'live' }, { merge: true });
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    let synthesized = 0;
    const voice = {
      voiceId: async () => 'v',
      synthesize: async () => {
        synthesized++;
        return new ArrayBuffer(4);
      },
    };
    const chunks: PatientChunk[] = [];
    const send = async (c: PatientChunk) => chunks.push(c);
    const brain = new FakeBrain();
    await patientTurn(db, resident, { sessionId, text: 'Hi Ray.', live: true }, brain, {
      send,
      voice,
    });
    expect(synthesized).toBe(0);
    expect(chunks.some((c) => c.t === 'say')).toBe(true);
    expect(chunks.some((c) => c.t === 'audio')).toBe(false);
    await patientTurn(
      db,
      resident,
      { sessionId, text: 'How are you?', live: true, prevSpoken: 'Hey doc, so my pressure is up?' },
      brain,
      { send, voice },
    );
    expect((await db.doc(`sessions/${sessionId}/turns/2`).get()).get('liveSpokenText')).toBe(
      'Hey doc, so my pressure is up?',
    );
  });
});

describe('saving what was actually said', () => {
  it('saves a cut-off right away: only the heard words, ending in "—", kept for scoring and the next reply', async () => {
    const brain = new FakeBrain();
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await patientTurn(db, resident, { sessionId, text: 'Hi Ray.' }, brain);
    const planned = (await db.doc(`sessions/${sessionId}/turns/2`).get()).get('text');
    await saveHeard(db, resident, { sessionId, idx: 2, cutOff: { heard: 'Well, my dad' } });
    const p = (await db.doc(`sessions/${sessionId}/turns/2`).get()).data()!;
    expect(p).toMatchObject({
      text: 'Well, my dad —',
      interrupted: true,
      heardText: 'Well, my dad',
      plannedText: planned,
    });
    // A later spoken-text save can't undo the cut-off.
    await saveHeard(db, resident, { sessionId, idx: 2, spoken: 'Well, my dad had a stroke.' });
    expect((await db.doc(`sessions/${sessionId}/turns/2`).get()).get('text')).toBe(
      'Well, my dad —',
    );
    await patientTurn(db, resident, { sessionId, text: 'Sorry, go on.' }, brain);
    expect(brain.calls.at(-1)!.history.at(-1)!.content).toContain('"text":"Well, my dad —"');
  });

  it('saves GPT-Live’s wording as the line, and late resident words on the turn before', async () => {
    const brain = new FakeBrain();
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await patientTurn(db, resident, { sessionId, text: 'We will check it' }, brain);
    await saveHeard(db, resident, {
      sessionId,
      idx: 2,
      spoken: 'Okay, sure thing doc.',
      residentAppend: 'next month.',
    });
    const [r, p] = await Promise.all([
      db.doc(`sessions/${sessionId}/turns/1`).get(),
      db.doc(`sessions/${sessionId}/turns/2`).get(),
    ]);
    expect(r.get('text')).toBe('We will check it next month.');
    expect(p.get('text')).toBe('Okay, sure thing doc.');
    expect(p.get('plannedText')).toBeTruthy();
  });

  it('only the owner, only live sessions, and a replaced turn is a no-op', async () => {
    const brain = new FakeBrain();
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await patientTurn(db, resident, { sessionId, text: 'Hi.' }, brain);
    await expect(
      saveHeard(db, otherResident, { sessionId, idx: 2, spoken: 'x' }),
    ).rejects.toMatchObject({ code: 'not-found' });
    await expect(saveHeard(db, resident, { sessionId, idx: 9, spoken: 'x' })).resolves.toEqual({
      ok: true,
    });
    await endSession(db, resident, { sessionId }, async () => false);
    await expect(saveHeard(db, resident, { sessionId, idx: 2, spoken: 'x' })).rejects.toMatchObject(
      { code: 'failed-precondition' },
    );
  });
});

describe('GPT-Live request layout', () => {
  it('tries the next layout when OpenAI rejects one, and records the one that worked', async () => {
    await db.doc('programs/irmc').set({ voiceMode: 'live' }, { merge: true });
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const urls: string[] = [];
    const doFetch = (async (url: string) => {
      urls.push(url);
      if (urls.length === 1)
        return new Response('{"error":{"message":"json: unknown field \\"session\\""}}', {
          status: 400,
        });
      return new Response(JSON.stringify({ id: 'live_2', transport: { sdp: 'v=0 ok' } }));
    }) as unknown as typeof fetch;
    const r = await startLiveCall(
      db,
      resident,
      { sessionId, sdp: 'v=0 offer....' },
      'sk-x',
      doFetch,
    );
    expect(r.sdp).toBe('v=0 ok');
    expect(urls[1]).toContain('?model=gpt-live-1.1');
    expect((await db.doc(`sessions/${sessionId}`).get()).get('liveCalls')[0].shape).toBe(
      'flat+query',
    );
  });

  it('stops at a real error (not a layout problem) and reports every try', async () => {
    await db.doc('programs/irmc').set({ voiceMode: 'live' }, { merge: true });
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    let n = 0;
    const doFetch = (async () => {
      n++;
      return new Response('{"error":{"message":"model not available"}}', { status: 403 });
    }) as unknown as typeof fetch;
    await expect(
      startLiveCall(db, resident, { sessionId, sdp: 'v=0 offer....' }, 'sk-x', doFetch),
    ).rejects.toMatchObject({ code: 'unavailable', details: { tries: [{ status: 403 }] } });
    expect(n).toBe(1);
  });
});

describe('GPT-Live voice and self-replies', () => {
  it('uses the voice faculty chose for the patient’s pronouns', async () => {
    await db
      .doc('programs/irmc')
      .set(
        { voiceMode: 'live', liveVoice: 'marin', liveVoices: { he: 'stone', she: 'willow' } },
        { merge: true },
      );
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const bodies: Record<string, unknown>[] = [];
    const doFetch = (async (_u: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return new Response(JSON.stringify({ transport: { sdp: 'v=0 ok' } }));
    }) as unknown as typeof fetch;
    const r = await startLiveCall(
      db,
      resident,
      { sessionId, sdp: 'v=0 offer....' },
      'sk-x',
      doFetch,
    );
    expect(htn.briefing.persona.pronouns).toMatch(/he/);
    expect(r.voice).toBe('stone');
    // The patient's own voice wins over the pronoun default.
    await db.doc(`scenarios/${htn.id}`).update({ liveVoice: 'cinder' });
    const r2 = await startLiveCall(
      db,
      resident,
      { sessionId, sdp: 'v=0 offer....' },
      'sk-x',
      doFetch,
    );
    expect(r2.voice).toBe('cinder');
  });

  it('saves an exchange GPT-Live answered on its own, for scoring', async () => {
    await db.doc('programs/irmc').set({ voiceMode: 'live' }, { merge: true });
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const r = await saveLiveExchange(db, resident, {
      sessionId,
      resident: 'Your blood pressure is a little high.',
      patient: 'Oh, okay. Is that bad?',
    });
    expect(r).toEqual({
      residentIdx: 1,
      patientIdx: 2,
      note: null,
      mood: 'guarded',
      atEase: false,
    });
    const [t1, t2, s] = await Promise.all([
      db.doc(`sessions/${sessionId}/turns/1`).get(),
      db.doc(`sessions/${sessionId}/turns/2`).get(),
      db.doc(`sessions/${sessionId}`).get(),
    ]);
    expect(t1.data()).toMatchObject({
      speaker: 'resident',
      text: 'Your blood pressure is a little high.',
    });
    expect(t2.data()).toMatchObject({ speaker: 'patient', selfReply: true, askedQuestion: true });
    expect(s.get('turnCount')).toBe(3);
    await expect(
      saveLiveExchange(db, otherResident, { sessionId, resident: 'x', patient: 'y' }),
    ).rejects.toMatchObject({ code: 'not-found' });
  });
});

describe('GPT-Live steer mode', () => {
  const okFetch = (bodies: Record<string, unknown>[]) =>
    (async (_u: string, init: { body: string }) => {
      bodies.push(JSON.parse(init.body) as Record<string, unknown>);
      return new Response(JSON.stringify({ transport: { sdp: 'v=0 ok' } }));
    }) as unknown as typeof fetch;

  it('gives GPT-Live the whole character, hidden concern included', async () => {
    await db.doc('programs/irmc').set({ voiceMode: 'live' }, { merge: true });
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    expect((await db.doc(`sessions/${sessionId}`).get()).get('liveBrain')).toBe('steer');
    const bodies: Record<string, unknown>[] = [];
    await startLiveCall(db, resident, { sessionId, sdp: 'v=0 offer....' }, 'sk-x', okFetch(bodies));
    const instructions = String((bodies[0]!.session as Record<string, unknown>).instructions);
    expect(instructions).toContain(htn.script.hiddenConcern);
    expect(instructions).toContain('Director notes');
  });

  it('after each exchange, picks the next cue and returns Claude’s private note; marks a cue performed', async () => {
    await db.doc('programs/irmc').set({ voiceMode: 'live' }, { merge: true });
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const director = new FakeDirector();
    // Enough turns for a turn-count cue to fire.
    let fired: { note: string | null } | null = null;
    for (let i = 0; i < 8 && !fired?.note; i++) {
      fired = await saveLiveExchange(
        db,
        resident,
        { sessionId, resident: `Turn ${i}: we will keep an eye on it.`, patient: 'Okay.' },
        director,
      );
    }
    expect(fired?.note).toMatch(/^Next, in your own words: /);
    const cueId = (await db.doc(`sessions/${sessionId}`).get()).get('directedCueId') as string;
    const cue = htn.script.cueScript.find((c) => c.id === cueId)!;
    // The patient says it in the next reply: that turn is marked as the cue.
    const r = await saveLiveExchange(
      db,
      resident,
      { sessionId, resident: 'Go on.', patient: cue.performance.say },
      director,
    );
    expect((await db.doc(`sessions/${sessionId}/turns/${r.patientIdx}`).get()).get('cueId')).toBe(
      cueId,
    );
    // Claude saw the conversation so far.
    expect(director.calls.at(-1)!.transcript.at(-1)).toEqual({
      speaker: 'patient',
      text: cue.performance.say,
    });
    // His mood follows the director, one step at a time.
    expect(r.mood).toBe('guarded');
    const eased = await saveLiveExchange(
      db,
      resident,
      {
        sessionId,
        resident: 'We’ll work through the license together.',
        patient: 'That helps, doc.',
      },
      director,
    );
    expect(eased.mood).toBe('at_ease');
    expect(eased.atEase).toBe(true);
    expect((await db.doc(`sessions/${sessionId}`).get()).get('mood')).toBe('at_ease');
    const later = await saveLiveExchange(
      db,
      resident,
      { sessionId, resident: 'Any questions?', patient: 'No.' },
      director,
    );
    expect(later.mood).toBe('at_ease');
    // Thanked again: one more step up, to happy.
    const happier = await saveLiveExchange(
      db,
      resident,
      { sessionId, resident: 'You did great today.', patient: 'Thank you so much.' },
      director,
    );
    expect(happier.mood).toBe('happy');
    // Brushed off: back down one step only.
    const hurt = await saveLiveExchange(
      db,
      resident,
      { sessionId, resident: 'We’re out of time.', patient: 'Whatever.' },
      director,
    );
    expect(hurt.mood).toBe('at_ease');
  });

  it('live mode: measures speech clarity from the recording afterwards (counts only)', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    const lp = (t: string, p: number) => ({ token: t, logprob: Math.log(p) });
    let sent: FormData | null = null;
    const openai = (async (_url: string, init: { body: FormData }) => {
      sent = init.body;
      return new Response(
        JSON.stringify({
          text: 'x',
          logprobs: [lp('Your', 0.99), lp(' blood', 0.4), lp(' pressure', 0.95)],
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const audio = async () => Buffer.from('fake audio');
    // No recording yet: nothing to measure.
    expect(await measureSpeech(db, resident, { sessionId }, 'sk-x', audio, openai)).toEqual({
      measured: false,
    });
    await db.doc(`sessions/${sessionId}`).update({ audioPath: 'audio/irmc/res1/s/recording.webm' });
    const r = await measureSpeech(db, resident, { sessionId }, 'sk-x', audio, openai);
    expect(r).toEqual({ measured: true, speechStats: { words: 3, clear: 2 } });
    expect(sent!.get('include[]')).toBe('logprobs');
    expect((await db.doc(`sessions/${sessionId}`).get()).get('speechStats')).toEqual({
      words: 3,
      clear: 2,
    });
    // Once only.
    expect((await measureSpeech(db, resident, { sessionId }, 'sk-x', audio, openai)).measured).toBe(
      false,
    );
  });
});

describe('saveReflection', () => {
  it('keeps the resident’s take on the session; technical issues become a report', async () => {
    const { sessionId } = await startSession(db, resident, { scenarioId: htn.id });
    await saveReflection(db, resident, {
      sessionId,
      rating: 'good',
      note: 'Ask about his job sooner.',
      issues: ['face', 'slow'],
      issueNote: 'Froze after a few minutes',
    });
    const r = (await db.doc(`sessions/${sessionId}`).get()).get('reflection');
    expect(r).toMatchObject({
      rating: 'good',
      note: 'Ask about his job sooner.',
      issues: ['face', 'slow'],
      issueNote: 'Froze after a few minutes',
    });
    const reports = await db
      .collection('clientErrors')
      .where('path', '==', `/session/${sessionId}`)
      .get();
    expect(reports.docs.map((d) => d.get('message'))).toEqual([
      'The face froze or never showed; Long waits — Froze after a few minutes',
    ]);
    expect(reports.docs[0]!.get('kind')).toBe('resident.issue');
    // No issues: no report. Someone else's session: not found.
    const { sessionId: s2 } = await startSession(db, resident, { scenarioId: htn.id });
    await saveReflection(db, resident, { sessionId: s2, rating: 'ok' });
    expect(
      (await db.collection('clientErrors').where('path', '==', `/session/${s2}`).get()).size,
    ).toBe(0);
    await expect(
      saveReflection(db, otherResident, { sessionId, rating: 'rough' }),
    ).rejects.toMatchObject({ code: 'not-found' });
  });
});
