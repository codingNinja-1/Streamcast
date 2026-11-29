import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useEffect, useRef, useState } from "react";
import { useWatchTracking } from "@/hooks/use-watch-tracking";
import { Video, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ReplayStage } from "@/components/replay-stage";
import { ChatPanel } from "@/components/chat-panel";
import { Button } from "@/components/ui/button";
import { parseYouTubeId } from "@/lib/youtube";
import { trackWebinarEvent } from "@/lib/pixels";

const Search = z.object({ t: z.string().optional() });

type ReplayWebinar = {
  id: string;
  title: string;
  slug: string;
  status: string;
  youtube_url: string | null;
  mux_playback_id: string | null;
  host_id: string;
};

export const Route = createFileRoute("/w/$slug/replay")({
  validateSearch: (s) => Search.parse(s),
  loader: async ({ params }) => {
    const { data, error } = await supabase
      .from("webinars")
      .select("id,title,slug,status,youtube_url,mux_playback_id,host_id")
      .eq("slug", params.slug)
      .neq("status", "draft")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound();
    return { webinar: data as unknown as ReplayWebinar };
  },
  head: ({ loaderData }) => ({
    meta: loaderData ? [{ title: `${loaderData.webinar.title} — Replay` }] : [],
  }),
  component: ReplayPage,
  errorComponent: () => <div className="grid min-h-screen place-items-center text-muted-foreground">Webinar not found.</div>,
  notFoundComponent: () => <div className="grid min-h-screen place-items-center text-muted-foreground">Webinar not found.</div>,
});

function ReplayGate({ slug, title }: { slug: string; title: string }) {
  return (
    <div className="grid min-h-screen place-items-center bg-background p-6">
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        <div className="grid h-14 w-14 place-items-center rounded-full bg-primary/10">
          <Lock className="h-6 w-6 text-primary" />
        </div>
        <h1 className="text-xl font-semibold">This replay is for registrants</h1>
        <p className="text-sm text-muted-foreground">
          Register for “{title}” to get your personal replay link by email.
        </p>
        <Link to="/w/$slug" params={{ slug }}>
          <Button className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
            Register now
          </Button>
        </Link>
      </div>
    </div>
  );
}

function ReplayPage() {
  const { webinar } = Route.useLoaderData();
  const { slug } = Route.useParams();
  const { t } = Route.useSearch();
  const [videoTime, setVideoTime] = useState(0);
  // Count replay time while the video is actually moving (Mux). The YouTube
  // embed doesn't report its playhead, so there it counts time on the page.
  const [moving, setMoving] = useState(false);
  const posRef = useRef(0), lastPos = useRef(0);
  posRef.current = videoTime;
  useEffect(() => {
    const iv = setInterval(() => { setMoving(posRef.current !== lastPos.current); lastPos.current = posRef.current; }, 3000);
    return () => clearInterval(iv);
  }, []);
  const isMuxReplay = !!webinar.mux_playback_id;
  useWatchTracking({ joinToken: t, sessionKey: "replay", kind: "replay", active: isMuxReplay ? moving : true, position: videoTime });
  // Host's ad pixels: opening the replay counts as viewing the content.
  useEffect(() => {
    trackWebinarEvent(slug, "ViewContent");
  }, [slug]);

  const { data: tokenValid, isLoading: checkingToken } = useQuery({
    queryKey: ["replay-token", webinar.id, t],
    enabled: !!t,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("validate_registration_token" as any, {
        _webinar_id: webinar.id,
        _token: t,
      });
      if (error) throw error;
      return !!data;
    },
    staleTime: Infinity,
  });

  if (!t || (!checkingToken && !tokenValid)) {
    return <ReplayGate slug={slug} title={webinar.title} />;
  }

  if (checkingToken) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const isMux = !!webinar.mux_playback_id;
  const youTubeId = !isMux && webinar.youtube_url ? parseYouTubeId(webinar.youtube_url) : null;

  if (!isMux && !youTubeId) {
    return (
      <div className="grid min-h-screen place-items-center bg-background p-6">
        <div className="flex max-w-md flex-col items-center gap-3 text-center">
          <Video className="h-8 w-8 text-muted-foreground" />
          <h1 className="text-lg font-semibold">Replay not available yet</h1>
          <p className="text-sm text-muted-foreground">
            The recording for “{webinar.title}” isn't ready. Check back soon — or watch for an email from the host.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold">{webinar.title}</span>
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
            Replay
          </span>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <main className="relative min-h-[40dvh] flex-1">
          {isMux ? (
            <ReplayStage
              playbackId={webinar.mux_playback_id!}
              title={webinar.title}
              onVideoTime={setVideoTime}
            />
          ) : (
            <div className="relative grid h-full place-items-center bg-black">
              <div className="relative w-full max-w-6xl" style={{ aspectRatio: "16/9" }}>
                <iframe
                  src={`https://www.youtube.com/embed/${youTubeId}`}
                  title={webinar.title}
                  className="absolute inset-0 h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            </div>
          )}
        </main>
        {/* Chat replay only for Mux — the YouTube iframe doesn't expose a playhead */}
        {isMux && (
          <ChatPanel
            webinarId={webinar.id}
            hostId={webinar.host_id}
            videoTime={videoTime}
            since={null}
            joinToken={t ?? null}
          />
        )}
      </div>
    </div>
  );
}
