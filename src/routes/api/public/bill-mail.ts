import { createFileRoute } from "@tanstack/react-router";
import { runBillOutbox } from "@/lib/bill-mail.server";

// Pinged by bill.everconvo.com right after a sign-up, sign-in or reset
// request, so the email goes out in seconds instead of waiting for the
// once-a-minute /tick. It only sends what bill_* functions already queued (and
// /tick sends those anyway), so it needs no secret: calling it can't create
// or redirect an email.

const ALLOWED = new Set(["https://bill.everconvo.com", "http://localhost:8090"]);

function cors(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  return ALLOWED.has(origin)
    ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", Vary: "Origin" }
    : {};
}

export const Route = createFileRoute("/api/public/bill-mail")({
  server: {
    handlers: {
      OPTIONS: ({ request }) => new Response(null, { status: 204, headers: cors(request) }),
      POST: async ({ request }) => {
        try {
          const r = await runBillOutbox(5);
          return Response.json({ ok: true, sent: r.sent }, { headers: cors(request) });
        } catch (e) {
          console.error("[bill-mail]", e);
          return Response.json({ ok: false }, { status: 500, headers: cors(request) });
        }
      },
    },
  },
});
