import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { CUSTOM_VOICE_ID, MAX_CUSTOM_VOICES, type CustomLiveVoice } from '@plainspeak/shared';
import { parse, requireFaculty, type Caller } from '../lib/callable.js';

/** Voices faculty designed in OpenAI's voice Playground (prompt-to-voice), by id. */
export const customVoicesInput = z.object({
  voices: z
    .array(
      z.object({
        id: z
          .string()
          .regex(CUSTOM_VOICE_ID, 'A voice id looks like voice_… (from the Playground).'),
        name: z.string().trim().min(1).max(60),
        description: z.string().trim().min(10).max(2000),
        tag: z.enum(['male', 'female', 'neutral']).optional(),
      }),
    )
    .max(MAX_CUSTOM_VOICES),
});

/** Faculty: replace the program's list of designed voices (the app only ever sends the ids to OpenAI). */
export async function setCustomLiveVoices(
  db: Firestore,
  caller: Caller | null,
  data: unknown,
): Promise<{ voices: CustomLiveVoice[] }> {
  const fac = requireFaculty(caller);
  const { voices } = parse(customVoicesInput, data);
  const seen = new Set<string>();
  const clean: CustomLiveVoice[] = [];
  for (const v of voices) {
    if (seen.has(v.id)) continue;
    seen.add(v.id);
    clean.push({
      id: v.id,
      name: v.name,
      description: v.description,
      ...(v.tag ? { tag: v.tag } : {}),
    });
  }
  await db.doc(`programs/${fac.programId}`).update({
    customLiveVoices: clean,
    customLiveVoicesChangedBy: fac.uid,
    customLiveVoicesChangedAt: FieldValue.serverTimestamp(),
  });
  return { voices: clean };
}
