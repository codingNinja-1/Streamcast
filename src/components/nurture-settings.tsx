import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { MailCheck, Pencil, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAppConfig } from "@/hooks/use-app-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { sendNurtureTestEmails } from "@/lib/nurture.functions";
import { CTA_TARGETS, PLACEHOLDERS, nurtureVars, renderNurtureEmail, type CtaTarget, type NurtureTemplate } from "@/lib/nurture-emails";
import { toast } from "sonner";

// Admin card for the follow-up emails sent to hosts who signed up but aren't
// on Pro: on/off switch, per-email stats, an editor with live preview, and
// test sends. The tick job does the sending (src/lib/nurture.server.ts).
export function NurtureSettings() {
  const qc = useQueryClient();
  const cfg = useAppConfig();
  const sendTests = useServerFn(sendNurtureTestEmails);
  const [editing, setEditing] = useState<number | null>(null);

  const { data: templates } = useQuery({
    queryKey: ["nurture-templates"],
    queryFn: async () => {
      const { data, error } = await supabase.from("nurture_templates" as any).select("*").order("day").order("step");
      if (error) throw error;
      return (data ?? []) as unknown as NurtureTemplate[];
    },
  });

  const { data: stats } = useQuery({
    queryKey: ["nurture-stats"],
    queryFn: async () => {
      const [{ data: sends }, { count: optOuts }] = await Promise.all([
        supabase.from("nurture_sends" as any).select("step"),
        supabase.from("email_opt_outs" as any).select("user_id", { count: "exact", head: true }),
      ]);
      const perStep = new Map<number, number>();
      for (const r of (sends ?? []) as unknown as { step: number }[]) perStep.set(r.step, (perStep.get(r.step) ?? 0) + 1);
      return { perStep, optOuts: optOuts ?? 0 };
    },
    refetchInterval: 60_000,
  });

  const toggle = useMutation({
    mutationFn: async (enabled: boolean) => {
      const { error } = await supabase.rpc("update_nurture_enabled" as any, { _enabled: enabled });
      if (error) throw error;
    },
    onSuccess: (_, enabled) => {
      toast.success(enabled ? "Follow-up emails are on" : "Follow-up emails are off");
      qc.invalidateQueries({ queryKey: ["app-config"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const test = useMutation({
    mutationFn: async (step?: number) => {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Sign in again to send a test.");
      return sendTests({ data: { accessToken, step } });
    },
    onSuccess: (r) => toast.success(r.sent === 1 ? `Test sent to ${r.to}` : `Sent ${r.sent} test emails to ${r.to}`),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-card md:col-span-2">
      <div className="mb-1 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><MailCheck className="h-4 w-4" /> Follow-up emails</h2>
        <Switch
          checked={cfg.nurture_enabled}
          disabled={toggle.isPending}
          onCheckedChange={(v) => {
            if (v && !confirm("Start emailing everyone on the Free plan? Existing free users get the first email within the next few hours.")) return;
            toggle.mutate(v);
          }}
        />
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Emails to hosts who signed up but aren't on Pro. They stop when someone upgrades or unsubscribes, and go out between 9am and 8pm Lagos time,
        at least two days apart. People who signed up before this was switched on start from the first email. Edits apply to the next emails sent.
      </p>

      <ol className="divide-y divide-border rounded-lg border border-border">
        {(templates ?? []).map((t) => (
          <li key={t.step}>
            <div className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="w-14 shrink-0 text-xs text-muted-foreground">Day {t.day}</span>
              <span className="min-w-0 flex-1 truncate">{t.subject}</span>
              <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{stats?.perStep.get(t.step) ?? 0} sent</span>
              <Button size="sm" variant="ghost" className="h-8 gap-1.5 px-2" onClick={() => setEditing(editing === t.step ? null : t.step)}>
                <Pencil className="h-3.5 w-3.5" /> {editing === t.step ? "Close" : "Edit"}
              </Button>
            </div>
            {editing === t.step && (
              <TemplateEditor
                template={t}
                priceNaira={cfg.pro_price_naira}
                onSaved={() => qc.invalidateQueries({ queryKey: ["nurture-templates"] })}
                onTest={() => test.mutate(t.step)}
                testing={test.isPending}
              />
            )}
          </li>
        ))}
      </ol>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => test.mutate(undefined)} disabled={test.isPending || !templates?.length}>
          <Send className="h-3.5 w-3.5" /> {test.isPending ? "Sending…" : `Send me all ${templates?.length ?? ""} as a test`}
        </Button>
        <span className="text-xs text-muted-foreground">{stats?.optOuts ?? 0} unsubscribed</span>
      </div>
    </div>
  );
}

function TemplateEditor({ template, priceNaira, onSaved, onTest, testing }: {
  template: NurtureTemplate;
  priceNaira: number;
  onSaved: () => void;
  onTest: () => void;
  testing: boolean;
}) {
  const [form, setForm] = useState<NurtureTemplate>(template);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const dirty = (Object.keys(form) as (keyof NurtureTemplate)[]).some((k) => form[k] !== template[k]);
  const set = <K extends keyof NurtureTemplate>(k: K, v: NurtureTemplate[K]) => setForm((f) => ({ ...f, [k]: v }));

  const preview = useMemo(() => {
    const origin = typeof window === "undefined" ? "https://everconvo.com" : window.location.origin;
    return renderNurtureEmail(form, { vars: nurtureVars({ origin, priceNaira, firstName: "Ada" }), origin, unsubscribeUrl: "#" });
  }, [form, priceNaira]);

  const save = useMutation({
    mutationFn: async () => {
      if (!form.subject.trim() || !form.body.trim() || !form.cta_label.trim()) throw new Error("Subject, body and button text can't be empty.");
      const { error } = await supabase
        .from("nurture_templates" as any)
        .update({
          day: Math.max(0, Math.min(90, Math.round(form.day))),
          subject: form.subject.trim(),
          preheader: form.preheader.trim(),
          body: form.body,
          cta_label: form.cta_label.trim(),
          cta_target: form.cta_target,
          whatsapp_template_id: form.whatsapp_template_id?.trim() || null,
          whatsapp_vars: form.whatsapp_vars.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq("step", template.step);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Email saved"); onSaved(); },
    onError: (e: Error) => toast.error(e.message),
  });

  function insertPlaceholder(key: string) {
    const token = `{{${key}}}`;
    const el = bodyRef.current;
    const at = el ? el.selectionStart : form.body.length;
    set("body", form.body.slice(0, at) + token + form.body.slice(el ? el.selectionEnd : at));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length); });
  }

  const subjectLen = form.subject.length;

  return (
    <div className="grid gap-5 border-t border-border bg-muted/20 p-4 lg:grid-cols-2">
      <div className="space-y-3">
        <div className="grid grid-cols-[5rem_1fr] gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor={`n-day-${template.step}`}>Send on day</label>
            <Input id={`n-day-${template.step}`} type="number" min={0} max={90} value={form.day} onChange={(e) => set("day", Number(e.target.value))} className="mt-1.5" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor={`n-subj-${template.step}`}>Subject line</label>
            <Input id={`n-subj-${template.step}`} value={form.subject} onChange={(e) => set("subject", e.target.value)} maxLength={150} className="mt-1.5" />
            <p className={`mt-1 text-right text-[11px] ${subjectLen > 60 ? "text-amber-400" : "text-muted-foreground"}`}>
              {subjectLen} characters{subjectLen > 60 ? " · may be cut off on phones" : ""}
            </p>
          </div>
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground" htmlFor={`n-pre-${template.step}`}>Preview text <span className="font-normal">· the grey line shown after the subject in the inbox</span></label>
          <Input id={`n-pre-${template.step}`} value={form.preheader} onChange={(e) => set("preheader", e.target.value)} maxLength={200} className="mt-1.5" />
        </div>
        <div>
          <label className="text-xs font-medium text-muted-foreground" htmlFor={`n-body-${template.step}`}>Email body <span className="font-normal">· a greeting with their first name is added at the top</span></label>
          <Textarea id={`n-body-${template.step}`} ref={bodyRef} value={form.body} onChange={(e) => set("body", e.target.value)} rows={16} className="mt-1.5 font-mono text-sm leading-relaxed md:text-sm" />
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            Blank line = new paragraph · <code>- </code> at the start of a line = bullet · <code>**bold**</code> · <code>[link text](https://…)</code> · a paragraph starting <code>P.S.</code> goes after the sign-off
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PLACEHOLDERS.map((p) => (
              <button key={p.key} type="button" title={p.help} onClick={() => insertPlaceholder(p.key)}
                className="rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground">
                {`{{${p.key}}}`}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor={`n-cta-${template.step}`}>Button text</label>
            <Input id={`n-cta-${template.step}`} value={form.cta_label} onChange={(e) => set("cta_label", e.target.value)} maxLength={60} className="mt-1.5" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor={`n-tgt-${template.step}`}>Button goes to</label>
            <select id={`n-tgt-${template.step}`} value={form.cta_target} onChange={(e) => set("cta_target", e.target.value as CtaTarget)}
              className="mt-1.5 h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              {(Object.keys(CTA_TARGETS) as CtaTarget[]).map((k) => <option key={k} value={k}>{CTA_TARGETS[k].label}</option>)}
            </select>
          </div>
        </div>
        <div className="rounded-lg border border-border p-3">
          <div className="text-xs font-medium">Also send on WhatsApp <span className="font-normal text-muted-foreground">· optional, needs Termii set up (Admin → WhatsApp)</span></div>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="text-[11px] text-muted-foreground" htmlFor={`n-wa-${template.step}`}>Approved Termii template ID</label>
              <Input id={`n-wa-${template.step}`} value={form.whatsapp_template_id ?? ""} onChange={(e) => set("whatsapp_template_id", e.target.value)} placeholder="Leave empty for email only" className="mt-1" />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground" htmlFor={`n-wav-${template.step}`}>{"Fills {{1}}, {{2}}, … in order"}</label>
              <Input id={`n-wav-${template.step}`} value={form.whatsapp_vars} onChange={(e) => set("whatsapp_vars", e.target.value)} placeholder="first_name, price" className="mt-1" />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending || !dirty}>{save.isPending ? "Saving…" : "Save email"}</Button>
          <Button size="sm" variant="ghost" onClick={() => setForm(template)} disabled={!dirty}>Discard changes</Button>
          <Button size="sm" variant="outline" className="ml-auto gap-1.5" onClick={onTest} disabled={testing || dirty} title={dirty ? "Save first to test your changes" : undefined}>
            <Send className="h-3.5 w-3.5" /> {dirty ? "Save to send a test" : "Send me a test"}
          </Button>
        </div>
      </div>

      <div className="min-w-0">
        <div className="mb-1.5 rounded-t-lg border border-b-0 border-border bg-background px-3 py-2">
          <div className="truncate text-sm font-semibold">{preview.subject}</div>
          <div className="truncate text-xs text-muted-foreground">{form.preheader}</div>
        </div>
        <iframe title="Email preview" srcDoc={preview.html} sandbox="" className="h-[560px] w-full rounded-b-lg border border-border bg-white" />
        <p className="mt-1 text-[11px] text-muted-foreground">Preview uses the name "Ada" and your current Pro price.</p>
      </div>
    </div>
  );
}
