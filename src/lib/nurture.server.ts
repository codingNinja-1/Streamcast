import { createHmac, timingSafeEqual } from "node:crypto";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendSmtpMail } from "@/lib/smtp";
import { NURTURE_STEPS, renderNurtureEmail, type NurtureContext } from "@/lib/nurture-emails";

// Follow-up emails to hosts who signed up but aren't on Pro. Called from the
// tick hook. Each run sends at most one step per user: the next unsent step
// whose day has come, at least MIN_GAP_DAYS after the previous one. Stops as
// soon as the user is on Pro or has unsubscribed.

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_GAP_DAYS = 2;
const MAX_PER_RUN = 25;
// Only send during the Lagos daytime, so nobody gets one at 3am.
const SEND_HOURS_WAT = { from: 9, to: 20 };

// ---- Unsubscribe links ------------------------------------------------------

function unsubscribeKey() {
  const key = process.env.CRON_SECRET;
  if (!key) throw new Error("CRON_SECRET is not set");
  return key;
}

export function unsubscribeToken(userId: string) {
  return createHmac("sha256", unsubscribeKey()).update(`unsubscribe:${userId}`).digest("base64url");
}

export function verifyUnsubscribeToken(userId: string, token: string) {
  const expected = Buffer.from(unsubscribeToken(userId));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function unsubscribeUrl(origin: string, userId: string) {
  return `${origin}/api/public/unsubscribe?u=${encodeURIComponent(userId)}&t=${unsubscribeToken(userId)}`;
}

export async function optOut(userId: string) {
  await supabaseAdmin.from("email_opt_outs" as any).upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true });
}

// ---- Content ----------------------------------------------------------------

function naira(n: number) {
  return `₦${n.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

function firstNameOf(meta: Record<string, unknown> | undefined) {
  const full = (meta?.full_name ?? meta?.display_name ?? meta?.name) as string | undefined;
  const first = full?.trim().split(/\s+/)[0];
  return first && first.length <= 30 ? first : null;
}

function buildContext(origin: string, priceNaira: number, firstName: string | null, hasWebinar: boolean): NurtureContext {
  return {
    firstName,
    hasWebinar,
    price: naira(priceNaira),
    annualPrice: naira(priceNaira * 10),
    twelveMonths: naira(priceNaira * 12),
    links: {
      billing: `${origin}/dashboard/billing`,
      newWebinar: `${origin}/dashboard/new`,
      guide: `${origin}/blog/run-your-first-automated-webinar`,
    },
  };
}

async function sendStep(step: number, to: string, userId: string, ctx: NurtureContext, origin: string, subjectPrefix = "") {
  const def = NURTURE_STEPS.find((s) => s.step === step)!;
  const unsub = unsubscribeUrl(origin, userId);
  const { subject, html } = renderNurtureEmail(def.build(ctx), { firstName: ctx.firstName, origin, unsubscribeUrl: unsub });
  return sendSmtpMail({
    to,
    subject: subjectPrefix + subject,
    html,
    headers: {
      "List-Unsubscribe": `<${unsub}>, <mailto:hello@everconvo.com?subject=unsubscribe>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}

// Sends every step to one address (an admin's), labelled as a test. The
// unsubscribe link in a test points at the admin's own account.
export async function sendNurtureTests(opts: { to: string; userId: string; firstName: string | null; origin: string }) {
  const { data: cfg } = await supabaseAdmin.from("app_config" as any).select("pro_price_naira").eq("id", true).maybeSingle();
  const price = (cfg as { pro_price_naira?: number } | null)?.pro_price_naira ?? 7000;
  const results = [];
  for (const s of NURTURE_STEPS) {
    const ctx = buildContext(opts.origin, price, opts.firstName, false);
    results.push(await sendStep(s.step, opts.to, opts.userId, ctx, opts.origin, `[Test ${s.step}/${NURTURE_STEPS.length}] `));
  }
  return results;
}

// ---- Cron task --------------------------------------------------------------

