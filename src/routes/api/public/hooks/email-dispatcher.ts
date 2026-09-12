import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendSmtpMail } from "@/lib/smtp";
import { DEFAULT_TEMPLATES, renderTemplateEmail, type EmailTemplate } from "@/lib/email-template";

type EmailJob = {
  id: string;
  kind: string;
  to_email: string | null;
  to_name: string | null;
  webinar_id: string | null;
  occurrence_id: string | null;
  registration_id: string | null;
};

function formatDate(iso: string, tz: string) {
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: tz,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toUTCString();
  }
}

// Templates are per-host now: key overrides by `${host_id}:${kind}`, with the
// shared NULL defaults under `default:${kind}`, and DEFAULT_TEMPLATES as the
// final fallback.
async function loadTemplates(): Promise<Record<string, EmailTemplate>> {
  const { data } = await supabaseAdmin
    .from("email_templates" as any)
    .select("host_id,kind,subject,body");
  const templates: Record<string, EmailTemplate> = {};
  for (const kind of Object.keys(DEFAULT_TEMPLATES)) templates[`default:${kind}`] = DEFAULT_TEMPLATES[kind];
  for (const row of (data ?? []) as unknown as { host_id: string | null; kind: string; subject: string; body: string }[]) {
    templates[`${row.host_id ?? "default"}:${row.kind}`] = { subject: row.subject, body: row.body };
  }
  return templates;
}

function resolveTemplate(templates: Record<string, EmailTemplate>, hostId: string | null, kind: string): EmailTemplate {
  return (
    (hostId ? templates[`${hostId}:${kind}`] : undefined) ??
    templates[`default:${kind}`] ??
    { subject: `Update about {{webinar_title}}`, body: `Update about {{webinar_title}}.` }
  );
}

async function sendOne(job: EmailJob, origin: string, templates: Record<string, EmailTemplate>): Promise<{ ok: boolean; error?: string }> {
  if (!job.to_email) return { ok: false, error: "no recipient" };

  const supabase = supabaseAdmin;
  // Lookup webinar + occurrence for context
  // Cast: mux_playback_id/youtube_url/host_id may be missing from the stale
  // generated types (same precedent as other newly-added columns).
  const webinarRes = job.webinar_id
    ? await supabase
        .from("webinars")
        .select("id,title,slug,duration_min,timezone,scheduled_at,mux_playback_id,youtube_url,host_id" as "id")
        .eq("id", job.webinar_id)
        .maybeSingle()
    : { data: null };
  const webinar = webinarRes.data as unknown as {
    id: string;
    title: string;
    slug: string;
    duration_min: number;
    timezone: string | null;
    scheduled_at: string | null;
    mux_playback_id: string | null;
    youtube_url: string | null;
    host_id: string;
  } | null;
  if (!webinar) return { ok: false, error: "webinar not found" };

  let whenIso: string | null = webinar.scheduled_at ?? null;
  if (job.occurrence_id) {
    const { data: occ } = await supabase
      .from("webinar_occurrences")
      .select("starts_at")
      .eq("id", job.occurrence_id)
      .maybeSingle();
    if (occ?.starts_at) whenIso = occ.starts_at;
  }

  let joinToken: string | null = null;
  if (job.registration_id) {
    const { data: reg } = await supabase
      .from("registrations")
      .select("join_token")
      .eq("id", job.registration_id)
      .maybeSingle();
    joinToken = reg?.join_token ?? null;
  }

  const tz = webinar.timezone || "UTC";
  const whenStr = whenIso ? formatDate(whenIso, tz) : "";
  const template = resolveTemplate(templates, webinar.host_id, job.kind);

  // The follow-up (sent when a session ends) links to the replay page instead
  // of the now-dead live room, provided the webinar has a video to replay.
  const hasReplayVideo = !!(webinar.mux_playback_id || webinar.youtube_url);
  const isReplayEmail = job.kind === "follow_up" && hasReplayVideo;

  const { subject, html } = renderTemplateEmail({
    template,
    toName: job.to_name,
    vars: {
      webinar_title: webinar.title,
      when: whenStr,
      duration_min: String(webinar.duration_min),
    },
    joinUrl: joinToken
      ? isReplayEmail
        ? `${origin}/w/${webinar.slug}/replay?t=${joinToken}`
        : `${origin}/w/${webinar.slug}/live?t=${joinToken}`
      : null,
    registrationUrl: `${origin}/w/${webinar.slug}`,
    ctaLabel: isReplayEmail ? "Watch the replay" : job.kind === "live_now" ? "Join now" : "Open webinar room",
  });

  // Always store the rendered preview so it can be inspected from the dashboard.
  await supabase
    .from("email_jobs")
    .update({ preview_html: html, preview_subject: subject })
    .eq("id", job.id);

  return sendSmtpMail({ to: job.to_email, subject, html });
}

export async function runEmailDispatcher(origin: string) {
  const supabase = supabaseAdmin;

  const { data: jobs, error } = await supabase.rpc("pop_due_email_jobs", { _limit: 25 });
  if (error) {
    return { error: error.message };
  }
  const list = (jobs ?? []) as EmailJob[];
  if (list.length === 0) return { ok: true, processed: 0, results: [] };

  const templates = await loadTemplates();
  // Send the batch in parallel (the pooled SMTP transporter caps real
  // concurrency at 5) so a full batch finishes in a few seconds instead of
  // ~25× sequential sends — which was overrunning the cron's request timeout.
  const results = await Promise.all(
    list.map(async (j) => {
      const r = await sendOne(j, origin, templates);
      await supabase.rpc("mark_email_job", { _id: j.id, _ok: r.ok, _error: r.error ?? undefined });
      return { id: j.id, ok: r.ok, error: r.error };
    }),
  );
  return { ok: true, processed: results.length, results };
}

export const Route = createFileRoute("/api/public/hooks/email-dispatcher")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (request.headers.get("x-cron-secret") !== process.env.CRON_SECRET) {
          console.warn(`[auth-fail] email-dispatcher: bad cron secret from ${request.headers.get("x-forwarded-for") ?? "unknown"}`);
          return new Response("Unauthorized", { status: 401 });
        }
        const url = new URL(request.url);
        const origin = `${url.protocol}//${url.host}`;
        const result = await runEmailDispatcher(origin);
        if ("error" in result) {
          console.error("[email] dispatcher failed:", (result as { error: string }).error);
          return new Response(JSON.stringify({ error: "Internal error" }), { status: 500 });
        }
        return Response.json(result);
      },
    },
  },
});
