import type { ComponentType } from 'react';
import { LocalParticipant } from 'livekit-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-plugin-import cannot follow @testing-library/react's export map; these are exported
// and resolve at runtime.
// eslint-disable-next-line import/named
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { APP_CONFIG_DEFAULTS } from '@/app-config';
import BarAgentClient from '@/components/embed-iframe/agent-client';
import PlaygroundAgentClient from '@/components/embed-playground/agent-client';
import PopupAgentClient from '@/components/embed-popup/agent-client';
import { stubNavigator } from '@/hooks/__tests__/fake-room';
import type { AppConfig } from '@/lib/types';

// A visitor can press the button long after the page opened, and the token is valid for 15
// minutes only. So a call starts with a token that was asked for at the press.

// The real room, but for the connection to a server: that one is a property of each room.
const { connect } = vi.hoisted(() => ({
  connect: vi.fn<(url: string, token: string) => Promise<void>>(),
}));
vi.mock('livekit-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('livekit-client')>();
  return {
    ...actual,
    Room: class extends actual.Room {
      connect = connect;
    },
  };
});
// Parts that need a real audio device or layout. None of them is what this file tests.
vi.mock('@livekit/components-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@livekit/components-react')>()),
  BarVisualizer: () => null,
}));
vi.mock('@/components/livekit/device-select', () => ({ DeviceSelect: () => null }));
vi.mock('@/components/embed-popup/transcript', () => ({ Transcript: () => null }));
vi.mock('@/hooks/useDebug', () => ({ useDebugMode: () => {} }));

const SERVER_URL = 'wss://livekit.example';
// Only for a call that never starts: no test needs this long when it passes.
const HANG_GUARD = { timeout: 30_000 };
vi.setConfig({ testTimeout: 60_000 });

type Answer = () => Promise<{ json: () => Promise<unknown> }>;

const token =
  (participantToken: string): Answer =>
  async () => ({
    json: async () => ({
      serverUrl: SERVER_URL,
      roomName: 'room',
      participantName: 'Guest',
      participantToken,
    }),
  });
const offline: Answer = async () => {
  throw new TypeError('Failed to fetch');
};
const neverAnswers: Answer = () => new Promise(() => {});
/** An answer that the test lets go by hand. */
function held(answer: Answer) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { answer: (() => gate.then(answer)) as Answer, release: () => release() };
}

/** What the visitor's microphone was asked to do. */
const microphone = () => vi.mocked(LocalParticipant.prototype.setMicrophoneEnabled);

/** The token route: one answer for each request. */
function stubTokenRoute(...answers: Answer[]) {
  const route = vi.fn<Answer>(async () => {
    throw new Error('the test planned no answer for this request');
  });
  answers.forEach((answer) => route.mockImplementationOnce(answer));
  vi.stubGlobal('fetch', route);
  return route;
}

