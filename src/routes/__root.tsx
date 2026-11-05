import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Toaster } from "@/components/ui/sonner";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

// After a deploy, a tab that was already open still runs the old build. When it
// navigates, it asks for the old build's page files, which no longer exist, and
// the page fails to load. One full reload picks up the new build, so we do that
// automatically (once a minute at most, so a real outage can't loop).
const STALE_BUILD = /dynamically imported module|Importing a module script failed|Unable to preload CSS|Failed to load module script|ChunkLoadError|Loading chunk \d+ failed/i;
const RELOAD_KEY = "convo_stale_reload_at";

function reloadForNewBuild(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 60_000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch { /* storage blocked: still reload once */ }
  window.location.reload();
  return true;
}

// Not every error from an old build names a missing file (a page's data can
// fail too), so on any error ask the server which build it now serves. If it
// isn't the one this tab is running, reload into it, once per new build.
const ENTRY_SCRIPT = /<script[^>]+src="(\/assets\/index-[^"]+\.js)"/;
const RELOADED_BUILD_KEY = "convo_reloaded_build";

async function reloadIfNewBuild(): Promise<boolean> {
  const current = document.querySelector<HTMLScriptElement>('script[src^="/assets/index-"]')?.getAttribute("src");
  if (!current) return false;
  try {
    const html = await (await fetch("/", { cache: "no-store" })).text();
    const latest = html.match(ENTRY_SCRIPT)?.[1];
    if (!latest || latest === current) return false;
    if (sessionStorage.getItem(RELOADED_BUILD_KEY) === latest) return false;
    sessionStorage.setItem(RELOADED_BUILD_KEY, latest);
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

function ErrorComponent({ error }: ErrorComponentProps) {
  console.error(error);
  const message = String((error as { message?: string })?.message ?? error);
  const stale = STALE_BUILD.test(message);
  const [reloading, setReloading] = useState(false);
  useEffect(() => {
    if (stale && reloadForNewBuild()) {
      setReloading(true);
      return;
    }
    let cancelled = false;
    reloadIfNewBuild().then((reloaded) => { if (reloaded && !cancelled) setReloading(true); });
    return () => { cancelled = true; };
  }, [stale]);

  if (reloading) {
    return <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">Updating Convo…</div>;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        {/* The underlying error, so a screenshot of this page says what failed. */}
        <p className="mt-3 break-words font-mono text-xs text-muted-foreground/60">{message.slice(0, 200)}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Convo" },
      { name: "description", content: "Automated webinars that feel live. Record once, and Convo presents it on your schedule with a countdown, reminders and a Pay Now button. Priced in Naira." },
      { name: "theme-color", content: "#0A0E1A" },
      { property: "og:title", content: "Convo: automated webinars that feel live" },
      { property: "og:description", content: "Record once. Present every night. Priced in Naira." },
      { property: "og:type", content: "website" },
      { property: "og:site_name", content: "Convo" },
      { property: "og:image", content: "https://everconvo.com/og-image.png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Convo: automated webinars that feel live" },
      { name: "twitter:description", content: "Record once. Present every night. Priced in Naira." },
      { name: "twitter:image", content: "https://everconvo.com/og-image.png" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // Vite reports a failed page-file load here before React ever sees it.
  useEffect(() => {
    const onPreloadError = (e: Event) => { if (reloadForNewBuild()) e.preventDefault(); };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => window.removeEventListener("vite:preloadError", onPreloadError);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
