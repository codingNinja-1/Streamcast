import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => ((m as { default?: ServerEntry }).default ?? (m as unknown as ServerEntry)),
    );
  }
  return serverEntryPromise;
}

function brandedErrorResponse(): Response {
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isCatastrophicSsrErrorBody(body: string, responseStatus: number): boolean {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return false;
  }

  if (!payload || Array.isArray(payload) || typeof payload !== "object") {
    return false;
  }

  const fields = payload as Record<string, unknown>;
  const expectedKeys = new Set(["message", "status", "unhandled"]);
  if (!Object.keys(fields).every((key) => expectedKeys.has(key))) {
    return false;
  }

  return (
    fields.unhandled === true &&
    fields.message === "HTTPError" &&
    (fields.status === undefined || fields.status === responseStatus)
  );
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isCatastrophicSsrErrorBody(body, response.status)) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return brandedErrorResponse();
}

async function callHook(path: string, handler: ServerEntry, env: unknown, ctx: unknown) {
  const origin = process.env.PUBLIC_ORIGIN;
  const secret = process.env.CRON_SECRET;
  if (!origin || !secret) {
    console.error(`[cron] Missing PUBLIC_ORIGIN or CRON_SECRET, skipping ${path}`);
    return;
  }
  const request = new Request(`${origin}${path}`, {
    method: "POST",
    headers: { "x-cron-secret": secret },
  });
  try {
    const response = await handler.fetch(request, env, ctx);
    if (!response.ok) {
      console.error(`[cron] ${path} returned ${response.status}: ${await response.text()}`);
    }
  } catch (error) {
    console.error(`[cron] ${path} threw`, error);
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return brandedErrorResponse();
    }
  },
  // Cloudflare Cron Trigger (see wrangler.jsonc `triggers.crons`) — runs the
  // occurrence scheduler and email dispatcher on a fixed interval, since
  // nothing else in this deployment target drives them.
  async scheduled(_event: unknown, env: unknown, ctx: unknown) {
    const handler = await getServerEntry();
    await callHook("/api/public/hooks/scheduler", handler, env, ctx);
    await callHook("/api/public/hooks/email-dispatcher", handler, env, ctx);
  },
};
