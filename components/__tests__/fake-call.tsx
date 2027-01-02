import type { ComponentType } from 'react';
import { expect, vi } from 'vitest';
// eslint-plugin-import cannot follow @testing-library/react's export map; these are exported
// and resolve at runtime.
// eslint-disable-next-line import/named
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { APP_CONFIG_DEFAULTS } from '@/app-config';
import { stubNavigator } from '@/hooks/__tests__/fake-room';
import type { AppConfig } from '@/lib/types';
import { server } from './room-without-server';

export const SERVER_URL = 'wss://livekit.example';
export const CONNECT_ERROR = 'There was an error connecting to the agent';
// Only for a call that never starts: no test needs this long when it passes.
export const HANG_GUARD = { timeout: 30_000 };
vi.setConfig({ testTimeout: 60_000 });

/** Something that the test lets happen by hand. */
export function gate() {
  let open = () => {};
  let fail: (error: Error) => void = () => {};
  const passed = new Promise<void>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  return { passed, open, fail };
}

type Answer = (
  url: string,
  init: { signal?: AbortSignal }
) => Promise<{ json: () => Promise<unknown> }>;

export const token =
  (participantToken: string): Answer =>
  async () => ({
    json: async () => ({
      serverUrl: SERVER_URL,
      roomName: 'room',
      participantName: 'Guest',
      participantToken,
    }),
  });
export const offline: Answer = async () => {
  throw new TypeError('Failed to fetch');
};
/** An answer that the test lets go by hand. */
export function held(answer: Answer) {
  const { passed, open } = gate();
  return { answer: ((...request) => passed.then(() => answer(...request))) as Answer, open };
}

/** The token route: one answer for each request. */
export function stubTokenRoute(...answers: Answer[]) {
  const route = vi.fn<Answer>(async () => {
    throw new Error('the test planned no answer for this request');
  });
  answers.forEach((answer) => route.mockImplementationOnce(answer));
  vi.stubGlobal('fetch', route);
  return route;
}

class FakeMicrophoneTrack extends EventTarget {
  id = 'microphone';
  kind = 'audio';
  enabled = true;
  readyState: 'live' | 'ended' = 'live';
  stop = () => {
    this.readyState = 'ended';
  };
  getSettings = () => ({ deviceId: 'default' });
  getConstraints = () => ({});
}

/** The browser's microphone. A test can hold `ask`, the question to the visitor, or refuse it. */
export const microphone = {
  ask: vi.fn<() => Promise<void>>(),
  tracks: [] as FakeMicrophoneTrack[],
};
export const microphoneStates = () => microphone.tracks.map((track) => track.readyState);

/** Before each test: a server and a browser that say yes to everything. */
export function setUpCall() {
  stubNavigator({ capable: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  server.connect.mockReset().mockResolvedValue(undefined);
  server.leave.mockReset().mockResolvedValue(undefined);
  server.publish.mockReset().mockResolvedValue(undefined);
  microphone.ask.mockReset().mockResolvedValue(undefined);
  microphone.tracks = [];
  vi.stubGlobal('MediaStream', class {});
  Object.assign(navigator.mediaDevices, {
    getUserMedia: async () => {
      await microphone.ask();
      const track = new FakeMicrophoneTrack();
      microphone.tracks.push(track);
      return { getTracks: () => [track] };
    },
  });
}

export function cleanUpCall() {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

export async function openPage(Surface: ComponentType<{ appConfig: AppConfig }>) {
  return act(async () => render(<Surface appConfig={APP_CONFIG_DEFAULTS} />));
}

export const button = (name: string | RegExp) => screen.getByRole('button', { name });
export const isUsable = (element: HTMLElement) => element.closest('[inert]') === null;

/** Lets something happen, and everything that follows from it with no wait in between. */
export async function settle(something: () => void) {
  await act(async () => {
    something();
    await new Promise((resolve) => setImmediate(resolve));
  });
}

/** A press that a visitor can do too: an inert button takes none. */
export async function press(element: HTMLElement) {
  expect(isUsable(element)).toBe(true);
  await settle(() => fireEvent.click(element));
}
