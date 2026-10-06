import { createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

const ORIGIN = "https://everconvo.com";

// Homepage, blog index and every published post, for search engines.
async function handleSitemap() {
  const { data } = await supabase
    .from("blog_posts" as any)
    .select("slug,updated_at")
    .eq("status", "published")
    .order("published_at", { ascending: false });
  const posts = (data ?? []) as unknown as { slug: string; updated_at: string }[];
  const urls = [
    { loc: `${ORIGIN}/` },
    { loc: `${ORIGIN}/blog`, lastmod: posts[0]?.updated_at },
    ...posts.map((p) => ({ loc: `${ORIGIN}/blog/${p.slug}`, lastmod: p.updated_at })),
  ];
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    urls.map((u) => `  <url><loc>${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ""}</url>`).join("\n") +
    `\n</urlset>\n`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
}

export const Route = createFileRoute("/sitemap.xml")({
  server: { handlers: { GET: handleSitemap } },
});
