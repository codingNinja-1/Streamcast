// Node HTTP entry point for non-Cloudflare hosts (Render, Railway, Fly.io, etc).
// Build with `vite build --mode node` first (see package.json "build:node"),
// which skips the Cloudflare plugin and leaves src/server.ts's plain
// {fetch, scheduled} export as-is. This file bridges that Web-standard
// handler onto an actual listening Node HTTP server.
import { createServer } from "node:http";
import { createServerAdapter } from "@whatwg-node/server";

const { default: handler } = await import("./dist/server/server.js");

const adapter = createServerAdapter((request) => handler.fetch(request, process.env, {}));

const port = process.env.PORT || 3000;
createServer(adapter).listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
