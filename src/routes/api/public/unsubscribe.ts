import { createFileRoute } from "@tanstack/react-router";
import { optOut, verifyUnsubscribeToken } from "@/lib/nurture.server";

// Unsubscribe from follow-up emails. GET shows a confirm button rather than
// unsubscribing straight away, because mail scanners open links in emails.
// POST unsubscribes; it's also the target of Gmail/Yahoo one-click
// unsubscribe (List-Unsubscribe-Post).

function page(title: string, body: string) {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Convo</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0A0E1A;color:#F3F6FB;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;padding:16px}
.c{max-width:420px;text-align:center}h1{font-size:22px;margin:16px 0 8px}p{color:#9AA6BC;line-height:1.6;margin:0 0 20px}
button,a.b{display:inline-block;border:0;border-radius:10px;background:#0072E8;color:#fff;font:600 15px inherit;padding:12px 22px;cursor:pointer;text-decoration:none}a{color:#7DB8FF}</style></head>
<body><div class="c"><img src="/logo-email.png" alt="Convo" height="32">${body}</div></body></html>`,
    { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

function params(request: Request) {
  const url = new URL(request.url);
  return { u: url.searchParams.get("u") ?? "", t: url.searchParams.get("t") ?? "" };
}

const invalid = () =>
  page("Link not valid", `<h1>This link isn't valid</h1><p>It may have been cut off. Reply to any Convo email and we'll unsubscribe you.</p>`);

export const Route = createFileRoute("/api/public/unsubscribe")({
  server: {
    handlers: {
      GET: ({ request }) => {
        const { u, t } = params(request);
        if (!u || !t || !verifyUnsubscribeToken(u, t)) return invalid();
        return page(
          "Unsubscribe",
          `<h1>Unsubscribe from Convo tips?</h1><p>You'll stop getting our follow-up emails. Emails about your account, payments and webinars will still arrive.</p>
<form method="post"><button type="submit">Unsubscribe</button></form>`,
        );
      },
      POST: async ({ request }) => {
        const { u, t } = params(request);
        if (!u || !t || !verifyUnsubscribeToken(u, t)) return invalid();
        await optOut(u);
        return page("Unsubscribed", `<h1>You're unsubscribed</h1><p>You won't get any more follow-up emails from us.</p><a class="b" href="/dashboard">Back to Convo</a>`);
      },
    },
  },
});
