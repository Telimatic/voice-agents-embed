'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Room, RoomEvent } from 'livekit-client';
import { RoomAudioRenderer, RoomContext, StartAudio } from '@livekit/components-react';
import { PhoneIcon } from '@phosphor-icons/react';
import useConnectionDetails from '@/hooks/use-connection-details';
import { startCall } from '@/lib/call';
import type { AppConfig, EmbedErrorDetails } from '@/lib/types';
import { cn } from '@/lib/utils';
import { PlaygroundInterface } from './playground-interface';

interface PlaygroundAgentClientProps {
  appConfig: AppConfig;
  agentName?: string;
  className?: string;
}

export default function PlaygroundAgentClient({
  appConfig,
  agentName,
  className,
}: PlaygroundAgentClientProps) {
  const room = useMemo(() => new Room(), []);
  const [sessionStarted, setSessionStarted] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<EmbedErrorDetails | null>(null);
  // TLZ-561: the playground is embedded in the customer's iframe. Embed code that grants
  // display-capture also adds screenshare=1 to the URL; old snippets (microphone only) do
  // not, and Firefox/Safari cannot report the iframe's policy, so that is the only signal.
  const framedCaptureGranted = useMemo(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('screenshare') === '1',
    []
  );
  const { refreshConnectionDetails } = useConnectionDetails(appConfig, { framedCaptureGranted });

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

  const endSession = useCallback(() => setSessionStarted(false), []);

  // Connect only when session is started
  useEffect(() => {
    if (!sessionStarted) {
      return;
    }
    const endCall = startCall(room, {
      getConnectionDetails: refreshConnectionDetails,
      onConnected: () => setIsConnected(true),
      onDisconnected: endSession,
      onError: (err, step) => {
        if (step === 'microphone') {
          console.error('Error enabling microphone:', err);
          return;
        }
        console.error('Error connecting to agent:', err);
        setError({
          title: 'There was an error connecting to the agent',
          description: `${err.name}: ${err.message}`,
        });
        endSession();
      },
    });
    return () => {
      endCall();
      setIsConnected(false);
    };
  }, [room, sessionStarted, refreshConnectionDetails, endSession]);

  // Welcome screen - before session starts
  if (!sessionStarted && !error) {
    return (
      <div
        className={cn(
          'bg-embed-bg border-separator1 flex h-full w-full flex-col items-center justify-center rounded-2xl border p-6',
          className
        )}
      >
        <div className="space-y-6 text-center">
          <div className="from-fgAccent to-primary mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br">
            <PhoneIcon size={32} weight="fill" className="text-white" />
          </div>
          <div className="space-y-2">
            <h2 className="text-fg0 text-xl font-bold">{agentName || 'Voice Agent'}</h2>
            <p className="text-fg3 text-sm">Click the button below to start a conversation</p>
          </div>
          <button
            onClick={() => setSessionStarted(true)}
            className="bg-primary text-primary-foreground hover:bg-primary-hover rounded-full px-8 py-3 text-sm font-semibold transition-colors"
          >
            Start Call
          </button>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        className={cn(
          'bg-embed-bg border-separator1 flex h-full w-full items-center justify-center rounded-2xl border p-6',
          className
        )}
      >
        <div className="space-y-2 text-center">
          <p className="text-destructive-foreground font-semibold">{error.title}</p>
          <p className="text-fg3 text-sm">{error.description}</p>
          <button
            onClick={() => {
              setError(null);
              endSession();
            }}
            className="bg-primary text-primary-foreground hover:bg-primary-hover mt-4 rounded-full px-4 py-2 text-sm font-medium transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (!isConnected) {
    return (
      <div
        className={cn(
          'bg-embed-bg border-separator1 flex h-full w-full items-center justify-center rounded-2xl border',
          className
        )}
      >
        <div className="space-y-3 text-center">
          <div className="border-fgAccent mx-auto h-10 w-10 animate-spin rounded-full border-2 border-t-transparent" />
          <p className="text-fg2 text-sm font-medium">Connecting to agent...</p>
        </div>
      </div>
    );
  }

  return (
    <RoomContext.Provider value={room}>
      <RoomAudioRenderer />
      <StartAudio label="Start Audio" />
      <div className={cn('h-full w-full', className)}>
        <PlaygroundInterface
          agentName={agentName}
          framedCaptureGranted={framedCaptureGranted}
          onEnd={endSession}
        />
      </div>
    </RoomContext.Provider>
  );
}
