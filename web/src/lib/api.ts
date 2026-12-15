import type { ScenarioAvatar } from '@plainspeak/shared';
import { httpsCallable } from 'firebase/functions';
import type { CustomLiveVoice, LiveVoiceChoice, Role, ScenarioStatus } from '@plainspeak/shared';
import { functions } from './firebase';

type ClaimResult = { status: 'ok'; role: Role; programId: string } | { status: 'not_invited' };

export const api = {
  claimInvite: httpsCallable<void, ClaimResult>(functions, 'claimInvite'),
  acceptConsent: httpsCallable<{ version: number; name: string }, void>(functions, 'acceptConsent'),
  /** Someone who signed up before we asked for a name chooses it. */
  setDisplayName: httpsCallable<{ name: string }, void>(functions, 'setDisplayName'),
  createInvite: httpsCallable<
    { email: string; role: Role; name?: string },
    { email: string; role: Role }
  >(functions, 'createInvite'),
  revokeInvite: httpsCallable<{ email: string }, void>(functions, 'revokeInvite'),
  setScenarioStatus: httpsCallable<
    { scenarioId: string; status: ScenarioStatus },
    { scenarioId: string; status: ScenarioStatus }
  >(functions, 'setScenarioStatus'),
  setScenarioTtsVoice: httpsCallable<
    { scenarioId: string; voice: string | null },
    { scenarioId: string; voice: string | null }
  >(functions, 'setScenarioTtsVoice'),
  setScenarioAvatar: httpsCallable<
    { scenarioId: string; faces: Record<string, string>; background?: string },
    { scenarioId: string; avatar: ScenarioAvatar | null }
  >(functions, 'setScenarioAvatar'),
  listTtsVoices: httpsCallable<
    { pronouns: string },
    { voices: { id: string; name: string; description: string }[] }
  >(functions, 'listTtsVoices'),
  ttsSample: httpsCallable<{ voice: string }, { mp3: string }>(functions, 'ttsSample'),
  setReminders: httpsCallable<{ on: boolean; token?: string }, { on: boolean; phones: number }>(
    functions,
    'setReminders',
  ),
  setScenarioVoice: httpsCallable<
    { scenarioId: string; voice: LiveVoiceChoice | null },
    { scenarioId: string; voice: LiveVoiceChoice | null }
  >(functions, 'setScenarioVoice'),
  setCustomLiveVoices: httpsCallable<{ voices: CustomLiveVoice[] }, { voices: CustomLiveVoice[] }>(
    functions,
    'setCustomLiveVoices',
  ),
};

/** Friendly text for Firebase errors. Never shows raw codes to users. */
/**
 * The request never got an answer back to the phone (a dropped signal). The
 * server may well have finished it. Firebase reports this as a bare
 * "internal" with no status.
 */
export function isConnectionError(e: unknown): boolean {
  const code =
    typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : '';
  const message =
    typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
  if (code === 'auth/network-request-failed') return true;
  return code === 'functions/internal' && /^internal(\s*\[0\])?$/i.test(message.trim());
}

export function friendlyError(e: unknown): string {
  const code =
    typeof e === 'object' && e && 'code' in e ? String((e as { code: unknown }).code) : '';
  const message =
    typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : '';
  if (isConnectionError(e))
    return 'Lost the connection to the server. Check your signal, then try again. Nothing you said is lost.';
  if (code.startsWith('functions/') && message) return message;
  switch (code) {
    case 'auth/invalid-email':
      return 'That email address doesn’t look right.';
    case 'auth/invalid-action-code':
    case 'auth/expired-action-code':
      return 'That sign-in link has expired or was already used. Request a new one.';
    case 'auth/network-request-failed':
      return 'Can’t reach the server. Check your connection and try again.';
    default:
      return 'Something went wrong. Please try again.';
  }
}
