import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SEED_SCENARIOS } from '@plainspeak/shared/seed';

const role = { current: 'resident' as 'resident' | 'faculty' };
vi.mock('../lib/firebase', () => ({ auth: {}, db: {}, functions: {}, usingEmulators: true }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  getDocs: vi.fn(() => new Promise(() => {})),
  doc: vi.fn(),
  getDoc: vi.fn(async () => ({
    data: () => ({
      liveVoiceTags: { stone: 'male' },
      customLiveVoices: [
        {
          id: 'voice_tessa1',
          name: 'Tessa, 30s',
          description: 'A tired adult voice in her 30s.',
          tag: 'female',
        },
      ],
    }),
  })),
}));
vi.mock('../lib/api', () => ({
  api: {
    setScenarioStatus: vi.fn(),
    setScenarioVoice: vi.fn(async () => ({ data: {} })),
    setScenarioTtsVoice: vi.fn(async () => ({ data: {} })),
    setScenarioAvatar: vi.fn(async (i: { faces: Record<string, string> }) => ({
      data: { avatar: Object.values(i.faces).some(Boolean) ? { faces: i.faces } : null },
    })),
    listTtsVoices: vi.fn(async () => ({
      data: {
        voices: [
          { id: '11111111-1111-4111-8111-111111111111', name: 'Walt', description: 'Warm, older' },
          { id: '22222222-2222-4222-8222-222222222222', name: 'Hank', description: 'Gruff' },
        ],
      },
    })),
    ttsSample: vi.fn(async () => ({ data: { mp3: '' } })),
  },
  friendlyError: () => 'x',
}));
vi.mock('../lib/session', () => ({
  sessionApi: { start: () => new Promise(() => {}) }, // the room takes a while
  prewarmConversation: vi.fn(),
}));
const lookupOnServer = vi.fn(async (_term: string) => null);
vi.mock('../lib/jargon', async (orig) => ({
  ...(await orig<typeof import('../lib/jargon')>()),
  lookupOnServer: (t: string) => lookupOnServer(t),
}));
vi.mock('../lib/auth', () => ({
  useAuth: () => ({
    claims: { role: role.current, programId: 'irmc' },
    userDoc: { displayName: 'Tim' },
  }),
}));

let connection: import('../lib/connectionCheck').ConnectionReport | null = null;
vi.mock('../lib/connectionCheck', async (orig) => ({
  ...(await orig<typeof import('../lib/connectionCheck')>()),
  useConnectionCheck: () => connection,
}));

const seed = SEED_SCENARIOS[0]!;
vi.mock('../lib/scenarios', () => ({
  useScenario: (_id: string, isFaculty: boolean) => ({
    status: 'ok',
    detail: {
      summary: { id: seed.id, status: 'draft', currentVersion: '1' },
      briefing: seed.briefing,
      script: isFaculty ? seed.script : null,
    },
  }),
}));

const { Lookup } = await import('./Lookup');
const { Briefing } = await import('./Briefing');

beforeEach(() => {
  role.current = 'resident';
  connection = null;
});

