import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Copy, Link2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { taggedLink } from "@/lib/traffic-source";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Admin only, on their own webinars: saved tracked links, each with an
// optional email sequence. Someone who registers through a link that has a
// sequence gets that sequence instead of the normal emails (see
// 20261128120000_tracked_link_sequences.sql).

export type LinkPlace = { label: string; source: string; medium: string };
type SavedLink = { id: string; code: string; label: string; source: string; medium: string | null; campaign: string | null; sequence_id: string | null; created_at: string };
type Sequence = { id: string; name: string };

const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
const slugCampaign = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function TrackedLinksAdmin({ webinarId, publicUrl, places, registrations }: {
  webinarId: string;
  publicUrl: string;
  places: LinkPlace[];
  registrations: { tracked_link_id?: string | null }[];
}) {
  const qc = useQueryClient();
  const [place, setPlace] = useState(0);
  const [name, setName] = useState("");
  const [sequenceId, setSequenceId] = useState("");
  const [saving, setSaving] = useState(false);

  const { data: links, error: linksError } = useQuery({
    queryKey: ["tracked-links", webinarId],
    queryFn: async () => {
      const { data, error } = await supabase.from("tracked_links" as any).select("id,code,label,source,medium,campaign,sequence_id,created_at").eq("webinar_id", webinarId).order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as SavedLink[];
    },
    retry: false,
  });
  const { data: sequences } = useQuery({
    queryKey: ["email-sequences"],
    queryFn: async () => {
      const { data, error } = await supabase.from("email_sequences" as any).select("id,name").order("created_at");
      if (error) throw error;
      return data as unknown as Sequence[];
    },
    retry: false,
  });

  const counts = new Map<string, number>();
  for (const r of registrations) if (r.tracked_link_id) counts.set(r.tracked_link_id, (counts.get(r.tracked_link_id) ?? 0) + 1);
  const urlOf = (l: SavedLink) => taggedLink(publicUrl, l.source, l.medium ?? "", l.campaign ?? "", l.code);
  const seqName = (id: string | null) => (id ? sequences?.find((s) => s.id === id)?.name ?? "Deleted sequence" : "Normal emails");

  async function save() {
    const p = places[place];
    const label = name.trim() || p.label;
    setSaving(true);
    try {
      const { error } = await supabase.from("tracked_links" as any).insert({
        webinar_id: webinarId, code: newCode(), label, source: p.source, medium: p.medium,
        campaign: slugCampaign(name) || null, sequence_id: sequenceId || null,
      });
      if (error) throw error;
      setName("");
      toast.success("Link saved. Copy it from the list below.");
      qc.invalidateQueries({ queryKey: ["tracked-links", webinarId] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function changeSequence(l: SavedLink, id: string) {
    const { error } = await supabase.from("tracked_links" as any).update({ sequence_id: id || null }).eq("id", l.id);
    if (error) return toast.error(error.message);
    toast.success(`New registrations from "${l.label}" will get ${id ? `the "${seqName(id)}" sequence` : "the normal emails"}.`);
    qc.invalidateQueries({ queryKey: ["tracked-links", webinarId] });
  }

  async function remove(l: SavedLink) {
    if (!confirm(`Delete the "${l.label}" link? People who already registered through it keep the emails they're on. New visitors using it will get the normal emails.`)) return;
    const { error } = await supabase.from("tracked_links" as any).delete().eq("id", l.id);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["tracked-links", webinarId] });
  }

  return (
    <div className="rounded-2xl border border-primary/30 bg-card/70 p-5 shadow-card">
      <div className="mb-1 flex items-center gap-2">
        <Link2 className="h-4 w-4 text-primary" />
        <h2 className="text-base font-semibold">Saved links with their own emails</h2>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">Admin</span>
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Save a tracked link and pick an email sequence for it. People who register through it get that sequence instead of the normal emails.
        Build sequences on the <Link to="/dashboard/emails" className="underline">Emails page</Link>.
      </p>

      {linksError ? (
        <p className="text-sm text-muted-foreground">Saved links need a database update that hasn't been run yet.</p>
      ) : (
        <>
          <div className="rounded-lg border border-border bg-muted/30 p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <Label htmlFor="tl-place" className="text-xs">Where will you share it?</Label>
                <select id="tl-place" value={place} onChange={(e) => setPlace(Number(e.target.value))} className="mt-1.5 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                  {places.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
                </select>
              </div>
              <div>
                <Label htmlFor="tl-name" className="text-xs">Name (optional)</Label>
                <Input id="tl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. october video ad" maxLength={60} className="mt-1.5" />
              </div>
              <div>
                <Label htmlFor="tl-seq" className="text-xs">Emails for people from this link</Label>
                <select id="tl-seq" value={sequenceId} onChange={(e) => setSequenceId(e.target.value)} className="mt-1.5 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                  <option value="">Normal emails</option>
                  {sequences?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            </div>
            <Button size="sm" className="mt-3" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save link"}</Button>
          </div>

          {links && links.length > 0 && (
            <div className="mt-4 divide-y divide-border">
              {links.map((l) => (
                <div key={l.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{l.label}</div>
                      <div className="text-xs text-muted-foreground">{counts.get(l.id) ?? 0} registered through it</div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <select aria-label={`Emails for ${l.label}`} value={l.sequence_id ?? ""} onChange={(e) => changeSequence(l, e.target.value)} className="rounded-md border border-input bg-background px-2 py-1.5 text-xs">
                        <option value="">Normal emails</option>
                        {sequences?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      <Button size="sm" variant="ghost" aria-label={`Delete ${l.label}`} onClick={() => remove(l)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                    </div>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded-md bg-background px-3 py-2 text-xs">{urlOf(l)}</code>
                    <Button size="sm" variant="outline" onClick={async () => { await navigator.clipboard.writeText(urlOf(l)); toast.success("Link copied"); }}>
                      <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
