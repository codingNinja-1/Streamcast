import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { sendCustomEmail } from "@/lib/custom-email.functions";
import { sendDueEmailsNow } from "@/lib/email-retry.functions";
import { emailGaveUp, emailRetrying } from "@/lib/email-status";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Mail, FileText, Plus, Trash2 } from "lucide-react";
import { TEMPLATE_PLACEHOLDERS } from "@/lib/email-template";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { PageHeader, StatTile } from "@/components/page-header";

export const Route = createFileRoute("/_app/dashboard/emails")({
  component: EmailLog,
});

function ComposeSection() {
  const sendEmail = useServerFn(sendCustomEmail);
  const [webinarId, setWebinarId] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const { data: webinars } = useQuery({
    queryKey: ["my-webinars-for-compose"],
    queryFn: async () => {
      const { data: { user } } = await supabase.auth.getUser();
      const { data, error } = await supabase
        .from("webinars")
        .select("id,title")
        .eq("host_id", user!.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
  });

  const { data: registrantCount } = useQuery({
    queryKey: ["registrant-count", webinarId],
    enabled: !!webinarId,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("registrations")
        .select("id", { count: "exact", head: true })
        .eq("webinar_id", webinarId);
      if (error) throw error;
      return count ?? 0;
    },
  });

  async function handleSend() {
    if (!webinarId) return toast.error("Pick a webinar first.");
    if (!subject.trim() || !message.trim()) return toast.error("Add a subject and a message first.");
    const count = registrantCount ?? 0;
    if (!confirm(`Send this email to all ${count} registrant${count === 1 ? "" : "s"}?`)) return;
    setSending(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Not signed in");
      const result = await sendEmail({
        data: {
          webinarId,
          accessToken: session.access_token,
          subject: subject.trim(),
          message: message.trim(),
        },
      });
      if (result.failed > 0) {
        toast.warning(`Sent to ${result.sent}, failed for ${result.failed}. See the table below for details.`);
      } else {
        toast.success(`Sent to ${result.sent} registrant${result.sent === 1 ? "" : "s"}.`);
      }
      setSubject("");
      setMessage("");
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="mb-8 rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <div className="mb-3 flex items-center gap-2">
        <Mail className="h-4 w-4 text-primary" />
        <h2 className="text-base font-semibold">Compose email</h2>
      </div>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="compose-webinar">Webinar</Label>
          <Select value={webinarId} onValueChange={setWebinarId} disabled={sending}>
            <SelectTrigger id="compose-webinar">
              <SelectValue placeholder="Select a webinar…" />
            </SelectTrigger>
            <SelectContent>
              {webinars?.map((w) => (
                <SelectItem key={w.id} value={w.id}>{w.title}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {webinarId && (
            <p className="text-xs text-muted-foreground">
              {registrantCount ?? "…"} registrant{registrantCount === 1 ? "" : "s"} will receive this.
            </p>
          )}
        </div>
        <Input
          placeholder="Subject"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          disabled={sending}
        />
        <Textarea
          placeholder="Write your message…"
          rows={5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          disabled={sending}
        />
        <Button onClick={handleSend} disabled={sending || !webinarId} className="w-full sm:w-auto">
          {sending ? "Sending…" : "Send to all registrants"}
        </Button>
      </div>
    </div>
  );
}

type Template = {
  kind: string;
  label: string | null;
  subject: string;
  body: string;
  trigger: "on_register" | "before_start" | "after_start" | "after_end";
  offset_seconds: number;
  enabled: boolean;
  sort_order: number;
  auto_enqueue: boolean;
  is_locked: boolean;
  updated_at: string;
};

const TRIGGER_LABELS: Record<Template["trigger"], string> = {
  on_register: "Immediately on registration",
  before_start: "before the webinar starts",
  after_start: "after the webinar starts",
  after_end: "after the webinar ends",
};

function describeStep(t: Template): string {
  if (t.trigger === "on_register") return TRIGGER_LABELS.on_register;
  if (t.trigger === "after_end") return `Sent ${TRIGGER_LABELS.after_end}`;
  const { value, unit } = secondsToValueUnit(t.offset_seconds);
  return `Sent ${value} ${unit}${value === 1 ? "" : "s"} ${TRIGGER_LABELS[t.trigger]}`;
}

function secondsToValueUnit(seconds: number): { value: number; unit: "minute" | "hour" | "day" } {
  if (seconds % 86400 === 0 && seconds !== 0) return { value: seconds / 86400, unit: "day" };
  if (seconds % 3600 === 0) return { value: seconds / 3600, unit: "hour" };
  return { value: Math.round(seconds / 60), unit: "minute" };
}

function valueUnitToSeconds(value: number, unit: "minute" | "hour" | "day"): number {
  const mult = unit === "day" ? 86400 : unit === "hour" ? 3600 : 60;
  return Math.max(0, Math.round(value)) * mult;
}

type Draft = {
  label: string;
  subject: string;
  body: string;
  trigger: Template["trigger"];
  offsetValue: number;
  offsetUnit: "minute" | "hour" | "day";
  enabled: boolean;
};

function emptyDraft(): Draft {
  return { label: "", subject: "", body: "", trigger: "before_start", offsetValue: 1, offsetUnit: "day", enabled: true };
}

function draftFromTemplate(t: Template): Draft {
  const { value, unit } = secondsToValueUnit(t.offset_seconds);
  return {
    label: t.label ?? "",
    subject: t.subject,
    body: t.body,
    trigger: t.trigger,
    offsetValue: value,
    offsetUnit: unit,
    enabled: t.enabled,
  };
}

function SequenceSection() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const cols = "kind,label,subject,body,trigger,offset_seconds,enabled,sort_order,auto_enqueue,is_locked,updated_at";
  const { data: templates, isLoading } = useQuery({
    queryKey: ["email-templates", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const load = () => supabase.from("email_templates" as any).select(cols).eq("host_id", user!.id).order("sort_order");
      let { data, error } = await load();
      if (error) throw error;
      // First visit: copy the shared defaults into this host's own editable set.
      if (!data || data.length === 0) {
        await supabase.rpc("seed_email_templates_for_host" as any, { _host: user!.id });
        ({ data, error } = await load());
        if (error) throw error;
      }
      return data as unknown as Template[];
    },
  });
  const [editingKind, setEditingKind] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [activeField, setActiveField] = useState<"subject" | "body">("body");

  function insertPlaceholder(name: string) {
    const placeholder = `{{${name}}}`;
    const el = activeField === "subject" ? subjectRef.current : bodyRef.current;
    const current = activeField === "subject" ? draft.subject : draft.body;
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    const next = current.slice(0, start) + placeholder + current.slice(end);
    setDraft((d) => (activeField === "subject" ? { ...d, subject: next } : { ...d, body: next }));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + placeholder.length, start + placeholder.length);
    });
  }

  function startEdit(t: Template) {
    setEditingKind(t.kind);
    setDraft(draftFromTemplate(t));
    setAdding(false);
  }

  function startAdd() {
    setAdding(true);
    setEditingKind(null);
    setDraft(emptyDraft());
  }

  async function saveExisting(t: Template) {
    if (!draft.subject.trim() || !draft.body.trim()) return toast.error("Subject and body can't be empty.");
    setSaving(true);
    try {
      const update = {
        subject: draft.subject.trim(),
        body: draft.body.trim(),
        enabled: draft.enabled,
        updated_at: new Date().toISOString(),
        ...(t.is_locked
          ? {}
          : {
              label: draft.label.trim() || null,
              trigger: draft.trigger,
              offset_seconds: draft.trigger === "on_register" || draft.trigger === "after_end"
                ? 0
                : valueUnitToSeconds(draft.offsetValue, draft.offsetUnit),
            }),
      };
      const { error } = await supabase.from("email_templates" as any).update(update).eq("host_id", user!.id).eq("kind", t.kind);
      if (error) throw error;
      toast.success("Step saved.");
      setEditingKind(null);
      qc.invalidateQueries({ queryKey: ["email-templates"] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function saveNew() {
    if (!draft.label.trim()) return toast.error("Give this step a name.");
    if (!draft.subject.trim() || !draft.body.trim()) return toast.error("Subject and body can't be empty.");
    setSaving(true);
    try {
      const kind = `custom_${draft.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40)}_${Date.now().toString(36)}`;
      const maxSort = templates?.reduce((m, t) => Math.max(m, t.sort_order), 0) ?? 0;
      const { error } = await supabase.from("email_templates" as any).insert({
        host_id: user!.id,
        kind,
        label: draft.label.trim(),
        subject: draft.subject.trim(),
        body: draft.body.trim(),
        trigger: draft.trigger,
        offset_seconds: draft.trigger === "on_register" ? 0 : valueUnitToSeconds(draft.offsetValue, draft.offsetUnit),
        enabled: draft.enabled,
        sort_order: maxSort + 5,
        auto_enqueue: true,
        is_locked: false,
      });
      if (error) throw error;
      toast.success("Step added to the sequence.");
      setAdding(false);
      qc.invalidateQueries({ queryKey: ["email-templates"] });
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(t: Template) {
    if (!confirm(`Remove the "${t.label ?? t.kind}" step from the sequence?`)) return;
    const { error } = await supabase.from("email_templates" as any).delete().eq("host_id", user!.id).eq("kind", t.kind);
    if (error) return toast.error(error.message);
    toast.success("Step removed.");
    qc.invalidateQueries({ queryKey: ["email-templates"] });
  }

  async function toggleEnabled(t: Template) {
    const { error } = await supabase.from("email_templates" as any).update({ enabled: !t.enabled }).eq("host_id", user!.id).eq("kind", t.kind);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["email-templates"] });
  }

  function renderEditForm(t: Template | null) {
    return (
      <div className="space-y-2">
        {!t && (
          <Input placeholder="Step name (e.g. 3-day reminder)" value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} disabled={saving} />
        )}
        {(!t || !t.is_locked) && (
          <div className="flex flex-wrap items-center gap-2">
            <Select value={draft.trigger} onValueChange={(v) => setDraft({ ...draft, trigger: v as Template["trigger"] })} disabled={saving}>
              <SelectTrigger className="w-auto min-w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="on_register">Immediately on registration</SelectItem>
                <SelectItem value="before_start">Before webinar starts</SelectItem>
                <SelectItem value="after_start">After webinar starts</SelectItem>
              </SelectContent>
            </Select>
            {draft.trigger !== "on_register" && (
              <>
                <Input
                  type="number"
                  min={1}
                  className="w-20"
                  value={draft.offsetValue}
                  onChange={(e) => setDraft({ ...draft, offsetValue: Number(e.target.value) })}
                  disabled={saving}
                />
                <Select value={draft.offsetUnit} onValueChange={(v) => setDraft({ ...draft, offsetUnit: v as Draft["offsetUnit"] })} disabled={saving}>
                  <SelectTrigger className="w-auto min-w-[110px]"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="minute">minutes</SelectItem>
                    <SelectItem value="hour">hours</SelectItem>
                    <SelectItem value="day">days</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}
          </div>
        )}
        <Input
          ref={subjectRef}
          placeholder="Subject"
          value={draft.subject}
          onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
          onFocus={() => setActiveField("subject")}
          disabled={saving}
        />
        <Textarea
          ref={bodyRef}
          placeholder="Message body"
          rows={5}
          value={draft.body}
          onChange={(e) => setDraft({ ...draft, body: e.target.value })}
          onFocus={() => setActiveField("body")}
          disabled={saving}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Insert:</span>
          {TEMPLATE_PLACEHOLDERS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => insertPlaceholder(p)}
              disabled={saving}
              className="rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground hover:bg-accent disabled:opacity-50"
            >
              {`{{${p}}}`}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => (t ? saveExisting(t) : saveNew())} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
          <Button size="sm" variant="outline" onClick={() => { setEditingKind(null); setAdding(false); }} disabled={saving}>Cancel</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mb-8 rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-primary" />
          <h2 className="text-base font-semibold">Email sequence</h2>
        </div>
        <Button size="sm" variant="outline" onClick={startAdd} disabled={adding}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add step
        </Button>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        Every registrant goes through this sequence automatically. Available placeholders:{" "}
        {TEMPLATE_PLACEHOLDERS.map((p) => `{{${p}}}`).join(", ")}.
      </p>

      {adding && (
        <div className="mb-3 rounded-lg border border-dashed border-border p-3">
          {renderEditForm(null)}
        </div>
      )}

      {isLoading ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : (
        <div className="divide-y divide-border">
          {templates?.map((t) => (
            <div key={t.kind} className="py-3">
              {editingKind === t.kind ? (
                renderEditForm(t)
              ) : (
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{t.label ?? t.kind}</Badge>
                      {t.is_locked && <span className="text-[10px] uppercase text-muted-foreground">built-in</span>}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">{describeStep(t)}</div>
                    <div className="mt-1 truncate text-sm font-medium">{t.subject}</div>
                    <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground whitespace-pre-line">{t.body}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Switch checked={t.enabled} onCheckedChange={() => toggleEnabled(t)} />
                    <Button size="sm" variant="ghost" onClick={() => startEdit(t)}>Edit</Button>
                    {!t.is_locked && (
                      <Button size="sm" variant="ghost" onClick={() => remove(t)}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

type Job = {
  id: string;
  kind: string;
  to_email: string | null;
  to_name: string | null;
  send_at: string;
  sent_at: string | null;
  attempts: number;
  error: string | null;
  preview_html: string | null;
  preview_subject: string | null;
};

function EmailLog() {
  const { data, isLoading, refetch } = useQuery({
    queryKey: ["email-jobs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_jobs")
        .select("id,kind,to_email,to_name,send_at,sent_at,attempts,error,preview_html,preview_subject")
        .order("send_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data as Job[];
    },
    refetchInterval: 10000,
  });
  const [open, setOpen] = useState<Job | null>(null);
  const [sending, setSending] = useState(false);
  const dispatchNow = useServerFn(sendDueEmailsNow);

  async function sendDueNow() {
    setSending(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      const res = await dispatchNow({ data: { accessToken } });
      if (res.busy) toast.info("Emails are already being sent. Check back in a minute.");
      else toast.success(res.processed ? `Sent ${res.processed} due email${res.processed === 1 ? "" : "s"}.` : "No emails are due right now.");
      await refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't send due emails.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="w-full p-6 md:p-8">
      <PageHeader
        eyebrow="EMAILS"
        title="Email log"
        subtitle="Confirmation, reminder and custom emails for your webinars."
        actions={<>
          <Button onClick={sendDueNow} disabled={sending}>{sending ? "Sending…" : "Send due emails now"}</Button>
          <Button variant="outline" onClick={() => refetch()}>Refresh</Button>
        </>}
      />

      {data && data.length > 0 && (
        <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="SENT" value={data.filter((j) => j.sent_at).length} tone="good" hint="Delivered to the mail server" />
          <StatTile label="WAITING" value={data.filter((j) => !j.sent_at && !emailGaveUp(j)).length} hint="Scheduled or retrying" />
          <StatTile label="FAILED" value={data.filter(emailGaveUp).length} tone={data.some(emailGaveUp) ? "live" : "default"} hint="Hover a row to see why" />
          <StatTile label="IN THIS LOG" value={data.length} hint="Most recent emails" />
        </div>
      )}

      <ComposeSection />
      <SequenceSection />

      {isLoading ? (
        <div className="text-muted-foreground">Loading…</div>
      ) : !data || data.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card/70 p-10 text-center text-muted-foreground">
          No emails yet. Register for a webinar to generate one.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card/70">
          <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-3">Kind</th>
                <th className="p-3">To</th>
                <th className="p-3">Subject</th>
                <th className="p-3">Send at</th>
                <th className="p-3">Status</th>
                <th className="p-3"></th>
              </tr>
            </thead>
            <tbody>
              {data.map((j) => (
                <tr key={j.id} className="border-b border-border/60 last:border-0">
                  <td className="p-3"><Badge variant="secondary">{j.kind}</Badge></td>
                  <td className="p-3">{j.to_name ? `${j.to_name} <${j.to_email}>` : j.to_email}</td>
                  <td className="p-3 max-w-[280px] truncate">{j.preview_subject ?? <span className="text-muted-foreground">—</span>}</td>
                  <td className="p-3 text-muted-foreground">{new Date(j.send_at).toLocaleString()}</td>
                  <td className="p-3">
                    {j.sent_at ? (
                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-semibold text-emerald-500">Sent</span>
                    ) : emailRetrying(j) ? (
                      <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-500" title={j.error ?? undefined}>Retrying</span>
                    ) : j.error ? (
                      <span className="rounded-full bg-destructive/15 px-2.5 py-0.5 text-xs font-semibold text-destructive" title={j.error}>Failed</span>
                    ) : (
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">Waiting</span>
                    )}
                  </td>
                  <td className="p-3 text-right">
                    {j.preview_html && (
                      <Button size="sm" variant="ghost" onClick={() => setOpen(j)}>Preview</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onClick={() => setOpen(null)}
        >
          <div
            className="flex h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border p-3">
              <div className="text-sm font-medium truncate">{open.preview_subject}</div>
              <Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Close</Button>
            </div>
            <iframe title="email preview" sandbox="allow-same-origin" className="flex-1 bg-white" srcDoc={open.preview_html ?? ""} />
          </div>
        </div>
      )}
    </div>
  );
}
