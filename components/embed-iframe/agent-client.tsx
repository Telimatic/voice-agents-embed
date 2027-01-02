'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Room, RoomEvent } from 'livekit-client';
import { motion } from 'motion/react';
import { RoomAudioRenderer, RoomContext, StartAudio } from '@livekit/components-react';
import { PhoneIcon, XIcon } from '@phosphor-icons/react';
import type { ConnectionDetails } from '@/app/api/connection-details/route';
import useConnectionDetails from '@/hooks/use-connection-details';
import type { AppConfig, EmbedErrorDetails } from '@/lib/types';
import { Button } from '../ui/button';
import { SessionView } from './session-view';
import { WelcomeView } from './welcome-view';

const MotionWelcomeView = motion.create(WelcomeView);
const MotionSessionView = motion.create(SessionView);

interface AppProps {
  appConfig: AppConfig;
}

function EmbedAgentClient({ appConfig }: AppProps) {
  const room = useMemo(() => new Room(), []);
  const [sessionStarted, setSessionStarted] = useState(false);
  // TLZ-561: the inline bar has no screenshare UI (and the customer's iframe usually does
  // not grant display-capture), so it never reports this browser as able to share.
  const { refreshConnectionDetails } = useConnectionDetails(appConfig, { screenshareUi: false });

  const [currentError, setCurrentError] = useState<EmbedErrorDetails | null>(null);

  useEffect(() => {
    const onDisconnected = () => {
      setSessionStarted(false);
    };
    const onMediaDevicesError = (error: Error) => {
      setCurrentError({
        title: 'Encountered an error with your media devices',
        description: `${error.name}: ${error.message}`,
      });
    };
    room.on(RoomEvent.MediaDevicesError, onMediaDevicesError);
    room.on(RoomEvent.Disconnected, onDisconnected);
    return () => {
      room.off(RoomEvent.Disconnected, onDisconnected);
      room.off(RoomEvent.MediaDevicesError, onMediaDevicesError);
    };
  }, [room]);

  const endSession = useCallback(() => {
    if (room.state === 'disconnected') {
      // The token is still on its way: there is no room to leave, so no Disconnected event comes.
      setSessionStarted(false);
    } else {
      room.disconnect();
    }
  }, [room]);

  useEffect(() => {
    if (!sessionStarted) {
      return;
    }
    if (room.state !== 'disconnected') {
      return;
    }

    let ended = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const showConnectError = (error: any) => {
      console.error('Error connecting to agent:', error);
      setCurrentError({
        title: 'There was an error connecting to the agent',
        description: `${error.name}: ${error.message}`,
      });
    };

    const connect = async () => {
      // Ask for a token at each press, as the popup and the playground do. A token is valid for
      // 15 minutes, and a page can be open for longer than that before the visitor calls.
      let connectionDetails: ConnectionDetails;
      try {
        connectionDetails = await refreshConnectionDetails();
      } catch (error) {
        if (!ended) {
          showConnectError(error);
          setSessionStarted(false);
        }
        return;
      }
      if (ended) {
        return;
      }

      try {
        await room.connect(connectionDetails.serverUrl, connectionDetails.participantToken);
        await room.localParticipant.setMicrophoneEnabled(true, undefined, {
          preConnectBuffer: appConfig.isPreConnectBufferEnabled,
        });
      } catch (error) {
        showConnectError(error);
      }
    };
    connect();

    return () => {
      ended = true;
      room.disconnect();
    };
  }, [room, sessionStarted, refreshConnectionDetails, appConfig.isPreConnectBufferEnabled]);

  return (
    <div className="bg-embed-bg relative h-16 rounded-full border px-3">
      <MotionWelcomeView
        key="welcome"
        onStartCall={() => setSessionStarted(true)}
        disabled={sessionStarted}
        initial={{ opacity: 1 }}
        animate={{
          opacity: !sessionStarted && currentError === null ? 1 : 0,
          pointerEvents: !sessionStarted && currentError === null ? 'auto' : 'none',
        }}
        transition={{
          duration: 0.25,
          ease: 'linear',
          delay: !sessionStarted && currentError === null ? 0.5 : 0,
        }}
      />

      <motion.div
        initial={{ opacity: 0, pointerEvents: 'none' }}
        animate={{
          opacity: currentError !== null ? 1 : 0,
          pointerEvents: currentError !== null ? 'auto' : 'none',
        }}
        className="h-full w-full"
      >
        <div className="flex h-full items-center justify-between gap-1 gap-4 pl-3">
          <div className="bg-destructive flex size-8 items-center justify-center rounded-full">
            <PhoneIcon size={18} weight="fill" className="text-destructive-foreground" />
          </div>

          <div className="flex flex-col justify-center">
            <span className="text-sm font-medium">{currentError?.title}</span>
            <span className="text-xs">{currentError?.description}</span>
          </div>

          <Button size="icon" onClick={() => setCurrentError(null)}>
            <XIcon />
          </Button>
        </div>
      </motion.div>

      <RoomContext.Provider value={room}>
        <RoomAudioRenderer />
        <StartAudio label="Start Audio" />

        {/* --- */}

        <MotionSessionView
          key="session-view"
          appConfig={appConfig}
          disabled={!sessionStarted}
          sessionStarted={sessionStarted}
          onDisplayError={setCurrentError}
          onLeave={endSession}
          initial={{ opacity: 0 }}
          animate={{
            opacity: sessionStarted && currentError === null ? 1 : 0,
            pointerEvents: sessionStarted && currentError === null ? 'auto' : 'none',
          }}
          transition={{
            duration: 0.5,
            ease: 'linear',
            delay: sessionStarted && currentError === null ? 0.25 : 0,
          }}
        />
      </RoomContext.Provider>
    </div>
  );
}
export default EmbedAgentClient;
