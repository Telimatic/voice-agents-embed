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
  isUsable,
  microphone,
  microphoneStates,
  openPage,
  press,
  setUpCall,
  settle,
  stubTokenRoute,
  token,
} from './fake-call';
import { server } from './room-without-server';

// A call can end at each moment. Then the microphone is off and the room is left.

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

const bar = {
  surface: 'bar',
  Surface: BarAgentClient,
  start: 'Chat with Agent',
  end: /^End Call/,
  microphoneButton: () => button('Toggle microphone'),
  refused: CONNECT_ERROR,
};
const popup = {
  surface: 'popup',
  Surface: PopupAgentClient,
  start: 'Start call',
  end: 'End call',
  microphoneButton: () => button('Toggle microphone'),
  refused: CONNECT_ERROR,
};
const playground = {
  surface: 'playground',
  Surface: PlaygroundAgentClient,
  start: 'Start Call',
  end: 'End Session',
  // The first of the buttons that have only an icon.
  microphoneButton: () => screen.getAllByRole('button', { name: '' })[0],
  refused: 'Encountered an error with your media devices',
};

describe.each([bar, popup, playground])(
  'a call: $surface',
  ({ Surface, start, end, microphoneButton, refused }) => {
    const askedForMicrophone = () =>
      waitFor(() => expect(microphone.ask).toHaveBeenCalled(), HANG_GUARD);
    const microphoneInTheRoom = (calls = 1) =>
      waitFor(() => expect(server.publish).toHaveBeenCalledTimes(calls), HANG_GUARD);

    it('stops a microphone that the browser gives after the end', async () => {
      const question = gate();
      microphone.ask.mockReturnValueOnce(question.passed);
      stubTokenRoute(token('press'));
      await openPage(Surface);

      await press(button(start));
      await askedForMicrophone();
      await press(button(end));
      expect(server.leave).toHaveBeenCalledOnce();
      await settle(() => question.open());

      await waitFor(() => expect(microphoneStates()).toEqual(['ended']), HANG_GUARD);
      expect(server.publish).not.toHaveBeenCalled();
    });

    it('says nothing when the visitor refuses the microphone after the end', async () => {
      const question = gate();
      microphone.ask.mockReturnValueOnce(question.passed);
      stubTokenRoute(token('press'));
      await openPage(Surface);

      await press(button(start));
      await askedForMicrophone();
      await press(button(end));
      await settle(() => question.fail(new DOMException('no', 'NotAllowedError')));

      expect(isUsable(button(start))).toBe(true);
      expect(screen.queryByText(refused)).toBeNull();
    });

    it('stops a microphone that is on its way into the room at the end', async () => {
      server.publish.mockReturnValueOnce(gate().passed);
      stubTokenRoute(token('press'));
      await openPage(Surface);

      await press(button(start));
      await microphoneInTheRoom();
      expect(microphoneStates()).toEqual(['live']);
      await press(button(end));

      expect(microphoneStates()).toEqual(['ended']);
    });

    it('stops a microphone that does not get into the room', async () => {
      server.publish.mockRejectedValueOnce(new Error('not allowed'));
      stubTokenRoute(token('press'));
      await openPage(Surface);

      await press(button(start));
      await microphoneInTheRoom();

      await waitFor(() => expect(microphoneStates()).toEqual(['ended']), HANG_GUARD);
    });

    it('is over when the page removes the widget', async () => {
      stubTokenRoute(token('press'));
      const page = await openPage(Surface);
      await press(button(start));
      await microphoneInTheRoom();

      await settle(() => page.unmount());

      expect(server.leave).toHaveBeenCalledOnce();
      expect(microphoneStates()).toEqual(['ended']);
    });

    it('asks for no token when the agent ends it', async () => {
      const route = stubTokenRoute(token('press'));
      await openPage(Surface);
      await press(button(start));
      await microphoneInTheRoom();

      await act(() => server.endCall());

      expect(isUsable(button(start))).toBe(true);
      expect(route).toHaveBeenCalledOnce();
    });

    it('starts after the room of the last call is left', async () => {
      const leaving = gate();
      server.leave.mockReturnValueOnce(leaving.passed);
      stubTokenRoute(token('first'), token('second'));
      await openPage(Surface);
      await press(button(start));
      await microphoneInTheRoom();

      await press(button(end));
      await press(button(start));
      expect(server.connect).toHaveBeenCalledTimes(1);
      await settle(() => leaving.open());

      await microphoneInTheRoom(2);
      expect(server.connect.mock.calls).toEqual([
        [SERVER_URL, 'first'],
        [SERVER_URL, 'second'],
      ]);
      expect(isUsable(button(end))).toBe(true);
      expect(microphoneStates()).toEqual(['ended', 'live']);
    });

    it('asks for one microphone, also when the visitor presses the microphone button', async () => {
      const question = gate();
      microphone.ask.mockReturnValueOnce(question.passed);
      stubTokenRoute(token('press'));
      await openPage(Surface);
      await press(button(start));
      await askedForMicrophone();

      await press(microphoneButton());
      await settle(() => question.open());

      await microphoneInTheRoom();
      expect(microphone.ask).toHaveBeenCalledOnce();
    });

    it('mutes the microphone with its button', async () => {
      stubTokenRoute(token('press'));
      await openPage(Surface);
      await press(button(start));
      await microphoneInTheRoom();

      await press(microphoneButton());

      await waitFor(() => expect(microphone.tracks[0].enabled).toBe(false), HANG_GUARD);
      expect(microphone.ask).toHaveBeenCalledOnce();
    });

    it('says that the microphone was refused', async () => {
      microphone.ask.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
      stubTokenRoute(token('press'));
      await openPage(Surface);

      await press(button(start));

      expect(await screen.findByText(refused, {}, HANG_GUARD)).toBeTruthy();
    });
  }
);

