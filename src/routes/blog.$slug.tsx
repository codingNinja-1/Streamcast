import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useMemo } from "react";
import { ArrowLeft } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { useConvoPixel } from "@/hooks/use-convo-pixel";
import { formatPostDate, readingMinutes, renderMarkdown, type BlogPost } from "@/lib/blog";

const signup = { mode: "signup" } as any;

export const Route = createFileRoute("/blog/$slug")({
  loader: async ({ params }) => {
    const { data, error } = await supabase
      .from("blog_posts" as any)
      .select("*")
      .eq("slug", params.slug)
      .eq("status", "published")
      .maybeSingle();
    if (error) throw error;
    if (!data) throw notFound();
    return { post: data as unknown as BlogPost };
  },
  head: ({ loaderData }) => {
    if (!loaderData) return {};
    const p = loaderData.post;
    const url = `https://everconvo.com/blog/${p.slug}`;
    const description = p.excerpt || p.body.replace(/[#*_>`[\]()!-]/g, "").slice(0, 160);
    const image = p.cover_url ?? "https://everconvo.com/og-image.png";
    return {
      meta: [
        { title: `${p.title} — Convo blog` },
        { name: "description", content: description },
        { property: "og:type", content: "article" },
        { property: "og:title", content: p.title },
        { property: "og:description", content: description },
        { property: "og:url", content: url },
        { property: "og:image", content: image },
        { name: "twitter:title", content: p.title },
        { name: "twitter:description", content: description },
        { name: "twitter:image", content: image },
        ...(p.published_at ? [{ property: "article:published_time", content: p.published_at }] : []),
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BlogPosting",
            headline: p.title,
            description,
            image,
            datePublished: p.published_at,
            dateModified: p.updated_at,
            mainEntityOfPage: url,
            publisher: { "@type": "Organization", name: "Convo", logo: { "@type": "ImageObject", url: "https://everconvo.com/icon-512.png" } },
          }).replace(/</g, "\\u003c"),
        },
      ],
    };
  },
  component: BlogPostPage,
  notFoundComponent: PostNotFound,
});

function BlogPostPage() {
  useConvoPixel();
  const { post } = Route.useLoaderData();
  const html = useMemo(() => renderMarkdown(post.body), [post.body]);

  return (
    <div className="min-h-screen bg-hero text-foreground">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-10 sm:px-6 lg:pt-14">
        <Link to="/blog" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> All posts
        </Link>

        <header className="mt-6">
          <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl">{post.title}</h1>
          {post.excerpt && <p className="mt-4 text-lg text-muted-foreground">{post.excerpt}</p>}
          <div className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
            <time dateTime={post.published_at ?? undefined}>{formatPostDate(post.published_at)}</time>
            <span aria-hidden>·</span>
            <span>{readingMinutes(post.body)} min read</span>
          </div>
        </header>

        {post.cover_url && (
          <img src={post.cover_url} alt="" className="mt-8 aspect-[16/9] w-full rounded-2xl border border-border object-cover" />
        )}

        <article className="blog-prose mt-10" dangerouslySetInnerHTML={{ __html: html }} />

        <aside className="mt-16 rounded-2xl border border-border bg-card p-6 text-center shadow-card sm:p-8">
          <h2 className="text-balance text-2xl font-semibold tracking-tight">Record once. Present every night.</h2>
          <p className="mx-auto mt-2 max-w-md text-muted-foreground">
            Convo runs your webinar on a schedule with a countdown, reminder emails and a Pay Now button. Priced in Naira.
          </p>
          <Link to="/login" search={signup} className="mt-5 inline-block">
            <Button className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">Start free</Button>
          </Link>
        </aside>
      </main>
      <SiteFooter />
    </div>
  );
}

function PostNotFound() {
  return (
    <div className="min-h-screen bg-hero text-foreground">
      <SiteHeader />
      <main className="mx-auto max-w-xl px-4 py-24 text-center sm:px-6">
        <h1 className="text-2xl font-semibold">Post not found</h1>
        <p className="mt-2 text-muted-foreground">It may have been moved or unpublished.</p>
        <Link to="/blog" className="mt-6 inline-block"><Button variant="outline">Back to the blog</Button></Link>
      </main>
      <SiteFooter />
    </div>
  );
}
