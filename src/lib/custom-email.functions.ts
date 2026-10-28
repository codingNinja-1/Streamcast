import { createServerFn } from "@tanstack/react-start";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { sendSmtpMail } from "@/lib/smtp";
import { renderTemplateEmail } from "@/lib/email-template";
import type { Database } from "@/integrations/supabase/types";

export const sendCustomEmail = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      webinarId: z.string().uuid(),
      accessToken: z.string().min(1),
      subject: z.string().trim().min(1).max(200),
      message: z.string().trim().min(1).max(20_000),
      registrationIds: z.array(z.string().uuid()).optional(),
    }).parse,
  )
  .handler(async ({ data }) => {
    const SUPABASE_URL = process.env.SUPABASE_URL!;
    const SUPABASE_PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY!;
    const supabase = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${data.accessToken}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: claims, error: claimsErr } = await supabase.auth.getClaims(data.accessToken);
    if (claimsErr || !claims?.claims?.sub) throw new Error("Unauthorized");
    const userId = claims.claims.sub;

    const { data: webinar, error: webinarErr } = await supabase
      .from("webinars")
      .select("id,title,host_id")
      .eq("id", data.webinarId)
      .single();
    if (webinarErr || !webinar) throw new Error("Webinar not found");
    if (webinar.host_id !== userId) throw new Error("Not the host");

    let regQuery = supabaseAdmin
      .from("registrations")
      .select("id,email,name")
      .eq("webinar_id", data.webinarId);
    if (data.registrationIds && data.registrationIds.length > 0) {
      regQuery = regQuery.in("id", data.registrationIds);
    }
    const { data: registrations, error: regErr } = await regQuery;
    if (regErr) throw new Error(regErr.message);
    if (!registrations || registrations.length === 0) {
      return { sent: 0, failed: 0, results: [] as { registrationId: string; ok: boolean; error?: string }[] };
    }

    const results: { registrationId: string; ok: boolean; error?: string }[] = [];
    for (const reg of registrations) {
      const { subject, html } = renderTemplateEmail({
        template: { subject: data.subject, body: data.message },
        toName: reg.name,
        vars: {},
        joinUrl: null,
        registrationUrl: null,
      });
      const result = await sendSmtpMail({ to: reg.email, subject, html, log: false }); // recorded in email_jobs below
      results.push({ registrationId: reg.id, ok: result.ok, error: result.error });

      const { data: job } = await supabaseAdmin.from("email_jobs").insert({
        kind: "custom",
        to_email: reg.email,
        to_name: reg.name,
        webinar_id: data.webinarId,
        registration_id: reg.id,
        send_at: new Date().toISOString(),
        sent_at: result.ok ? new Date().toISOString() : null,
        error: result.error ?? null,
        attempts: 1,
        preview_subject: subject,
        preview_html: html,
      }).select("id").single();
      // Lets SES delivery and bounce reports find this email (ses-events hook).
      if (job && result.messageId) await supabaseAdmin.from("email_jobs").update({ provider_message_id: result.messageId } as any).eq("id", job.id);
    }

    return {
      sent: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      results,
    };
  });