export async function runNurture(origin: string) {
  const { data: cfgRow } = await supabaseAdmin
    .from("app_config" as any)
    .select("nurture_enabled,nurture_started_at,pro_price_naira")
    .eq("id", true)
    .maybeSingle();
  const cfg = cfgRow as { nurture_enabled: boolean; nurture_started_at: string | null; pro_price_naira: number } | null;
  if (!cfg?.nurture_enabled || !cfg.nurture_started_at) return { ok: true, skipped: "disabled" };

  const now = new Date();
  // Listing every account each minute is wasteful; every 15 minutes is plenty.
  if (now.getUTCMinutes() % 15 !== 0) return { ok: true, skipped: "off-cycle" };
  const hourWat = (now.getUTCHours() + 1) % 24;
  if (hourWat < SEND_HOURS_WAT.from || hourWat >= SEND_HOURS_WAT.to) return { ok: true, skipped: "outside send hours" };

  const startedAt = new Date(cfg.nurture_started_at).getTime();

  // Exclusions: Pro, admins, unsubscribed.
  const [{ data: subs }, { data: roles }, { data: opts }, { data: sends }, { data: wins }] = await Promise.all([
    supabaseAdmin.from("subscriptions" as any).select("user_id,status,current_period_end"),
    supabaseAdmin.from("user_roles" as any).select("user_id").eq("role", "admin"),
    supabaseAdmin.from("email_opt_outs" as any).select("user_id"),
    supabaseAdmin.from("nurture_sends" as any).select("user_id,step,sent_at"),
    supabaseAdmin.from("webinars").select("host_id"),
  ]);
  const pro = new Set(
    ((subs ?? []) as any[])
      .filter((s) => ["active", "non_renewing"].includes(s.status) && (!s.current_period_end || new Date(s.current_period_end) > now))
      .map((s) => s.user_id as string),
  );
  const admins = new Set(((roles ?? []) as any[]).map((r) => r.user_id as string));
  const optedOut = new Set(((opts ?? []) as any[]).map((r) => r.user_id as string));
  const hosts = new Set(((wins ?? []) as any[]).map((w) => w.host_id as string));
  const history = new Map<string, { steps: Set<number>; last: number }>();
  for (const s of (sends ?? []) as any[]) {
    const h = history.get(s.user_id) ?? { steps: new Set<number>(), last: 0 };
    h.steps.add(s.step);
    h.last = Math.max(h.last, new Date(s.sent_at).getTime());
    history.set(s.user_id, h);
  }

  let sent = 0;
  let failed = 0;
  for (let page = 1; page <= 50 && sent < MAX_PER_RUN; page++) {
    const { data: res, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    for (const u of res.users) {
      if (sent >= MAX_PER_RUN) break;
      if (!u.email || !u.email_confirmed_at) continue;
      if (pro.has(u.id) || admins.has(u.id) || optedOut.has(u.id)) continue;
      if ((u as { banned_until?: string }).banned_until) continue;

      // Accounts created before the sequence was switched on start it as if
      // they'd signed up the day before, so their first email goes out now.
      const created = new Date(u.created_at).getTime();
      const anchor = created >= startedAt ? created : startedAt - DAY_MS;
      const daysIn = (now.getTime() - anchor) / DAY_MS;
      const h = history.get(u.id);
      if (h && now.getTime() - h.last < MIN_GAP_DAYS * DAY_MS) continue;
      const next = NURTURE_STEPS.find((s) => !h?.steps.has(s.step));
      if (!next || daysIn < next.day) continue;

      // Claim the step first so an overlapping run can't send it twice.
      const { data: claimed } = await supabaseAdmin
        .from("nurture_sends" as any)
        .upsert({ user_id: u.id, step: next.step }, { onConflict: "user_id,step", ignoreDuplicates: true })
        .select("user_id");
      if (!Array.isArray(claimed) || claimed.length === 0) continue;

      const ctx = buildContext(origin, cfg.pro_price_naira, firstNameOf(u.user_metadata), hosts.has(u.id));
      const result = await sendStep(next.step, u.email, u.id, ctx, origin);
      if (result.ok) sent++;
      else {
        // Release the claim so the step is retried on a later run.
        failed++;
        console.error("[nurture] send failed", u.id, next.step, result.error);
        await supabaseAdmin.from("nurture_sends" as any).delete().eq("user_id", u.id).eq("step", next.step);
      }
    }
    if (res.users.length < 200) break;
  }
  return { ok: true, sent, failed };
}
