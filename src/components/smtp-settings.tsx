import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Eye, EyeOff, KeyRound, Pencil, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSmtpSettings, resetSmtpSettings, revealSmtpPassword, saveSmtpSettings, sendSmtpTestEmail } from "@/lib/smtp-admin.functions";
import { toast } from "sonner";

async function accessToken() {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Not signed in");
  return token;
}

function copy(value: string, label: string) {
  navigator.clipboard.writeText(value).then(
    () => toast.success(`${label} copied`),
    () => toast.error("Couldn't copy"),
  );
}

type Draft = { host: string; port: string; user: string; password: string; from: string };

// Admin card for the SMTP login the server sends with. Passwords stay masked
// until an admin clicks Show, which fetches them on demand. Edits are saved in
// the database and take over from the SMTP_* variables in Vercel.
export function SmtpSettings() {
  const qc = useQueryClient();
  const fetchSettings = useServerFn(getSmtpSettings);
  const save = useServerFn(saveSmtpSettings);
  const reset = useServerFn(resetSmtpSettings);
  const reveal = useServerFn(revealSmtpPassword);
  const sendTest = useServerFn(sendSmtpTestEmail);
  const [shown, setShown] = useState<Partial<Record<"main" | "nurture", string>>>({});
  const [draft, setDraft] = useState<Draft | null>(null);

  const { data: s, isLoading, error } = useQuery({
    queryKey: ["admin-smtp-settings"],
    queryFn: async () => fetchSettings({ data: { accessToken: await accessToken() } }),
  });
  const refresh = () => {
    setShown({});
    return qc.invalidateQueries({ queryKey: ["admin-smtp-settings"] });
  };

  const toggleReveal = useMutation({
    mutationFn: async (account: "main" | "nurture") => {
      if (shown[account]) return { account, password: undefined };
      const { password } = await reveal({ data: { accessToken: await accessToken(), account } });
      return { account, password };
    },
    onSuccess: ({ account, password }) => setShown((prev) => ({ ...prev, [account]: password })),
    onError: (e: Error) => toast.error(e.message),
  });

  const test = useMutation({
    mutationFn: async () => sendTest({ data: { accessToken: await accessToken() } }),
    onSuccess: (r) => (r.ok ? toast.success(`Test email sent to ${r.to}`) : toast.error(`Test failed: ${r.error}`, { duration: 15_000 })),
    onError: (e: Error) => toast.error(e.message),
  });

  const saveDraft = useMutation({
    mutationFn: async (d: Draft) => save({ data: { accessToken: await accessToken(), ...d, port: Number(d.port), password: d.password || undefined } }),
    onSuccess: async () => {
      toast.success("SMTP settings saved. Send a test email to check them.");
      setDraft(null);
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10_000 }),
  });

  const resetToVercel = useMutation({
    mutationFn: async () => reset({ data: { accessToken: await accessToken() } }),
    onSuccess: async () => {
      toast.success("Using the SMTP settings from Vercel again.");
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const startEditing = () =>
    setDraft({ host: s?.host ?? "", port: s?.port ?? "587", user: s?.user ?? "", password: "", from: s?.from ?? "" });

  const row = (label: string, value: string | null, copyable = false) => (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-2">
        <code className="truncate text-sm">{value ?? <span className="text-destructive">Not set</span>}</code>
        {copyable && value && (
          <button type="button" aria-label={`Copy ${label}`} onClick={() => copy(value, label)} className="text-muted-foreground hover:text-foreground">
            <Copy className="h-3.5 w-3.5" />
          </button>
        )}
      </span>
    </div>
  );

  const passwordRow = (label: string, account: "main" | "nurture", hint: string | null) => (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="shrink-0 text-xs font-medium text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-2">
        <code className="truncate text-sm">{shown[account] ?? hint ?? <span className="text-destructive">Not set</span>}</code>
        {hint && (
          <>
            <button type="button" aria-label={shown[account] ? `Hide ${label}` : `Show ${label}`} onClick={() => toggleReveal.mutate(account)} disabled={toggleReveal.isPending} className="text-muted-foreground hover:text-foreground">
              {shown[account] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
            {shown[account] && (
              <button type="button" aria-label={`Copy ${label}`} onClick={() => copy(shown[account]!, label)} className="text-muted-foreground hover:text-foreground">
                <Copy className="h-3.5 w-3.5" />
              </button>
            )}
          </>
        )}
      </span>
    </div>
  );

  const field = (key: keyof Draft, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div>
      <label htmlFor={`smtp-${key}`} className="text-xs font-medium text-muted-foreground">{label}</label>
      <Input id={`smtp-${key}`} value={draft![key]} onChange={(e) => setDraft({ ...draft!, [key]: e.target.value })} className="mt-1.5" autoComplete="off" spellCheck={false} {...props} />
    </div>
  );

  return (
    <div className="mb-6 rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="h-4 w-4" /> SMTP settings</h2>
        {!draft && s && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={startEditing}><Pencil className="mr-1 h-3.5 w-3.5" /> Edit</Button>
            <Button variant="outline" size="sm" onClick={() => test.mutate()} disabled={test.isPending || !s.configured}>
              <Send className="mr-1 h-3.5 w-3.5" /> {test.isPending ? "Sending…" : "Send test email"}
            </Button>
          </div>
        )}
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        The login Convo sends email with.{" "}
        {s?.source === "dashboard"
          ? "These were saved here and take over from the SMTP_ variables in Vercel."
          : "These come from the SMTP_ variables in Vercel. Saving here takes over from them, with no redeploy needed."}
      </p>

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">{(error as Error).message}</p>
      ) : draft ? (
        <form
          onSubmit={(e) => { e.preventDefault(); saveDraft.mutate(draft); }}
          className="space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
            {field("host", "Server", { placeholder: "email-smtp.eu-north-1.amazonaws.com", required: true })}
            {field("port", "Port", { inputMode: "numeric", placeholder: "587", required: true })}
          </div>
          {field("user", "Username", { placeholder: "AKIA… or hello@everconvo.com", required: true })}
          {field("password", "Password", { type: "password", placeholder: s?.passwordHint ? "Leave blank to keep the current password" : "SMTP password", autoComplete: "new-password" })}
          {field("from", "Sends as", { placeholder: "Convo <hello@everconvo.com>", required: true })}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" size="sm" disabled={saveDraft.isPending}>{saveDraft.isPending ? "Saving…" : "Save settings"}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={saveDraft.isPending}>Cancel</Button>
          </div>
        </form>
      ) : s && (
        <>
          <div className="divide-y divide-border">
            {row("Server", s.host, true)}
            {row("Port", s.port)}
            {row("Username", s.user, true)}
            {passwordRow("Password", "main", s.passwordHint)}
            {row("Sends as", s.from)}
          </div>
          {s.source === "dashboard" && (
            <button
              type="button"
              onClick={() => { if (confirm(s.vercelConfigured ? "Stop using these settings and go back to the ones in Vercel?" : "Vercel has no complete SMTP settings, so email will stop sending. Remove these settings anyway?")) resetToVercel.mutate(); }}
              disabled={resetToVercel.isPending}
              className="mt-3 text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Use Vercel's settings instead
            </button>
          )}
          {(s.nurtureUser || s.nurturePasswordHint) && (
            <>
              <h3 className="mt-4 text-sm font-semibold">Follow-up mailbox</h3>
              <p className="text-xs text-muted-foreground">Set in Vercel (SMTP_NURTURE_ variables).</p>
              <div className="divide-y divide-border">
                {row("Server", s.nurtureHost ?? s.host, true)}
                {row("Username", s.nurtureUser, true)}
                {passwordRow("Password", "nurture", s.nurturePasswordHint)}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
