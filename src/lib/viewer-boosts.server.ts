import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createAdminNotification } from "@/lib/admin-notify";
import { sendSmtpMail } from "@/lib/smtp";
import { renderTemplateEmail } from "@/lib/email-template";

// Viewer boosts are monthly: each purchase runs 30 days (see the
// monthly_viewer_boosts migration). This keeps the per-webinar totals current
// and tells the host before and when a boost ends, since nothing auto-renews.

const DAY_MS = 86_400_000;
const REMIND_DAYS_BEFORE = 3;

type BoostRow = { id: string; webinar_id: string; host_id: string; quantity: number; expires_at: string; source: string };

const endDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos" });

async function emailHost(hostId: string, subject: string, body: string, url: string) {
  const { data } = await supabaseAdmin.auth.admin.getUserById(hostId);
  const email = data.user?.email;
  if (!email) return false;
  const name = (data.user?.user_metadata as { full_name?: string } | undefined)?.full_name ?? null;
  const { html } = renderTemplateEmail({
    template: { subject, body }, toName: name, vars: {}, joinUrl: url, registrationUrl: null, ctaLabel: "Renew viewer boost",
  });
  await sendSmtpMail({ to: email, subject, html, log: { category: "viewer_boost", userId: hostId } });
  return true;
}

async function titles(ids: string[]) {
  const { data } = await supabaseAdmin.from("webinars").select("id,title").in("id", ids);
  return new Map((data ?? []).map((w: { id: string; title: string }) => [w.id, w.title]));
}

// Cron task (called from /tick).
export async function runViewerBoosts(origin: string) {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const roomUrl = (webinarId: string) => `${origin}/dashboard/webinars/${webinarId}?tab=room`;

  // 1. Totals: boosts that started or ended since the last tick.
  const { data: changed, error } = await supabaseAdmin.rpc("refresh_simulated_viewers" as any, {});
  if (error) throw new Error(`refresh_simulated_viewers: ${error.message}`);

  // 2. A few days before a boost ends.
  let reminded = 0;
  const { data: soon } = await supabaseAdmin
    .from("viewer_boosts" as any)
    .select("id,webinar_id,host_id,quantity,expires_at,source")
    .is("reminder_sent_at", null)
    .gt("expires_at", nowIso)
    .lte("expires_at", new Date(now + REMIND_DAYS_BEFORE * DAY_MS).toISOString())
    .limit(20);
  const soonRows = (soon ?? []) as unknown as BoostRow[];
  const soonTitles = soonRows.length ? await titles([...new Set(soonRows.map((r) => r.webinar_id))]) : new Map();
  for (const b of soonRows) {
    // Claim first so an overlapping tick can't send it twice.
    const { data: claimed } = await supabaseAdmin
      .from("viewer_boosts" as any).update({ reminder_sent_at: nowIso }).eq("id", b.id).is("reminder_sent_at", null).select("id");
    if (!Array.isArray(claimed) || !claimed.length) continue;
    const title = soonTitles.get(b.webinar_id) ?? "your webinar";
    const when = endDate(b.expires_at);
    await emailHost(
      b.host_id,
      `Your viewer boost ends ${when}`,
      `The ${b.quantity.toLocaleString()} extra viewers on "${title}" end on ${when}.\n\nViewer boosts run for 30 days at a time and don't renew on their own. Renew from the Room tab of your webinar to keep the count where it is: ₦1,000 per 100 viewers for the next 30 days.`,
      roomUrl(b.webinar_id),
    );
    await createAdminNotification({
      userId: b.host_id, type: "payment", emailed: true,
      title: "Your viewer boost ends soon",
      body: `${b.quantity.toLocaleString()} viewers on "${title}" end on ${when}. Renew from the Room tab.`,
      metadata: { webinar_id: b.webinar_id, boost_id: b.id },
    });
    reminded++;
  }

  // 3. Boosts that have ended.
  let ended = 0;
  const { data: done } = await supabaseAdmin
    .from("viewer_boosts" as any)
    .select("id,webinar_id,host_id,quantity,expires_at,source")
    .is("ended_notified_at", null)
    .lte("expires_at", nowIso)
    .limit(20);
  const doneRows = (done ?? []) as unknown as BoostRow[];
  const doneTitles = doneRows.length ? await titles([...new Set(doneRows.map((r) => r.webinar_id))]) : new Map();
  for (const b of doneRows) {
    const { data: claimed } = await supabaseAdmin
      .from("viewer_boosts" as any).update({ ended_notified_at: nowIso }).eq("id", b.id).is("ended_notified_at", null).select("id");
    if (!Array.isArray(claimed) || !claimed.length) continue;
    const title = doneTitles.get(b.webinar_id) ?? "your webinar";
    await emailHost(
      b.host_id,
      "Your viewer boost has ended",
      `The ${b.quantity.toLocaleString()} extra viewers on "${title}" have ended, so the live count now shows real viewers plus any other boost still running.\n\nBuy a new boost from the Room tab any time: ₦1,000 per 100 viewers for 30 days.`,
      roomUrl(b.webinar_id),
    );
    await createAdminNotification({
      userId: b.host_id, type: "payment", emailed: true,
      title: "Your viewer boost has ended",
      body: `${b.quantity.toLocaleString()} viewers on "${title}" ended. Buy a new boost from the Room tab.`,
      metadata: { webinar_id: b.webinar_id, boost_id: b.id },
    });
    ended++;
  }

  return { ok: true, totalsChanged: changed ?? 0, reminded, ended };
}
