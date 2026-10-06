// WhatsApp through Termii (developers.termii.com). Needs three env vars:
//   TERMII_API_KEY             from the Termii dashboard
//   TERMII_BASE_URL            your account's base URL, shown on the dashboard
//   TERMII_WHATSAPP_DEVICE_ID  the WhatsApp number (device) registered on Termii
// Messages to people who haven't written to you in the last 24 hours must use
// a template approved by WhatsApp; free-form text only works inside that window.

export function termiiStatus() {
  return {
    apiKey: !!process.env.TERMII_API_KEY,
    baseUrl: !!process.env.TERMII_BASE_URL,
    deviceId: !!process.env.TERMII_WHATSAPP_DEVICE_ID,
  };
}

export function termiiConfigured() {
  const s = termiiStatus();
  return s.apiKey && s.baseUrl && s.deviceId;
}

type TermiiResult = { ok: true; messageId: string | null } | { ok: false; error: string };

async function post(path: string, body: Record<string, unknown>): Promise<TermiiResult> {
  if (!termiiConfigured()) return { ok: false, error: "Termii isn't set up (missing TERMII_API_KEY, TERMII_BASE_URL or TERMII_WHATSAPP_DEVICE_ID)" };
  const base = process.env.TERMII_BASE_URL!.replace(/\/+$/, "").replace(/^(?!https?:\/\/)/, "https://");
  try {
    const res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...body, api_key: process.env.TERMII_API_KEY, device_id: process.env.TERMII_WHATSAPP_DEVICE_ID }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => null)) as { code?: string; message?: string; message_id_str?: string; message_id?: string } | null;
    if (!res.ok || (json?.code && json.code !== "ok")) {
      return { ok: false, error: json?.message ?? `Termii responded ${res.status}` };
    }
    return { ok: true, messageId: json?.message_id_str ?? json?.message_id ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Termii request failed" };
  }
}

// Termii wants the number without "+".
const termiiNumber = (e164: string) => e164.replace(/^\+/, "");

// Approved template message. `data` keys match the template's variables:
// "1", "2", … for {{1}}, {{2}}, …
export function sendWhatsAppTemplate(opts: { to: string; templateId: string; data: Record<string, string> }) {
  return post("/api/send/template", { phone_number: termiiNumber(opts.to), template_id: opts.templateId, data: opts.data });
}

// Free-form text. Only delivered within 24 hours of the person messaging you.
export function sendWhatsAppText(opts: { to: string; text: string }) {
  return post("/api/whatsapp/freeform", { phone_number: termiiNumber(opts.to), content: opts.text, preview_url: true });
}
