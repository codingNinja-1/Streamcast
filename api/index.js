// Vercel Node.js Function entry point — bridges the Web-standard {fetch}
// handler (built by `vite build --mode node`) onto Vercel's Node runtime,
// same adapter used by server-node.mjs for other Node hosts.
import { createServerAdapter } from "@whatwg-node/server";

let handlerPromise;
async function getHandler() {
  if (!handlerPromise) {
    handlerPromise = import("../dist/server/server.js").then((m) => m.default);
  }
  return handlerPromise;
}

export default createServerAdapter(async (request) => {
  const handler = await getHandler();
  return handler.fetch(request, process.env, {});
});
