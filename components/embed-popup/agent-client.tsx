'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Room, RoomEvent } from 'livekit-client';
import { motion } from 'motion/react';
import { RoomAudioRenderer, RoomContext, StartAudio } from '@livekit/components-react';
import { ErrorMessage } from '@/components/embed-popup/error-message';
import { PopupView } from '@/components/embed-popup/popup-view';
import { Trigger } from '@/components/embed-popup/trigger';
import useConnectionDetails from '@/hooks/use-connection-details';
import { startCall } from '@/lib/call';
import { type AppConfig, EmbedErrorDetails } from '@/lib/types';

const PopupViewMotion = motion.create(PopupView);

export type EmbedFixedAgentClientProps = {
  appConfig: AppConfig;
};

function AgentClient({ appConfig }: EmbedFixedAgentClientProps) {
  const room = useMemo(() => new Room(), []);
  const [popupOpen, setPopupOpen] = useState(false);
  // No answer for the token in time: the popup shows an error, and the call does not go on behind it.
  const [gaveUp, setGaveUp] = useState(false);
  const [error, setError] = useState<EmbedErrorDetails | null>(null);
  const { refreshConnectionDetails } = useConnectionDetails(appConfig);

  const handleTogglePopup = () => {
    setError(null);
    setGaveUp(false);
    setPopupOpen((open) => !open);
  };

  const handleEmbedError = useCallback(
    (details: EmbedErrorDetails) => {
      setError(details);
      setGaveUp(room.state === 'disconnected');
    },
    [room]
  );

  useEffect(() => {
    const onMediaDevicesError = (error: Error) => {
      setError({
        title: 'Encountered an error with your media devices',
        description: `${error.name}: ${error.message}`,
      });
    };
    room.on(RoomEvent.MediaDevicesError, onMediaDevicesError);
    return () => {
      room.off(RoomEvent.MediaDevicesError, onMediaDevicesError);
    };
  }, [room]);

  useEffect(() => {
    if (!popupOpen || gaveUp) {
      return;
    }
    return startCall(room, {
      getConnectionDetails: refreshConnectionDetails,
      onDisconnected: () => setPopupOpen(false),
      onError: (error) => {
        console.error('Error connecting to agent:', error);
        setError({
          title: 'There was an error connecting to the agent',
          description: `${error.name}: ${error.message}`,
        });
      },
    });
  }, [room, popupOpen, gaveUp, refreshConnectionDetails]);

  return (
    <RoomContext.Provider value={room}>
      <RoomAudioRenderer />
      <StartAudio label="Start Audio" />

      <Trigger error={error} popupOpen={popupOpen} onToggle={handleTogglePopup} />

      <motion.div
        inert={!popupOpen}
        initial={{
          opacity: 0,
          translateY: 8,
        }}
        animate={{
          opacity: popupOpen ? 1 : 0,
          translateY: popupOpen ? 0 : 8,
        }}
        transition={{
          type: 'spring',
          bounce: 0,
          duration: popupOpen ? 1 : 0.2,
        }}
        className="fixed right-4 bottom-20 left-4 z-50 md:left-auto"
      >
        <div className="bg-embed-bg border-separator1 dark:border-separator2 ml-auto h-[480px] w-full rounded-[28px] border border-solid drop-shadow-md md:w-[360px]">
          <div className="relative h-full w-full">
            <ErrorMessage error={error} />
            {!error && (
              <PopupViewMotion
                appConfig={appConfig}
                initial={{ opacity: 1 }}
                animate={{ opacity: error === null ? 1 : 0 }}
                transition={{
                  ease: 'linear',
                  duration: 0.2,
                }}
                disabled={!popupOpen}
                sessionStarted={popupOpen}
                onEmbedError={handleEmbedError}
                className="absolute inset-0"
              />
            )}
          </div>
        </div>
      </motion.div>
    </RoomContext.Provider>
  );
}

export default AgentClient;