describe.each([bar, popup])('the end while the room opens: $surface', ({ Surface, start, end }) => {
  it.each([
    {
      then: 'the room does not open',
      happens: (room: ReturnType<typeof gate>) => room.fail(new Error('left')),
    },
    {
      then: 'the room opens all the same',
      happens: (room: ReturnType<typeof gate>) => room.open(),
    },
  ])('leaves the room at once, with no microphone and no error: $then', async ({ happens }) => {
    const room = gate();
    server.connect.mockReturnValueOnce(room.passed);
    stubTokenRoute(token('press'));
    await openPage(Surface);

    await press(button(start));
    await waitFor(() => expect(server.connect).toHaveBeenCalled(), HANG_GUARD);
    await press(button(end));
    expect(server.leave).toHaveBeenCalledOnce();
    await settle(() => happens(room));

    expect(microphone.ask).not.toHaveBeenCalled();
    expect(screen.queryByText(CONNECT_ERROR)).toBeNull();
  });
});

describe('the microphone button of the bar', () => {
  it('asks for nothing before the visitor is in the room', async () => {
    stubTokenRoute(token('first call'), () => new Promise(() => {}));
    await openPage(BarAgentClient);
    await press(button(bar.start));
    await waitFor(() => expect(server.publish).toHaveBeenCalled(), HANG_GUARD);
    await press(button(bar.end));
    microphone.ask.mockClear();
    await press(button(bar.start));

    await press(bar.microphoneButton());

    expect(microphone.ask).not.toHaveBeenCalled();
  });

  it('asks again after the visitor refused', async () => {
    microphone.ask.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
    stubTokenRoute(token('press'));
    await openPage(BarAgentClient);
    await press(button(bar.start));
    const error = await screen.findByText(CONNECT_ERROR, {}, HANG_GUARD);
    await press(within(error.parentElement!.parentElement!).getByRole('button'));

    await press(bar.microphoneButton());

    await waitFor(() => expect(server.publish).toHaveBeenCalledOnce(), HANG_GUARD);
    expect(microphoneStates()).toEqual(['live']);
  });
});
