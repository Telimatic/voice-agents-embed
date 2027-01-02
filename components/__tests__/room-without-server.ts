import { vi } from 'vitest';

// Only types of livekit-client here: the tests use this file to make the mock of that module.
type LiveKit = typeof import('livekit-client');

/** What a test decides about the server. Each answer is a promise that the test can hold. */
export const server = {
  /** The visitor comes in when it resolves. */
  connect: vi.fn<(url: string, token: string) => Promise<void>>(),
  /** The room is left when it resolves. */
  leave: vi.fn<() => Promise<void>>(),
  /** The microphone is in the room when it resolves. */
  publish: vi.fn<() => Promise<void>>(),
  /** Ends the call from the other side. */
  endCall: async () => {},
};

/** The real room, but for the connection to a server. */
export function withoutServer({
  ConnectionState,
  LocalTrackPublication,
  ParticipantEvent,
  Room,
  RoomEvent,
  Track,
}: LiveKit) {
  return class extends Room {
    constructor() {
      super();
      const participant = this.localParticipant;
      participant.on(ParticipantEvent.MediaDevicesError, (error) =>
        this.emit(RoomEvent.MediaDevicesError, error)
      );
      participant.publishTrack = async (track) => {
        await server.publish();
        const publication = new LocalTrackPublication(
          Track.Kind.Audio,
          { sid: 'TR_microphone', audioFeatures: [] } as never,
          track as never
        );
        publication.source = Track.Source.Microphone;
        participant.trackPublications.set(publication.trackSid, publication);
        participant.emit(ParticipantEvent.LocalTrackPublished, publication);
        return publication;
      };
      server.endCall = () => this.disconnect();
    }

    private move(state: (typeof ConnectionState)[keyof typeof ConnectionState]) {
      this.state = state;
      this.emit(RoomEvent.ConnectionStateChanged, state);
      if (state === ConnectionState.Disconnected) {
        this.localParticipant.trackPublications.clear();
        this.emit(RoomEvent.Disconnected);
      }
    }

    connect = async (url: string, token: string) => {
      this.move(ConnectionState.Connecting);
      try {
        await server.connect(url, token);
      } catch (error) {
        if (this.state === ConnectionState.Connecting) {
          this.move(ConnectionState.Disconnected);
        }
        throw error;
      }
      if (this.state === ConnectionState.Connecting) {
        this.localParticipant.setPermissions({ canPublish: true, canPublishSources: [] } as never);
        this.move(ConnectionState.Connected);
      }
    };

    private leaving: Promise<void> | undefined;
    disconnect = async () => {
      if (this.state === ConnectionState.Disconnected) {
        return;
      }
      this.leaving ??= server.leave().then(() => {
        this.leaving = undefined;
        this.move(ConnectionState.Disconnected);
      });
      await this.leaving;
    };
  };
}