describe('Plain words lookup', () => {
  it('shows a plain swap instantly as you type', () => {
    render(<Lookup />);
    fireEvent.change(screen.getByPlaceholderText(/type a medical word/i), {
      target: { value: 'hypert' },
    });
    expect(screen.getAllByText('hypertension')[0]).toBeInTheDocument();
    expect(screen.getByText('“high blood pressure”')).toBeInTheDocument();
  });

  it('shows abbreviations the way clinicians write them', () => {
    render(<Lookup />);
    const box = screen.getByPlaceholderText(/type a medical word/i);
    const cases: [string, string][] = [
      ['ascvd', 'ASCVD'],
      ['bp', 'BP'],
      ['prn', 'PRN'],
      ['a1c', 'hemoglobin A1c'],
    ];
    for (const [typed, shown] of cases) {
      fireEvent.change(box, { target: { value: typed } });
      expect(screen.getAllByText(shown)[0]).toBeInTheDocument();
    }
    expect(screen.queryByText('ascvd')).toBeNull();
  });

  it('a misspelled word finds the dictionary entry, without asking the server', async () => {
    vi.useFakeTimers();
    try {
      render(<Lookup />);
      fireEvent.change(screen.getByPlaceholderText(/type a medical word/i), {
        target: { value: 'hypertention' },
      });
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
      expect(screen.getAllByText('hypertension')[0]).toBeInTheDocument();
      expect(screen.getByText('“high blood pressure”')).toBeInTheDocument();
      expect(screen.queryByText('Looking…')).toBeNull();
      expect(lookupOnServer).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a word with no close match still asks the server', async () => {
    render(<Lookup />);
    fireEvent.change(screen.getByPlaceholderText(/type a medical word/i), {
      target: { value: 'zzqqxx' },
    });
    await vi.waitFor(() => expect(lookupOnServer).toHaveBeenCalledWith('zzqqxx'));
  });

  it('offers suggestion chips when empty', () => {
    render(<Lookup />);
    fireEvent.click(screen.getByRole('button', { name: 'PRN' }));
    expect(screen.getByText('“as needed”')).toBeInTheDocument();
  });
});

function renderBriefing() {
  return render(
    <MemoryRouter initialEntries={[`/scenario/${seed.id}`]}>
      <Routes>
        <Route path="/scenario/:id" element={<Briefing />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Briefing', () => {
  it('shows residents the briefing but not the hidden script', () => {
    renderBriefing();
    expect(screen.getByText(seed.briefing.persona.name)).toBeInTheDocument();
    expect(screen.getByText(seed.briefing.residentTask)).toBeInTheDocument();
    expect(screen.queryByText(/faculty review/i)).not.toBeInTheDocument();
    expect(screen.queryByText(seed.script.hiddenConcern)).not.toBeInTheDocument();
  });

  it('with no mic: says they’ll type their side; with a mic: talk out loud', () => {
    const { unmount } = renderBriefing();
    expect(
      screen.getByText(/you’ll type your side and .+’s replies show as text/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/You’ll talk out loud/)).toBeNull();
    unmount();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn() },
    });
    try {
      renderBriefing();
      expect(screen.getByText(/You’ll talk out loud/)).toBeInTheDocument();
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    }
  });

  it('a computer with getUserMedia but no mic listed: says they’ll type', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(), enumerateDevices: async () => [{ kind: 'audiooutput' }] },
    });
    try {
      renderBriefing();
      expect(
        await screen.findByText(/you’ll type your side and .+’s replies show as text/i),
      ).toBeInTheDocument();
      expect(screen.queryByText(/You’ll talk out loud/)).toBeNull();
    } finally {
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    }
  });

  it('the mic failed last time: says they’ll type', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(), enumerateDevices: async () => [{ kind: 'audioinput' }] },
    });
    localStorage.setItem('ps.noMic', '1');
    try {
      renderBriefing();
      expect(
        screen.getByText(/you’ll type your side and .+’s replies show as text/i),
      ).toBeInTheDocument();
    } finally {
      localStorage.clear();
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined });
    }
  });

  it('says when the connection is slow, and that it looks good otherwise', () => {
    connection = {
      rttMs: 620,
      downMbps: 0.8,
      effectiveType: '3g',
      saveData: false,
      verdict: 'slow',
      reasons: ['about 0.8 Mbps', 'a 620 ms delay', 'a 3G signal'],
    };
    const { unmount } = renderBriefing();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Your connection is slow right now (about 0.8 Mbps, a 620 ms delay, a 3G signal). Replies may be slow. Wi‑Fi usually helps.',
    );
    // Never blocks: the start button is still there.
    expect(screen.getByRole('button', { name: /start conversation/i })).toBeEnabled();
    unmount();
    connection = {
      rttMs: 80,
      downMbps: 12,
      effectiveType: '4g',
      saveData: false,
      verdict: 'good',
      reasons: [],
    };
    renderBriefing();
    expect(screen.getByText('Your connection looks good.')).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('after Start: a spinner and “Preparing the room…” while the room is set up', async () => {
    renderBriefing();
    fireEvent.click(screen.getByRole('button', { name: /start conversation/i }));
    const status = await screen.findByRole('status', { name: '' });
    expect(status).toHaveTextContent('Preparing the room…');
    expect(status.querySelector('.spinner')).not.toBeNull();
    expect(screen.getByRole('button', { name: /starting/i })).toBeDisabled();
  });

  it('lets faculty give this patient their own standard voice and Simli faces', async () => {
    role.current = 'faculty';
    renderBriefing();
    const { api } = await import('../lib/api');
    const voice = await screen.findByLabelText(/Standard voice \(text-to-speech\)/);
    expect(await screen.findByRole('option', { name: /Walt — Warm, older/ })).toBeInTheDocument();
    expect(screen.getByLabelText(/Live voice \(GPT-Live\)/)).toBeInTheDocument();
    fireEvent.change(voice, { target: { value: '22222222-2222-4222-8222-222222222222' } });
    await vi.waitFor(() =>
      expect(api.setScenarioTtsVoice).toHaveBeenCalledWith({
        scenarioId: seed.id,
        voice: '22222222-2222-4222-8222-222222222222',
      }),
    );
    fireEvent.change(screen.getByLabelText(/Guarded \(start\)/), {
      target: { value: 'aaaaaaaa-0000-4000-8000-000000000001' },
    });
    fireEvent.change(screen.getByLabelText(/^Room/), {
      target: { value: 'aaaaaaaa-0000-4000-8000-000000000003' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save faces' }));
    await vi.waitFor(() =>
      expect(api.setScenarioAvatar).toHaveBeenCalledWith({
        scenarioId: seed.id,
        faces: {
          guarded: 'aaaaaaaa-0000-4000-8000-000000000001',
          at_ease: '',
          happy: '',
          upset: '',
        },
        background: 'aaaaaaaa-0000-4000-8000-000000000003',
      }),
    );
    expect(
      await screen.findByText(/Saved\. New conversations use these faces/),
    ).toBeInTheDocument();
  });

  it('shows faculty the review panel with hidden concern, cues and publish', () => {
    role.current = 'faculty';
    renderBriefing();
    expect(screen.getByText(/faculty review/i)).toBeInTheDocument();
    expect(screen.getByText(seed.script.hiddenConcern)).toBeInTheDocument();
    expect(screen.getByText(seed.script.cueScript[0]!.cue)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /publish to residents/i })).toBeInTheDocument();
  });

  it('lets faculty pick this patient’s GPT-Live voice, showing their voice tags', async () => {
    role.current = 'faculty';
    renderBriefing();
    const pick = screen.getByLabelText(/live voice \(gpt-live\)/i);
    expect(await screen.findByRole('option', { name: 'stone (Male)' })).toBeInTheDocument();
    fireEvent.change(pick, { target: { value: 'stone' } });
    const { api } = await import('../lib/api');
    await vi.waitFor(() =>
      expect(api.setScenarioVoice).toHaveBeenCalledWith({ scenarioId: seed.id, voice: 'stone' }),
    );
    // Designed voices (from Admin) sit in the same picker, by id; they have no recorded sample.
    expect(await screen.findByRole('option', { name: 'Tessa, 30s (Female)' })).toBeInTheDocument();
    fireEvent.change(pick, { target: { value: 'voice_tessa1' } });
    await vi.waitFor(() =>
      expect(api.setScenarioVoice).toHaveBeenCalledWith({
        scenarioId: seed.id,
        voice: 'voice_tessa1',
      }),
    );
    expect(screen.getByText(/no recorded sample yet/)).toBeInTheDocument();
    fireEvent.change(pick, { target: { value: 'stone' } });
    // In the same card as the standard voice and the faces, with its own sample button.
    expect(screen.getByRole('heading', { name: 'Voices and face' })).toBeInTheDocument();
    await vi.waitFor(() =>
      expect(screen.getByRole('button', { name: 'Hear the live voice' })).toBeEnabled(),
    );
  });
});
