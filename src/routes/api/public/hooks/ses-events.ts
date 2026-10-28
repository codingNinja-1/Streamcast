import { createFileRoute } from "@tanstack/react-router";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { allowedTopic, isAwsSubscribeUrl, isSnsMessage, verifySnsMessage } from "@/lib/sns-verify.server";

// Amazon SES delivery reports, delivered by SNS. SES reports each email it
// accepted as delivered, bounced or marked as spam; this matches the report to
// the email by SES's message ID (saved on send) and records the outcome on the
// email_jobs row (registrant emails) or mail_log row (everything else).
// Only signed messages from the topic in SES_SNS_TOPIC_ARN are accepted.

type Status = "delayed" | "delivered" | "bounced" | "complaint";
// A later, weaker report never overwrites a stronger one (a delivery report
// arriving after a complaint, say).
const RANK: Record<Status, number> = { delayed: 1, delivered: 2, bounced: 3, complaint: 4 };

type SesEvent = {
  notificationType?: string; // identity notifications
  eventType?: string; // configuration-set event publishing
  mail?: { messageId?: string; timestamp?: string };
  delivery?: { timestamp?: string; smtpResponse?: string };
  bounce?: { bounceType?: string; bounceSubType?: string; timestamp?: string; bouncedRecipients?: { emailAddress?: string; diagnosticCode?: string }[] };
  complaint?: { timestamp?: string; complaintFeedbackType?: string };
  deliveryDelay?: { timestamp?: string; delayType?: string };
};

export function outcomeOf(e: SesEvent): { status: Status; detail: string; at: string } | null {
  const type = e.notificationType ?? e.eventType;
  const now = new Date().toISOString();
  if (type === "Delivery") {
    return { status: "delivered", detail: e.delivery?.smtpResponse ?? "Delivered", at: e.delivery?.timestamp ?? now };
  }
  if (type === "Bounce") {
    const b = e.bounce ?? {};
    const diag = b.bouncedRecipients?.find((r) => r.diagnosticCode)?.diagnosticCode;
    const kind = b.bounceType === "Permanent" ? "Bounced" : "Soft bounce";
    return {
      status: b.bounceType === "Permanent" ? "bounced" : "delayed",
      detail: [`${kind}${b.bounceSubType ? ` (${b.bounceSubType})` : ""}`, diag].filter(Boolean).join(": "),
      at: b.timestamp ?? now,
    };
  }
  if (type === "Complaint") {
    const kind = e.complaint?.complaintFeedbackType;
    return { status: "complaint", detail: `Marked as spam${kind ? ` (${kind})` : ""}`, at: e.complaint?.timestamp ?? now };
  }
  if (type === "DeliveryDelay") {
    return { status: "delayed", detail: `Delivery delayed${e.deliveryDelay?.delayType ? ` (${e.deliveryDelay.delayType})` : ""}`, at: e.deliveryDelay?.timestamp ?? now };
  }
  return null;
}

async function record(messageId: string, outcome: { status: Status; detail: string; at: string }) {
  let matched = 0;
  for (const table of ["email_jobs", "mail_log"] as const) {
    const { data } = await supabaseAdmin.from(table as any).select("id,delivery_status").eq("provider_message_id", messageId);
    for (const row of (data ?? []) as unknown as { id: string; delivery_status: Status | null }[]) {
      matched++;
      if (row.delivery_status && RANK[row.delivery_status] > RANK[outcome.status]) continue;
      await supabaseAdmin
        .from(table as any)
        .update({ delivery_status: outcome.status, delivery_detail: outcome.detail.slice(0, 500), delivery_at: outcome.at })
        .eq("id", row.id);
    }
  }
  return matched;
}

async function handle(request: Request) {
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  if (!isSnsMessage(body)) return new Response("Bad request", { status: 400 });
  if (!allowedTopic(body.TopicArn)) {
    console.warn(`[ses-events] rejected topic ${body.TopicArn} (not in SES_SNS_TOPIC_ARN)`);
    return new Response("Forbidden: topic not in SES_SNS_TOPIC_ARN", { status: 403 });
  }
  if (!(await verifySnsMessage(body))) {
    console.warn(`[ses-events] bad SNS signature (${body.Type}, version ${body.SignatureVersion}, cert ${body.SigningCertURL})`);
    return new Response("Forbidden: bad SNS signature", { status: 403 });
  }

  if (body.Type === "SubscriptionConfirmation") {
    if (!isAwsSubscribeUrl(body.SubscribeURL)) return new Response("Bad request", { status: 400 });
    const res = await fetch(body.SubscribeURL);
    console.log(`[ses-events] subscription confirmation for ${body.TopicArn}: AWS answered ${res.status}`);
    return new Response(res.ok ? "Subscribed" : "Subscribe failed", { status: res.ok ? 200 : 502 });
  }
  if (body.Type !== "Notification") return new Response("OK");

  let event: SesEvent;
  try {
    event = JSON.parse(body.Message);
  } catch {
    return new Response("OK"); // not an SES report; nothing to record
  }
  const messageId = event.mail?.messageId;
  const outcome = outcomeOf(event);
  if (!messageId || !outcome) return new Response("OK");
  const matched = await record(messageId, outcome);
  return Response.json({ ok: true, status: outcome.status, matched });
}

export const Route = createFileRoute("/api/public/hooks/ses-events")({
  server: {
    handlers: {
      POST: ({ request }) => handle(request),
      // Setup check: whether SES_SNS_TOPIC_ARN is set on this deployment and
      // the topic names it allows (the last part of each ARN, not the ARN).
      GET: () => {
        const topics = (process.env.SES_SNS_TOPIC_ARN ?? "").split(",").map((t) => t.trim()).filter(Boolean);
        return Response.json({
          topicConfigured: topics.length > 0,
          topics: topics.map((t) => ({ name: t.split(":").pop(), looksLikeTopicArn: /^arn:aws:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]+$/.test(t) })),
        });
      },
    },
  },
});
