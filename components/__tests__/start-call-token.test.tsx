import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// eslint-plugin-import cannot follow @testing-library/react's export map; these are exported
// and resolve at runtime.
// eslint-disable-next-line import/named
import { act, screen, waitFor, within } from '@testing-library/react';
import BarAgentClient from '@/components/embed-iframe/agent-client';
import PlaygroundAgentClient from '@/components/embed-playground/agent-client';
import PopupAgentClient from '@/components/embed-popup/agent-client';
import {
  CONNECT_ERROR,
  HANG_GUARD,
  SERVER_URL,
  button,
  cleanUpCall,
  gate,
  held,
  isUsable,
  microphone,
  offline,
  openPage,
  press,
  setUpCall,
  settle,
  stubTokenRoute,
  token,
} from './fake-call';
import { server } from './room-without-server';

// A visitor can press the button long after the page opened, and the token is valid for 15
// minutes only. So a call starts with a token that was asked for at the press.

vi.mock('livekit-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('livekit-client')>();
  const { withoutServer } = await import('./room-without-server');
  return { ...actual, Room: withoutServer(actual) };
});
// Parts that need a real audio device or layout. None of them is what this file tests.
vi.mock('@livekit/components-react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@livekit/components-react')>()),
  BarVisualizer: () => null,
}));
vi.mock('@/components/livekit/device-select', () => ({ DeviceSelect: () => null }));
vi.mock('@/components/embed-playground/mic-selector', () => ({ MicSelector: () => null }));
vi.mock('@/components/embed-popup/transcript', () => ({ Transcript: () => null }));
vi.mock('@/hooks/useDebug', () => ({ useDebugMode: () => {} }));

beforeEach(setUpCall);
afterEach(cleanUpCall);

describe.each([
  { surface: 'bar', Surface: BarAgentClient, start: 'Chat with Agent' },
  { surface: 'popup', Surface: PopupAgentClient, start: 'Start call' },
  { surface: 'playground', Surface: PlaygroundAgentClient, start: 'Start Call' },
])('the start of a call: $surface', ({ Surface, start }) => {
  it('asks for a token at the press, and not when the page opens', async () => {
    const route = stubTokenRoute(token('press'));
    await openPage(Surface);
    expect(route).not.toHaveBeenCalled();

    await press(button(start));

    await waitFor(() => expect(server.connect).toHaveBeenCalled(), HANG_GUARD);
    expect(server.connect.mock.calls).toEqual([[SERVER_URL, 'press']]);
  });

  it('turns the microphone on when the visitor is in the room, and not before', async () => {
    const late = held(token('press'));
    const room = gate();
    server.connect.mockReturnValueOnce(room.passed);
    stubTokenRoute(late.answer);
    await openPage(Surface);

    await press(button(start));
    expect(microphone.ask).not.toHaveBeenCalled();
    await settle(() => late.open());
    await waitFor(() => expect(server.connect).toHaveBeenCalled(), HANG_GUARD);
    expect(microphone.ask).not.toHaveBeenCalled();
    await settle(() => room.open());

    await waitFor(() => expect(server.publish).toHaveBeenCalled(), HANG_GUARD);
  });
});

describe.each([
  { surface: 'bar', Surface: BarAgentClient, start: 'Chat with Agent', end: /^End Call/ },
  { surface: 'popup', Surface: PopupAgentClient, start: 'Start call', end: 'End call' },
])('a call that ends before the token comes: $surface', ({ Surface, start, end }) => {
  it('takes the press on End at once, and does not use the token', async () => {
    const late = held(token('late'));
    const route = stubTokenRoute(late.answer, token('next call'));
    await openPage(Surface);

    await press(button(start));
    await press(button(end));
    expect(isUsable(button(start))).toBe(true);
    expect(route.mock.calls[0][1].signal?.aborted).toBe(true);
    await settle(() => late.open());
    expect(microphone.ask).not.toHaveBeenCalled();

    await press(button(start));
    await waitFor(() => expect(server.connect).toHaveBeenCalled(), HANG_GUARD);
    expect(server.connect.mock.calls).toEqual([[SERVER_URL, 'next call']]);
  });

  it('keeps the next call when the request of this one fails', async () => {
    const late = held(offline);
    stubTokenRoute(late.answer, token('next call'));
    await openPage(Surface);

    await press(button(start));
    await press(button(end));
    await press(button(start));
    await waitFor(() => expect(server.connect).toHaveBeenCalled(), HANG_GUARD);
    await settle(() => late.open());

    expect(isUsable(button(end))).toBe(true);
    expect(screen.queryByText(CONNECT_ERROR)).toBeNull();
  });
});

describe('a call with no token', () => {
  const closeError = (title: string) =>
    within(screen.getByText(title).parentElement!.parentElement!).getByRole('button');

  it('shows the failed request in the popup', async () => {
    stubTokenRoute(offline);
    await openPage(PopupAgentClient);

    await press(button('Start call'));

    expect(await screen.findByText(CONNECT_ERROR, {}, HANG_GUARD)).toBeTruthy();
  });

  it('shows the failed request in the bar, and the next press asks again', async () => {
    stubTokenRoute(offline, token('second press'));
    await openPage(BarAgentClient);

    await press(button('Chat with Agent'));
    await press(closeError(CONNECT_ERROR));
    expect(server.connect).not.toHaveBeenCalled();
    expect(microphone.ask).not.toHaveBeenCalled();
    await press(button('Chat with Agent'));

    await waitFor(() => expect(server.connect).toHaveBeenCalled(), HANG_GUARD);
    expect(server.connect.mock.calls).toEqual([[SERVER_URL, 'second press']]);
  });

  it('shows the failed request in the playground, and the next press asks again', async () => {
    stubTokenRoute(offline, token('second press'));
    await openPage(PlaygroundAgentClient);

    await press(button('Start Call'));
    expect(screen.getByText(CONNECT_ERROR)).toBeTruthy();
    await press(button('Try Again'));
    await press(button('Start Call'));

    await waitFor(() => expect(server.connect).toHaveBeenCalled(), HANG_GUARD);
    expect(server.connect.mock.calls).toEqual([[SERVER_URL, 'second press']]);
  });

  it('gives up after 20 seconds with no answer in the bar, and the next press asks again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stubTokenRoute(held(offline).answer, token('second press'));
    await openPage(BarAgentClient);

    await press(button('Chat with Agent'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(screen.getByText('Could not reach the service.')).toBeTruthy();
    expect(microphone.ask).not.toHaveBeenCalled();
    await press(closeError('Session ended'));
    await press(button('Chat with Agent'));

    expect(server.connect.mock.calls).toEqual([[SERVER_URL, 'second press']]);
  });

  it('gives up after 10 seconds with no answer in the popup, and uses no token after that', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const late = held(token('late'));
    const route = stubTokenRoute(late.answer, token('second press'));
    await openPage(PopupAgentClient);

    await press(button('Start call'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(screen.getByText('Could not reach the service.')).toBeTruthy();
    await settle(() => late.open());
    expect(route).toHaveBeenCalledOnce();
    expect(server.connect).not.toHaveBeenCalled();
    await press(button('End call'));
    await press(button('Start call'));

    expect(server.connect.mock.calls).toEqual([[SERVER_URL, 'second press']]);
  });

  it('keeps a call in the popup whose agent is late', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    stubTokenRoute(token('press'));
    await openPage(PopupAgentClient);

    await press(button('Start call'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(server.publish).toHaveBeenCalledOnce();
    expect(server.leave).not.toHaveBeenCalled();
  });
});
