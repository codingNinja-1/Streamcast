import { createFileRoute, notFound } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";

type Webinar = {
  id: string;
  title: string;
  slug: string;
  scheduled_at: string;
  duration_min: number;
  is_automated: boolean;
  timezone: string;
};
type Occurrence = { id: string; starts_at: string };

export const Route = createFileRoute("/w/$slug/embed")({
  loader: async ({ params }) => {
    const { data, error } = await supabase
      .from("webinars")
      .select("id,title,slug,scheduled_at,duration_min,is_automated,timezone")
      .eq("slug", params.slug)
      .neq("status", "draft")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound();
    return { webinar: data as Webinar };
  },
  component: EmbedForm,
  errorComponent: () => (
    <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">
      Webinar not found.
    </div>
  ),
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">
      Webinar not found.
    </div>
  ),
});

function EmbedForm() {
  const { webinar } = Route.useLoaderData();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string } | null>(null);
  const [occurrences, setOccurrences] = useState<Occurrence[]>([]);
  const [selectedOcc, setSelectedOcc] = useState<string | null>(null);

  useEffect(() => {
    if (!webinar.is_automated) return;
    (async () => {
      const { data } = await supabase
        .from("webinar_occurrences")
        .select("id,starts_at")
        .eq("webinar_id", webinar.id)
        .gt("starts_at", new Date().toISOString())
        .order("starts_at", { ascending: true })
        .limit(20);
      const list = (data as Occurrence[]) ?? [];
      setOccurrences(list);
      if (list.length > 0) setSelectedOcc(list[0].id);
    })();
  }, [webinar.id, webinar.is_automated]);

  function fmt(iso: string) {
    return new Intl.DateTimeFormat(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: webinar.timezone || undefined,
    }).format(new Date(iso));
  }

  // Countdown to the earliest relevant session
  const targetTime = useMemo(() => {
    if (webinar.is_automated) {
      const sel = occurrences.find((o) => o.id === selectedOcc);
      return sel ? new Date(sel.starts_at).getTime() : 0;
    }
    return new Date(webinar.scheduled_at).getTime();
  }, [webinar, occurrences, selectedOcc]);

  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const diff = Math.max(0, targetTime - now);
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);
  const showCountdown = diff > 0 && diff < 7 * 24 * 3600 * 1000; // only show within 7 days

  async function register(e: React.FormEvent) {
    e.preventDefault();
    if (webinar.is_automated && !selectedOcc) return toast.error("Please pick a session.");
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("register_for_webinar", {
        _webinar_id: webinar.id,
        _email: email,
        _name: name || undefined,
        _occurrence_id: webinar.is_automated ? selectedOcc : undefined,
      });
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      if (!row?.join_token) throw new Error("Registration failed");
      setDone({ token: row.join_token });
      // Notify the parent page so sales page builders can react (e.g. redirect)
      window.parent?.postMessage(
        { type: "webinar:registered", slug: webinar.slug, token: row.join_token },
        "*"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not register");
    } finally {
      setBusy(false);
    }
  }

  const joinUrl = done
    ? `${window.location.origin}/w/${webinar.slug}/live?t=${done.token}`
    : "";

  return (
    <div className="bg-transparent p-3">
      <div className="w-full rounded-2xl border border-border bg-card p-5 shadow-card">
        {/* Countdown */}
        {showCountdown && (
          <div className="mt-2 flex gap-1.5">
            {[
              { v: days, l: "d" },
              { v: hours, l: "h" },
              { v: mins, l: "m" },
              { v: secs, l: "s" },
            ].map(({ v, l }) => (
              <div key={l} className="flex flex-1 items-baseline justify-center gap-0.5 rounded-md border border-border bg-background py-1.5 text-center">
                <span className="text-sm font-semibold">{String(v).padStart(2, "0")}</span>
                <span className="text-[10px] text-muted-foreground">{l}</span>
              </div>
            ))}
          </div>
        )}

        <div className="my-3 h-px bg-border" />

        {done ? (
          <div className="text-center">
            <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full bg-emerald-500/15 text-emerald-400">
              <Check className="h-5 w-5" />
            </div>
            <div className="font-semibold">You're registered!</div>
            <p className="mt-1 text-sm text-muted-foreground">
              Check your email for a confirmation and your personal join link.
            </p>
            <a
              href={joinUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex w-full items-center justify-center rounded-lg bg-gradient-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-glow hover:opacity-90"
            >
              Open webinar room
            </a>
            <div className="mt-3 break-all rounded-md bg-muted px-3 py-2 text-left text-[11px] text-muted-foreground">
              {joinUrl}
            </div>
          </div>
        ) : (
          <form onSubmit={register} className="space-y-2.5">
            {webinar.is_automated && (
              <div className="space-y-1.5">
                <Label className="text-xs">Pick a session</Label>
                {occurrences.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No upcoming sessions yet.</p>
                ) : (
                  <select
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={selectedOcc ?? ""}
                    onChange={(e) => setSelectedOcc(e.target.value)}
                  >
                    {occurrences.map((o) => (
                      <option key={o.id} value={o.id}>{fmt(o.starts_at)}</option>
                    ))}
                  </select>
                )}
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="em-name" className="text-xs">Your name</Label>
              <Input
                id="em-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                className="h-9"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="em-email" className="text-xs">Email</Label>
              <Input
                id="em-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="h-9"
              />
            </div>
            <Button
              type="submit"
              disabled={busy || (webinar.is_automated && occurrences.length === 0)}
              className="h-10 w-full bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90"
            >
              {busy ? "Registering…" : "Register for free"}
            </Button>
          </form>
        )}

        <p className="mt-3 text-center text-[10px] text-muted-foreground">
          Powered by{" "}
          <a
            href={window.location.origin}
            target="_blank"
            rel="noreferrer"
            className="hover:underline"
          >
            Streamcast
          </a>
        </p>
      </div>
    </div>
  );
}