async function openPage(Surface: ComponentType<{ appConfig: AppConfig }>) {
  await act(async () => {
    render(<Surface appConfig={APP_CONFIG_DEFAULTS} />);
  });
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const isUsable = (element: HTMLElement) => element.closest('[inert]') === null;

/** Presses the button until the surface takes it: the popup takes no press while it opens or closes. */
async function pressUntilTaken(name: string) {
  await waitFor(() => {
    fireEvent.click(button(name));
    const stillThere = screen.queryByRole('button', { name });
    expect(stillThere !== null && isUsable(stillThere)).toBe(false);
  }, HANG_GUARD);
}

/** From now on `connect` waits until the test lets the visitor into the room. */
function holdTheRoom() {
  let enter = () => {};
  connect.mockReturnValue(
    new Promise<void>((resolve) => {
      enter = resolve;
    })
  );
  return { enter: () => enter() };
}

/** A press that a visitor can do too: an inert button takes none. */
async function press(element: HTMLElement) {
  expect(isUsable(element)).toBe(true);
  await act(async () => {
    fireEvent.click(element);
  });
}

beforeEach(() => {
  stubNavigator({ capable: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(LocalParticipant.prototype, 'setMicrophoneEnabled').mockResolvedValue(undefined);
  connect.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const CONNECT_ERROR = 'There was an error connecting to the agent';

describe.each([
  { surface: 'bar', Surface: BarAgentClient, start: 'Chat with Agent' },
  { surface: 'popup', Surface: PopupAgentClient, start: 'Start call' },
  { surface: 'playground', Surface: PlaygroundAgentClient, start: 'Start Call' },
])('the token of a call: $surface', ({ Surface, start }) => {
  it('is asked for at the press, and not when the page opens', async () => {
    const route = stubTokenRoute(token('press'));
    await openPage(Surface);
    expect(route).not.toHaveBeenCalled();

    await pressUntilTaken(start);

    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    expect(connect.mock.calls).toEqual([[SERVER_URL, 'press']]);
  });
});

describe.each([
  { surface: 'bar', Surface: BarAgentClient, start: 'Chat with Agent' },
  { surface: 'popup', Surface: PopupAgentClient, start: 'Start call' },
])('the microphone of a call: $surface', ({ Surface, start }) => {
  it('goes on when the visitor is in the room, and not before', async () => {
    const late = held(token('press'));
    const room = holdTheRoom();
    stubTokenRoute(late.answer);
    await openPage(Surface);

    await pressUntilTaken(start);
    expect(microphone()).not.toHaveBeenCalled();
    await act(async () => late.release());
    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    expect(microphone()).not.toHaveBeenCalled();
    await act(async () => room.enter());

    await waitFor(() => expect(microphone()).toHaveBeenCalled(), HANG_GUARD);
    expect(microphone().mock.calls[0][0]).toBe(true);
  });
});

describe('the popup, closed before the call started', () => {
  const open = () => pressUntilTaken('Start call');
  const close = () => pressUntilTaken('End call');

  it('does not use the token that comes after that', async () => {
    const late = held(token('late'));
    stubTokenRoute(late.answer, token('next call'));
    await openPage(PopupAgentClient);

    await open();
    await close();
    await act(async () => late.release());
    expect(microphone()).not.toHaveBeenCalled();

    await open();
    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    expect(connect.mock.calls).toEqual([[SERVER_URL, 'next call']]);
  });

  it('leaves the microphone off when the room opens after that', async () => {
    const room = holdTheRoom();
    stubTokenRoute(token('press'));
    await openPage(PopupAgentClient);

    await open();
    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    await close();
    await act(async () => room.enter());

    expect(microphone()).not.toHaveBeenCalled();
  });

  it('shows no error on the next call when the request fails after that', async () => {
    const late = held(offline);
    stubTokenRoute(late.answer, token('next call'));
    await openPage(PopupAgentClient);

    await open();
    await close();
    await open();
    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    await act(async () => late.release());

    expect(screen.queryByText(CONNECT_ERROR)).toBeNull();
  });

  it('shows a request that fails while it is open', async () => {
    stubTokenRoute(offline);
    await openPage(PopupAgentClient);

    await open();

    expect(await screen.findByText(CONNECT_ERROR, {}, HANG_GUARD)).toBeTruthy();
  });
});

describe('the bar between the press and the call', () => {
  const startButton = () => button('Chat with Agent');
  const endButton = () => button(/^End Call/);
  const closeError = (title: string) =>
    within(screen.getByText(title).parentElement!.parentElement!).getByRole('button');

  it('shows a failed request, and the next press asks again', async () => {
    stubTokenRoute(offline, token('second press'));
    await openPage(BarAgentClient);

    await press(startButton());
    await press(closeError(CONNECT_ERROR));
    expect(connect).not.toHaveBeenCalled();
    expect(microphone()).not.toHaveBeenCalled();
    await press(startButton());

    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    expect(connect.mock.calls).toEqual([[SERVER_URL, 'second press']]);
  });

  it('shows the call at once, and End stops a call whose token is on its way', async () => {
    const late = held(token('late'));
    stubTokenRoute(late.answer, token('next call'));
    await openPage(BarAgentClient);

    await press(startButton());
    expect(isUsable(startButton())).toBe(false);
    await press(endButton());
    expect(isUsable(startButton())).toBe(true);

    // The token of the ended call comes now, before the next call starts.
    await act(async () => late.release());
    expect(microphone()).not.toHaveBeenCalled();
    await press(startButton());
    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    expect(connect.mock.calls).toEqual([[SERVER_URL, 'next call']]);
  });

  it('keeps the next call when the request of an ended call fails', async () => {
    const late = held(offline);
    stubTokenRoute(late.answer, token('next call'));
    await openPage(BarAgentClient);

    await press(startButton());
    await press(endButton());
    await press(startButton());
    await waitFor(() => expect(connect).toHaveBeenCalled(), HANG_GUARD);
    await act(async () => late.release());

    expect(isUsable(endButton())).toBe(true);
    expect(screen.queryByText(CONNECT_ERROR)).toBeNull();
  });

  it('gives up after 20 seconds with no answer, and the next press asks again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stubTokenRoute(neverAnswers, token('second press'));
    await openPage(BarAgentClient);

    await press(startButton());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(screen.getByText('Could not reach the service.')).toBeTruthy();
    expect(microphone()).not.toHaveBeenCalled();
    await press(closeError('Session ended'));
    await press(startButton());

    expect(connect.mock.calls).toEqual([[SERVER_URL, 'second press']]);
  });
});
