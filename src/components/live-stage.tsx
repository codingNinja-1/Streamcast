import "@livekit/components-styles";
import {
  LiveKitRoom,
  RoomAudioRenderer,
  ControlBar,
  GridLayout,
  ParticipantTile,
  useTracks,
} from "@livekit/components-react";
import { Track } from "livekit-client";

export function LiveStage({
  url,
  token,
  audioOnly = false,
  publish = false,
  onLeave,
}: {
  url: string;
  token: string;
  audioOnly?: boolean;
  publish?: boolean;
  onLeave?: () => void;
}) {
  return (
    <LiveKitRoom
      serverUrl={url}
      token={token}
      connect
      video={publish}
      audio={publish}
      data-lk-theme="default"
      style={{ height: "100%", width: "100%", position: "relative" }}
      onDisconnected={onLeave}
    >
      <RoomAudioRenderer />
      {publish ? (
        <div className="flex h-full flex-col">
          <div className="flex-1 overflow-hidden">
            <ViewerStage />
          </div>
          {/* Camera/mic/screen-share controls only — chat is disabled since the app
              has its own Supabase-backed chat panel alongside this stage. */}
          <ControlBar controls={{ chat: false, screenShare: true, leave: true, camera: true, microphone: true }} />
        </div>
      ) : (
        <div className="flex h-full flex-col">
          <div className="flex-1 overflow-hidden">
            <ViewerStage />
          </div>
        </div>
      )}
    </LiveKitRoom>
  );
}

function ViewerStage() {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: false },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: true },
  );
  if (tracks.length === 0) {
    return (
      <div className="grid h-full place-items-center text-muted-foreground">
        Waiting for the host to start streaming…
      </div>
    );
  }
  return (
    <GridLayout tracks={tracks} style={{ height: "100%" }}>
      <ParticipantTile />
    </GridLayout>
  );
}
