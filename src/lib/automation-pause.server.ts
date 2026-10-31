import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { createAdminNotification } from "@/lib/admin-notify";
import { emailUser } from "@/lib/pro-transfer.server";

// Automated webinars are the Pro feature: when a host's Pro ends, their
// automated webinars keep running for 3 days, then pause until they renew
// (sync_automation_pauses, 20261101120000). This tells the host at each step.

type Change = { action: "warned" | "paused" | "resumed"; webinar_id: string; host_id: string; title: string; pause_at: string | null };

const quoted = (titles: string[]) => titles.map((t) => `“${t}”`).join(", ");

function dayStr(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Lagos" });
}

function whenStr(iso: string) {
  return new Date(iso).toLocaleString("en-GB", {
    weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos",
  }) + " (WAT)";
}

// Cron task (called from /tick).
export async function runAutomationPauses(origin: string) {
  const { data, error } = await supabaseAdmin.rpc("sync_automation_pauses" as any);
  if (error) {
    // Migration not applied yet: nothing to do.
    if (/sync_automation_pauses/.test(error.message)) return { ok: true, skipped: "migration not applied" };
    throw new Error(error.message);
  }
  const changes = (data ?? []) as Change[];
  const billingUrl = `${origin}/dashboard/billing`;

  // One message per host and step, covering all their webinars.
  const groups = new Map<string, Change[]>();
  for (const c of changes) {
    const key = `${c.host_id}:${c.action}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }

  for (const list of groups.values()) {
    const { host_id: userId, action } = list[0];
    const titles = quoted(list.map((c) => c.title));
    const many = list.length > 1;
    if (action === "warned") {
      const when = whenStr(list[0].pause_at!);
      await emailUser(
        userId,
        `Your automated webinar${many ? "s" : ""} will pause on ${dayStr(list[0].pause_at!)}`,
        `Your Convo Pro has ended. Automated webinars are a Pro feature, so ${titles} will keep running until ${when} and then pause.\n\nWhile ${many ? "they're" : "it's"} paused, no new sessions start, nobody new can register, and people already registered for later sessions won't get reminders.\n\nRenew Pro before then and nothing changes. If you renew after, ${many ? "they" : "it"} start${many ? "" : "s"} running again within a minute.`,
        billingUrl,
      );
      await createAdminNotification({
        userId, type: "payment", emailed: true,
        title: `Automated webinar${many ? "s" : ""} pause${many ? "" : "s"} soon`,
        body: `${titles} pause${many ? "" : "s"} on ${when} unless you renew Pro.`,
      });
    } else if (action === "paused") {
      await emailUser(
        userId,
        `Your automated webinar${many ? "s are" : " is"} paused`,
        `${titles} ${many ? "are" : "is"} now paused because your Convo Pro has ended. No new sessions will start and the registration page isn't taking new sign-ups.\n\nRenew Pro from your Billing page and ${many ? "they" : "it"} start${many ? "" : "s"} running again within a minute. People registered for upcoming sessions get their reminders back.`,
        billingUrl,
      );
      await createAdminNotification({
        userId, type: "payment", emailed: true,
        title: `Automated webinar${many ? "s" : ""} paused`,
        body: `${titles} paused because Pro ended. Renew to restart.`,
      });
      await createAdminNotification({
        type: "payment",
        title: "Automated webinar paused",
        body: `${titles} paused: the host's Pro ended more than 3 days ago.`,
        metadata: { user_id: userId },
      });
    } else {
      await createAdminNotification({
        userId, type: "payment",
        title: `Automated webinar${many ? "s" : ""} running again`,
        body: `${titles} ${many ? "are" : "is"} running again now that you're on Pro.`,
      });
    }
  }

  const count = (a: Change["action"]) => changes.filter((c) => c.action === a).length;
  return { ok: true, warned: count("warned"), paused: count("paused"), resumed: count("resumed") };
}
