import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ExternalLink, ImagePlus, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { AdminGate } from "@/components/admin-gate";
import { blogSlugify, readingMinutes, renderMarkdown, type BlogPost } from "@/lib/blog";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/dashboard/blog/$id")({
  head: () => ({ meta: [{ title: "Edit post — Convo admin" }] }),
  component: () => <AdminGate><BlogEditorPage /></AdminGate>,
});

type Form = { title: string; slug: string; excerpt: string; body: string; cover_url: string };
const EMPTY: Form = { title: "", slug: "", excerpt: "", body: "", cover_url: "" };

async function uploadImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  if (file.size > 5 * 1024 * 1024) throw new Error("Images must be under 5 MB.");
  const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
  const path = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from("blog").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return supabase.storage.from("blog").getPublicUrl(path).data.publicUrl;
}

function BlogEditorPage() {
  const { id } = Route.useParams();
  const isNew = id === "new";
  const { data: post, isLoading, error } = useQuery({
    queryKey: ["admin-blog-post", id],
    enabled: !isNew,
    queryFn: async () => {
      const { data, error } = await supabase.from("blog_posts" as any).select("*").eq("id", id).maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("Post not found.");
      return data as unknown as BlogPost;
    },
  });

  if (!isNew && isLoading) return <div className="grid min-h-[50vh] place-items-center text-muted-foreground">Loading…</div>;
  if (!isNew && (error || !post)) {
    return (
      <div className="mx-auto max-w-md p-10 text-center">
        <p className="text-sm text-destructive">{(error as Error)?.message ?? "Post not found."}</p>
        <Link to="/dashboard/blog" className="mt-4 inline-block text-sm text-primary underline">Back to posts</Link>
      </div>
    );
  }
  // Keyed so switching from "new" to the saved post's id starts from fresh state.
  return <BlogEditor key={post?.id ?? "new"} post={post ?? null} />;
}

