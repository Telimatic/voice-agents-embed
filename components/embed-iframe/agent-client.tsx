'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Room, RoomEvent } from 'livekit-client';
import { motion } from 'motion/react';
import { RoomAudioRenderer, RoomContext, StartAudio } from '@livekit/components-react';
import { PhoneIcon, XIcon } from '@phosphor-icons/react';
import useConnectionDetails from '@/hooks/use-connection-details';
import { startCall } from '@/lib/call';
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
    const onMediaDevicesError = (error: Error) => {
      setCurrentError({
        title: 'Encountered an error with your media devices',
        description: `${error.name}: ${error.message}`,
      });
    };
    room.on(RoomEvent.MediaDevicesError, onMediaDevicesError);
    return () => {
      room.off(RoomEvent.MediaDevicesError, onMediaDevicesError);
    };
  }, [room]);

  const endSession = useCallback(() => setSessionStarted(false), []);

  useEffect(() => {
    if (!sessionStarted) {
      return;
    }
    return startCall(room, {
      getConnectionDetails: refreshConnectionDetails,
      onDisconnected: endSession,
      onError: (error, step) => {
        console.error('Error connecting to agent:', error);
        setCurrentError({
          title: 'There was an error connecting to the agent',
          description: `${error.name}: ${error.message}`,
        });
        // With no microphone the visitor is still in the room, and can ask for it again there.
        if (step !== 'microphone') {
          endSession();
        }
      },
    });
  }, [room, sessionStarted, refreshConnectionDetails, endSession]);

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
