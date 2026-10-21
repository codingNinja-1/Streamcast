import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, FileText, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AdminGate } from "@/components/admin-gate";
import { BLOG_LIST_COLUMNS, formatPostDate, type BlogPost } from "@/lib/blog";

export const Route = createFileRoute("/_app/dashboard/blog/")({
  head: () => ({ meta: [{ title: "Blog — Convo admin" }] }),
  component: () => <AdminGate><BlogAdminList /></AdminGate>,
});

function BlogAdminList() {
  const { data: posts, isLoading, error } = useQuery({
    queryKey: ["admin-blog-posts"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("blog_posts" as any)
        .select(BLOG_LIST_COLUMNS)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as Omit<BlogPost, "body">[];
    },
  });

  return (
    <div className="w-full p-6 md:p-8">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 font-mono text-[11px] font-semibold tracking-[0.2em] text-muted-foreground">CONTENT</div>
          <h1 className="font-display text-3xl font-bold tracking-tight md:text-4xl">Blog</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Posts appear at{" "}
            <a href="/blog" target="_blank" rel="noreferrer" className="text-primary underline">everconvo.com/blog</a>{" "}
            once published.
          </p>
        </div>
        <Link to="/dashboard/blog/$id" params={{ id: "new" }}>
          <Button className="gap-1.5"><Plus className="h-4 w-4" /> New post</Button>
        </Link>
      </div>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">{(error as Error).message}</p>
      ) : !posts?.length ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center">
          <FileText className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No posts yet. Write your first one.</p>
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card/70 shadow-card">
          {posts.map((p) => (
            <li key={p.id} className="flex items-center gap-4 p-4">
              {p.cover_url ? (
                <img src={p.cover_url} alt="" className="hidden h-14 w-24 shrink-0 rounded-md object-cover sm:block" />
              ) : (
                <div className="hidden h-14 w-24 shrink-0 rounded-md bg-muted sm:block" />
              )}
              <div className="min-w-0 flex-1">
                <Link to="/dashboard/blog/$id" params={{ id: p.id }} className="block truncate font-medium hover:text-primary">
                  {p.title || "Untitled"}
                </Link>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {p.status === "published" ? `Published ${formatPostDate(p.published_at)}` : `Edited ${formatPostDate(p.updated_at)}`} · /blog/{p.slug}
                </p>
              </div>
              <Badge variant={p.status === "published" ? "default" : "secondary"} className="shrink-0 capitalize">{p.status}</Badge>
              {p.status === "published" && (
                <a href={`/blog/${p.slug}`} target="_blank" rel="noreferrer" aria-label="View post" className="shrink-0 text-muted-foreground hover:text-foreground">
                  <ExternalLink className="h-4 w-4" />
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