function BlogEditor({ post }: { post: BlogPost | null }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const initial: Form = post
    ? { title: post.title, slug: post.slug, excerpt: post.excerpt, body: post.body, cover_url: post.cover_url ?? "" }
    : EMPTY;
  const [saved, setSaved] = useState<Form>(initial);
  const [form, setForm] = useState<Form>(initial);
  const [status, setStatus] = useState<BlogPost["status"]>(post?.status ?? "draft");
  // A new post's slug follows its title until the slug is edited by hand.
  const [slugTouched, setSlugTouched] = useState(!!post);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [uploading, setUploading] = useState<"cover" | "inline" | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const inlineInput = useRef<HTMLInputElement>(null);

  const dirty = (Object.keys(form) as (keyof Form)[]).some((k) => form[k] !== saved[k]);
  const previewHtml = useMemo(() => (tab === "preview" ? renderMarkdown(form.body) : ""), [tab, form.body]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === "title" && !slugTouched) next.slug = blogSlugify(value as string);
      return next;
    });

  const save = useMutation({
    mutationFn: async (nextStatus: BlogPost["status"]) => {
      const title = form.title.trim();
      const slug = blogSlugify(form.slug || form.title);
      if (!title) throw new Error("Give the post a title.");
      if (!slug) throw new Error("Give the post a URL slug.");
      if (nextStatus === "published" && !form.body.trim()) throw new Error("Write something before publishing.");
      const row = {
        title,
        slug,
        excerpt: form.excerpt.trim(),
        body: form.body,
        cover_url: form.cover_url.trim() || null,
        status: nextStatus,
      };
      if (post) {
        const { data, error } = await supabase.from("blog_posts" as any).update(row).eq("id", post.id).select("*").single();
        if (error) throw error;
        return data as unknown as BlogPost;
      }
      const { data: sess } = await supabase.auth.getSession();
      const { data, error } = await supabase
        .from("blog_posts" as any)
        .insert({ ...row, author_id: sess.session?.user.id })
        .select("*")
        .single();
      if (error) throw error;
      return data as unknown as BlogPost;
    },
    onSuccess: (row, nextStatus) => {
      const f: Form = { title: row.title, slug: row.slug, excerpt: row.excerpt, body: row.body, cover_url: row.cover_url ?? "" };
      setSaved(f);
      setForm(f);
      setStatus(row.status);
      setSlugTouched(true);
      qc.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      qc.setQueryData(["admin-blog-post", row.id], row);
      toast.success(
        nextStatus === "published" ? (status === "published" ? "Post updated" : "Post published")
          : status === "published" ? "Post unpublished" : "Draft saved",
      );
      if (!post) navigate({ to: "/dashboard/blog/$id", params: { id: row.id }, replace: true });
    },
    onError: (e: Error & { code?: string }) =>
      toast.error(e.code === "23505" ? "Another post already uses that URL slug." : e.message),
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (!post) return;
      const { error } = await supabase.from("blog_posts" as any).delete().eq("id", post.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Post deleted");
      qc.invalidateQueries({ queryKey: ["admin-blog-posts"] });
      navigate({ to: "/dashboard/blog" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function onCoverFile(file: File | undefined) {
    if (!file) return;
    setUploading("cover");
    try { set("cover_url", await uploadImage(file)); }
    catch (e) { toast.error((e as Error).message); }
    finally { setUploading(null); if (coverInput.current) coverInput.current.value = ""; }
  }

  async function onInlineFile(file: File | undefined) {
    if (!file) return;
    setUploading("inline");
    try {
      const url = await uploadImage(file);
      const el = bodyRef.current;
      const at = el ? el.selectionStart : form.body.length;
      const snippet = `\n![${file.name.replace(/\.[^.]+$/, "")}](${url})\n`;
      set("body", form.body.slice(0, at) + snippet + form.body.slice(at));
      setTab("write");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(null);
      if (inlineInput.current) inlineInput.current.value = "";
    }
  }

  const busy = save.isPending || remove.isPending;
  const isPublished = status === "published";

  return (
    <div className="mx-auto max-w-4xl p-6 md:p-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link to="/dashboard/blog" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> All posts
        </Link>
        <div className="flex items-center gap-2">
          <Badge variant={isPublished ? "default" : "secondary"} className="capitalize">{status}</Badge>
          {dirty && <span className="text-xs text-muted-foreground">Unsaved changes</span>}
          {isPublished && post && (
            <a href={`/blog/${post.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
              View <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      <div className="space-y-5">
        <div>
          <label htmlFor="post-title" className="text-xs font-medium text-muted-foreground">Title</label>
          <Input id="post-title" value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="How to sell a ₦50,000 course with one webinar" className="mt-1.5 h-11 text-lg md:text-lg" />
        </div>

        <div>
          <label htmlFor="post-slug" className="text-xs font-medium text-muted-foreground">URL</label>
          <div className="mt-1.5 flex items-center rounded-md border border-input focus-within:ring-1 focus-within:ring-ring">
            <span className="whitespace-nowrap pl-3 text-sm text-muted-foreground">everconvo.com/blog/</span>
            <input
              id="post-slug"
              value={form.slug}
              onChange={(e) => { setSlugTouched(true); set("slug", e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-")); }}
              onBlur={() => set("slug", blogSlugify(form.slug))}
              className="h-9 min-w-0 flex-1 bg-transparent pr-3 text-sm outline-none"
              placeholder="my-post"
            />
          </div>
          {isPublished && post && form.slug !== post.slug && (
            <p className="mt-1 text-xs text-amber-400">Changing a published post's URL breaks links already shared.</p>
          )}
        </div>

        <div>
          <label htmlFor="post-excerpt" className="text-xs font-medium text-muted-foreground">
            Summary <span className="font-normal">· shown on the blog page and in search and social previews</span>
          </label>
          <Textarea id="post-excerpt" value={form.excerpt} onChange={(e) => set("excerpt", e.target.value)} rows={2} maxLength={300} className="mt-1.5" placeholder="One or two sentences on what readers will learn." />
          <p className={`mt-1 text-right text-xs ${form.excerpt.length > 160 ? "text-amber-400" : "text-muted-foreground"}`}>
            {form.excerpt.length}/160
          </p>
        </div>

        <div>
          <span className="text-xs font-medium text-muted-foreground">Cover image</span>
          <input ref={coverInput} type="file" accept="image/*" className="hidden" onChange={(e) => onCoverFile(e.target.files?.[0])} />
          {form.cover_url ? (
            <div className="relative mt-1.5 overflow-hidden rounded-lg border border-border">
              <img src={form.cover_url} alt="" className="aspect-[16/9] w-full object-cover" />
              <div className="absolute right-2 top-2 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => coverInput.current?.click()} disabled={!!uploading}>Replace</Button>
                <Button size="icon" variant="secondary" aria-label="Remove cover" onClick={() => set("cover_url", "")}><X className="h-4 w-4" /></Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => coverInput.current?.click()}
              disabled={!!uploading}
              className="mt-1.5 flex aspect-[16/5] w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-sm text-muted-foreground hover:border-primary/50 hover:text-foreground"
            >
              <ImagePlus className="h-5 w-5" />
              {uploading === "cover" ? "Uploading…" : "Upload a cover (1200×675 works best)"}
            </button>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="inline-flex rounded-md border border-border p-0.5 text-sm">
              {(["write", "preview"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded px-3 py-1 capitalize ${tab === t ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden text-xs text-muted-foreground sm:inline">{readingMinutes(form.body)} min read</span>
              <input ref={inlineInput} type="file" accept="image/*" className="hidden" onChange={(e) => onInlineFile(e.target.files?.[0])} />
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => inlineInput.current?.click()} disabled={!!uploading}>
                <ImagePlus className="h-4 w-4" /> {uploading === "inline" ? "Uploading…" : "Insert image"}
              </Button>
            </div>
          </div>
          {tab === "write" ? (
            <>
              <Textarea
                ref={bodyRef}
                value={form.body}
                onChange={(e) => set("body", e.target.value)}
                rows={22}
                className="font-mono text-sm leading-relaxed md:text-sm"
                placeholder={"Write in Markdown.\n\n## A section heading\n\nA paragraph with **bold**, *italic* and a [link](https://everconvo.com).\n\n- A bullet\n- Another bullet\n\n> A quote"}
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Markdown: <code>## Heading</code>, <code>**bold**</code>, <code>*italic*</code>, <code>[text](url)</code>, <code>- list</code>, <code>&gt; quote</code>
              </p>
            </>
          ) : (
            <div className="min-h-[24rem] rounded-md border border-border p-5">
              {form.body.trim()
                ? <article className="blog-prose" dangerouslySetInnerHTML={{ __html: previewHtml }} />
                : <p className="text-sm text-muted-foreground">Nothing to preview yet.</p>}
            </div>
          )}
        </div>
      </div>

      <div className="sticky bottom-20 z-10 mt-8 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card/95 p-3 shadow-card backdrop-blur md:bottom-4">
        {isPublished ? (
          <>
            <Button onClick={() => save.mutate("published")} disabled={busy || !dirty}>
              {save.isPending ? "Saving…" : "Update post"}
            </Button>
            <Button variant="outline" onClick={() => save.mutate("draft")} disabled={busy}>Unpublish</Button>
          </>
        ) : (
          <>
            <Button onClick={() => save.mutate("published")} disabled={busy}>
              {save.isPending ? "Saving…" : "Publish"}
            </Button>
            <Button variant="outline" onClick={() => save.mutate("draft")} disabled={busy || (!!post && !dirty)}>Save draft</Button>
          </>
        )}
        {post && (
          <Button
            variant="ghost"
            className="ml-auto gap-1.5 text-destructive hover:text-destructive"
            disabled={busy}
            onClick={() => { if (confirm(`Delete "${post.title}"? This can't be undone.`)) remove.mutate(); }}
          >
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        )}
      </div>
    </div>
  );
}
