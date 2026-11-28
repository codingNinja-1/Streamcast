import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendSmtpMail, type SendResult } from "@/lib/smtp";
import { DEFAULT_TEMPLATES, renderTemplateEmail, type EmailTemplate } from "@/lib/email-template";
import { MAX_EMAIL_ATTEMPTS } from "@/lib/email-status";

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

type SeqStep = { subject: string; body: string; enabled: boolean };
// Registrants who came through a tracked link with its own sequence get that
// sequence's emails. Returns registration id -> (kind -> step) for this batch.
// Before the database update that adds tracked links, this finds nothing.
async function loadLinkSequences(regIds: string[]): Promise<Map<string, Map<string, SeqStep>>> {
  const out = new Map<string, Map<string, SeqStep>>();
  if (!regIds.length) return out;
  try {
    const { data: regs, error } = await supabaseAdmin.from("registrations").select("id,tracked_links(sequence_id)" as "id").in("id", regIds);
    if (error || !regs) return out;
    const seqOf = new Map<string, string>();
    for (const r of regs as unknown as { id: string; tracked_links: { sequence_id: string | null } | null }[]) {
      if (r.tracked_links?.sequence_id) seqOf.set(r.id, r.tracked_links.sequence_id);
    }
    if (!seqOf.size) return out;
    const { data: steps } = await supabaseAdmin.from("email_sequence_steps" as any).select("sequence_id,kind,subject,body,enabled").in("sequence_id", [...new Set(seqOf.values())]);
    const bySeq = new Map<string, Map<string, SeqStep>>();
    for (const s of (steps ?? []) as unknown as ({ sequence_id: string; kind: string } & SeqStep)[]) {
      const m = bySeq.get(s.sequence_id) ?? new Map<string, SeqStep>();
      m.set(s.kind, { subject: s.subject, body: s.body, enabled: s.enabled });
      bySeq.set(s.sequence_id, m);
    }
    for (const [reg, seq] of seqOf) out.set(reg, bySeq.get(seq) ?? new Map());
  } catch (err) {
    console.warn("[email] couldn't load link sequences:", err);
  }
  return out;
}

async function sendOne(job: EmailJob, origin: string, templates: Record<string, EmailTemplate>, linkSteps?: Map<string, SeqStep>): Promise<SendResult | "skip"> {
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
  // A link sequence replaces the normal emails: use its step, or send nothing
  // if the sequence doesn't have (or has switched off) this email.
  let template: EmailTemplate;
  if (linkSteps) {
    const step = linkSteps.get(job.kind);
    if (!step || !step.enabled) return "skip";
    template = { subject: step.subject, body: step.body };
  } else template = resolveTemplate(templates, webinar.host_id, job.kind);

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

  // Registrant emails are tracked in email_jobs, so they skip mail_log.
  return sendSmtpMail({ to: job.to_email, subject, html, log: false });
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
  const linkSeqs = await loadLinkSequences([...new Set(list.map((j) => j.registration_id).filter((x): x is string => !!x))]);
  // Send the batch in parallel (the pooled SMTP transporter caps real
  // concurrency at 5) so a full batch finishes in a few seconds instead of
  // ~25× sequential sends — which was overrunning the cron's request timeout.
  const results = await Promise.all(
    list.map(async (j) => {
      const r = await sendOne(j, origin, templates, j.registration_id ? linkSeqs.get(j.registration_id) : undefined);
      if (r === "skip") {
        // Not part of this registrant's link sequence: drop it instead of sending.
        await supabase.from("email_jobs").delete().eq("id", j.id).is("sent_at", null);
        return { id: j.id, ok: true, error: undefined, skipped: true };
      }
      await supabase.rpc("mark_email_job", { _id: j.id, _ok: r.ok, _error: r.error ?? undefined });
      // Lets SES delivery and bounce reports find this email (ses-events hook).
      if (r.messageId) await supabase.from("email_jobs").update({ provider_message_id: r.messageId } as any).eq("id", j.id);
      return { id: j.id, ok: r.ok, error: r.error };
    }),
  );
  await scheduleRetries(results.filter((r) => !r.ok));
  return { ok: true, processed: results.length, results };
}

// Hostinger answers a burst of sends with "451 4.7.1 Ratelimit exceeded".
// Retrying every minute used up all the attempts while the limit was still
// on, so a temporary failure now waits longer each time (5, 15, 45, then 120
// minutes). A permanent one, like a bad address, stops at once. A missing or
// wrong SMTP login counts as temporary.
const RETRY_DELAYS_MIN = [5, 15, 45, 120];

function isTemporaryFailure(error: string | undefined) {
  if (!error) return false;
  // Convo's own settings are missing or wrong: retry, so emails survive until
  // an admin fixes the SMTP login.
  if (/not configured|Invalid login|\b535\b|EAUTH|authentication/i.test(error)) return true;
  return /\b4\d\d\b|\b4\.\d{1,3}\.\d{1,3}\b|rate ?limit|too many|try again|timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ESOCKET|EAI_AGAIN/i.test(error)
    && !/\b5\d\d\b|\b5\.\d{1,3}\.\d{1,3}\b/.test(error);
}

async function scheduleRetries(failed: { id: string; error?: string }[]) {
  if (!failed.length) return;
  const { data } = await supabaseAdmin.from("email_jobs").select("id,attempts").in("id", failed.map((f) => f.id));
  const attempts = new Map((data ?? []).map((j) => [j.id, j.attempts]));
  await Promise.all(failed.map((f) => {
    const n = attempts.get(f.id) ?? MAX_EMAIL_ATTEMPTS;
    if (!isTemporaryFailure(f.error)) {
      return supabaseAdmin.from("email_jobs").update({ attempts: MAX_EMAIL_ATTEMPTS }).eq("id", f.id);
    }
    if (n >= MAX_EMAIL_ATTEMPTS) return;
    const delayMin = RETRY_DELAYS_MIN[n - 1] ?? RETRY_DELAYS_MIN[RETRY_DELAYS_MIN.length - 1];
    return supabaseAdmin.from("email_jobs").update({ send_at: new Date(Date.now() + delayMin * 60_000).toISOString() }).eq("id", f.id);
  }));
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
