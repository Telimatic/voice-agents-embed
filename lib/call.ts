import { type LocalTrack, ParticipantEvent, type Room, RoomEvent } from 'livekit-client';
import type { ConnectionDetails } from '@/app/api/connection-details/route';

export type CallStep = 'token' | 'room' | 'microphone';

export interface CallHandlers {
  /** Asks for the token of this call. The signal says that the call has ended. */
  getConnectionDetails: (ended: AbortSignal) => Promise<ConnectionDetails>;
  /** The visitor is in the room. The microphone comes next. */
  onConnected?: () => void;
  /** The agent, the server or the network ended the call. */
  onDisconnected: () => void;
  onError: (error: Error, step: CallStep) => void;
}

/** What asks for the microphone of the call in a room, from the moment that the visitor is in it. */
const microphoneRequests = new WeakMap<Room, () => Promise<void>>();

/**
 * Starts a call in this room and returns the function that ends it. One step follows the other:
 * leave the room of the last call, get a token, open the room, turn the microphone on. The end can
 * come at each step: the next step does not start, the microphone stops and the room is left.
 */
export function startCall(
  room: Room,
  { getConnectionDetails, onConnected, onDisconnected, onError }: CallHandlers
) {
  const call = new AbortController();
  const ended = call.signal;

  // One request at a time: a press on the microphone button while one is open waits for that one.
  let request: Promise<void> | undefined;
  const askForMicrophone = () =>
    (request ??= turnMicrophoneOn(room, ended).finally(() => {
      request = undefined;
    }));

  const start = async () => {
    let step: CallStep = 'token';
    try {
      // Comes back at once, but for a start that follows an end: that room can still be closing.
      await room.disconnect();
      const { serverUrl, participantToken } = await getConnectionDetails(ended);
      if (ended.aborted) {
        return;
      }

      step = 'room';
      await room.connect(serverUrl, participantToken);
      if (ended.aborted) {
        return;
      }
      room.on(RoomEvent.Disconnected, onDisconnected);
      onConnected?.();

      step = 'microphone';
      microphoneRequests.set(room, askForMicrophone);
      await askForMicrophone();
    } catch (error) {
      if (!ended.aborted) {
        onError(error as Error, step);
      }
    }
  };
  start();

  return () => {
    call.abort();
    microphoneRequests.delete(room);
    room.off(RoomEvent.Disconnected, onDisconnected);
    room.disconnect();
  };
}

/**
 * Asks for the microphone again, for a visitor who refused it first. Does nothing before the visitor
 * is in the room, because the call asks for it there.
 */
export async function requestMicrophone(room: Room) {
  await microphoneRequests.get(room)?.();
}

/** The browser can give the microphone at any time, also after the end of the call: then it stops at once. */
async function turnMicrophoneOn(room: Room, ended: AbortSignal) {
  const { localParticipant } = room;

  let track: LocalTrack;
  try {
    [track] = await localParticipant.createTracks({ audio: true });
  } catch (error) {
    if (!ended.aborted) {
      localParticipant.emit(ParticipantEvent.MediaDevicesError, error as Error, 'audioinput');
    }
    throw error;
  }

  if (ended.aborted) {
    track.stop();
    return;
  }
  // The room stops only a microphone that is already published.
  ended.addEventListener('abort', () => track.stop(), { once: true });
  try {
    await localParticipant.publishTrack(track);
  } catch (error) {
    track.stop();
    throw error;
  }
}
