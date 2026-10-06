import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { useConvoPixel } from "@/hooks/use-convo-pixel";
import { BLOG_LIST_COLUMNS, formatPostDate, type BlogPost } from "@/lib/blog";

type PostSummary = Omit<BlogPost, "body">;

export const Route = createFileRoute("/blog/")({
  loader: async () => {
    const { data, error } = await supabase
      .from("blog_posts" as any)
      .select(BLOG_LIST_COLUMNS)
      .eq("status", "published")
      .order("published_at", { ascending: false })
      .limit(100);
    if (error) throw error;
    return { posts: (data ?? []) as unknown as PostSummary[] };
  },
  head: () => ({
    meta: [
      { title: "Blog — Convo" },
      { name: "description", content: "Guides on automated webinars, selling online and growing your audience in Nigeria, from the Convo team." },
      { property: "og:title", content: "The Convo blog" },
      { property: "og:description", content: "Guides on automated webinars, selling online and growing your audience in Nigeria." },
      { property: "og:url", content: "https://everconvo.com/blog" },
    ],
    links: [{ rel: "canonical", href: "https://everconvo.com/blog" }],
  }),
  component: BlogIndex,
});

function BlogIndex() {
  useConvoPixel();
  const { posts } = Route.useLoaderData();
  const [featured, ...rest] = posts;

  return (
    <div className="min-h-screen bg-hero text-foreground">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-14 sm:px-6 lg:pt-20">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-primary">The Convo blog</p>
          <h1 className="mt-2 text-balance text-4xl font-semibold tracking-tight sm:text-5xl">Sell more with webinars</h1>
          <p className="mt-4 text-lg text-muted-foreground">
            Practical guides on automated webinars, pitching, and growing an audience that pays, written for creators and coaches in Nigeria.
          </p>
        </div>

        {posts.length === 0 ? (
          <div className="mt-14 rounded-xl border border-dashed border-border bg-card/40 p-10 text-center text-muted-foreground">
            No posts yet. Check back soon.
          </div>
        ) : (
          <>
            <FeaturedCard post={featured} />
            {rest.length > 0 && (
              <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {rest.map((p) => <PostCard key={p.id} post={p} />)}
              </div>
            )}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function Cover({ url, title, className }: { url: string | null; title: string; className: string }) {
  if (url) return <img src={url} alt="" className={`${className} object-cover`} loading="lazy" />;
  // No cover: a branded placeholder with the title's first letter.
  return (
    <div className={`${className} grid place-items-center bg-gradient-to-br from-blue-500/25 via-cyan-400/10 to-transparent`}>
      <span className="text-5xl font-semibold text-primary/60">{title.charAt(0).toUpperCase()}</span>
    </div>
  );
}

function FeaturedCard({ post }: { post: PostSummary }) {
  return (
    <Link
      to="/blog/$slug"
      params={{ slug: post.slug }}
      className="group mt-12 grid overflow-hidden rounded-2xl border border-border bg-card shadow-card transition-colors hover:border-primary/50 md:grid-cols-[1.2fr_1fr]"
    >
      <Cover url={post.cover_url} title={post.title} className="aspect-[16/9] w-full md:aspect-auto md:h-full md:min-h-72" />
      <div className="flex flex-col justify-center p-6 sm:p-8">
        <time className="text-xs text-muted-foreground" dateTime={post.published_at ?? undefined}>{formatPostDate(post.published_at)}</time>
        <h2 className="mt-2 text-balance text-2xl font-semibold tracking-tight group-hover:text-primary sm:text-3xl">{post.title}</h2>
        {post.excerpt && <p className="mt-3 line-clamp-4 text-muted-foreground">{post.excerpt}</p>}
        <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-primary">
          Read post <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
}

function PostCard({ post }: { post: PostSummary }) {
  return (
    <Link
      to="/blog/$slug"
      params={{ slug: post.slug }}
      className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-card transition-colors hover:border-primary/50"
    >
      <Cover url={post.cover_url} title={post.title} className="aspect-[16/9] w-full" />
      <div className="flex flex-1 flex-col p-5">
        <time className="text-xs text-muted-foreground" dateTime={post.published_at ?? undefined}>{formatPostDate(post.published_at)}</time>
        <h3 className="mt-1.5 text-lg font-semibold leading-snug group-hover:text-primary">{post.title}</h3>
        {post.excerpt && <p className="mt-2 line-clamp-3 text-sm text-muted-foreground">{post.excerpt}</p>}
      </div>
    </Link>
  );
}
