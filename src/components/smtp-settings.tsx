import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Eye, EyeOff, KeyRound, Pencil, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getSmtpSettings, resetSmtpSettings, revealSmtpPassword, saveSmtpSettings, sendSmtpTestEmail } from "@/lib/smtp-admin.functions";
import { toast } from "sonner";

type Account = "main" | "nurture";
type Mailbox = {
  source: "dashboard" | "vercel";
  host: string | null;
  port: string | null;
  user: string | null;
  from?: string | null;
  passwordHint: string | null;
  configured: boolean;
  vercelConfigured: boolean;
};
type Draft = { host: string; port: string; user: string; password: string; from: string };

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

// Admin card for the SMTP logins the server sends with: hello@ (confirmations
// and reminders) and the follow-up mailbox. Passwords stay masked until an
// admin clicks Show, which fetches them on demand. Edits are saved in the
// database and take over from the SMTP_* variables in Vercel.
export function SmtpSettings() {
  const fetchSettings = useServerFn(getSmtpSettings);
  const { data: s, isLoading, error } = useQuery({
    queryKey: ["admin-smtp-settings"],
    queryFn: async () => fetchSettings({ data: { accessToken: await accessToken() } }),
  });

  return (
    <div className="mb-6 rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><KeyRound className="h-4 w-4" /> SMTP settings</h2>
      <p className="mb-3 text-xs text-muted-foreground">
        The logins Convo sends email with. Saving here takes over from the SMTP_ variables in Vercel, with no redeploy needed.
      </p>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">{(error as Error).message}</p>
      ) : s && (
        <div className="space-y-6">
          <MailboxSection account="main" title="Main mailbox" hint="Confirmations, reminders and other emails from Convo." box={s.main} />
          <MailboxSection
            account="nurture"
            title="Follow-up mailbox"
            hint={s.nurture.configured ? "Follow-up emails to hosts come from this personal mailbox." : "Not set, so follow-up emails go out through the main mailbox."}
            box={s.nurture}
          />
        </div>
      )}
    </div>
  );
}

function MailboxSection({ account, title, hint, box }: { account: Account; title: string; hint: string; box: Mailbox }) {
  const qc = useQueryClient();
  const save = useServerFn(saveSmtpSettings);
  const reset = useServerFn(resetSmtpSettings);
  const reveal = useServerFn(revealSmtpPassword);
  const sendTest = useServerFn(sendSmtpTestEmail);
  const [shown, setShown] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const isMain = account === "main";

  const refresh = () => {
    setShown(null);
    return qc.invalidateQueries({ queryKey: ["admin-smtp-settings"] });
  };

  const toggleReveal = useMutation({
    mutationFn: async () => (shown ? null : (await reveal({ data: { accessToken: await accessToken(), account } })).password),
    onSuccess: (password) => setShown(password),
    onError: (e: Error) => toast.error(e.message),
  });

  const test = useMutation({
    mutationFn: async () => sendTest({ data: { accessToken: await accessToken(), account } }),
    onSuccess: (r) => (r.ok ? toast.success(`Test email sent to ${r.to}`) : toast.error(`Test failed: ${r.error}`, { duration: 15_000 })),
    onError: (e: Error) => toast.error(e.message),
  });

  const saveDraft = useMutation({
    mutationFn: async (d: Draft) =>
      save({ data: { accessToken: await accessToken(), account, host: d.host, port: Number(d.port), user: d.user, password: d.password || undefined, from: isMain ? d.from : undefined } }),
    onSuccess: async () => {
      toast.success(`${title} saved. Send a test email to check it.`);
      setDraft(null);
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message, { duration: 10_000 }),
  });

  const resetToVercel = useMutation({
    mutationFn: async () => reset({ data: { accessToken: await accessToken(), account } }),
    onSuccess: async () => {
      toast.success(`${title} is using the settings from Vercel again.`);
      await refresh();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const confirmReset = () => {
    const message = box.vercelConfigured
      ? `Stop using these settings and go back to the ${title.toLowerCase()} settings in Vercel?`
      : isMain
        ? "Vercel has no complete SMTP settings, so email will stop sending. Remove these settings anyway?"
        : "Vercel has no follow-up mailbox, so follow-ups will go out through the main mailbox. Remove these settings?";
    if (confirm(message)) resetToVercel.mutate();
  };

  const startEditing = () =>
    setDraft({
      host: box.host ?? (isMain ? "" : "smtp.hostinger.com"),
      port: box.port ?? (isMain ? "587" : "465"),
      user: box.user ?? "",
      password: "",
      from: box.from ?? "",
    });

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

  const field = (key: keyof Draft, label: string, props: React.ComponentProps<typeof Input> = {}) => (
    <div>
      <label htmlFor={`smtp-${account}-${key}`} className="text-xs font-medium text-muted-foreground">{label}</label>
      <Input id={`smtp-${account}-${key}`} value={draft![key]} onChange={(e) => setDraft({ ...draft!, [key]: e.target.value })} className="mt-1.5" autoComplete="off" spellCheck={false} {...props} />
    </div>
  );

  return (
    <section>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-xs text-muted-foreground">
            {hint} {box.configured && (box.source === "dashboard" ? "Saved here." : "From Vercel.")}
          </p>
        </div>
        {!draft && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={startEditing}><Pencil className="mr-1 h-3.5 w-3.5" /> {box.configured || isMain ? "Edit" : "Add mailbox"}</Button>
            {box.configured && (
              <Button variant="outline" size="sm" onClick={() => test.mutate()} disabled={test.isPending}>
                <Send className="mr-1 h-3.5 w-3.5" /> {test.isPending ? "Sending…" : "Send test email"}
              </Button>
            )}
          </div>
        )}
      </div>

      {draft ? (
        <form onSubmit={(e) => { e.preventDefault(); saveDraft.mutate(draft); }} className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
            {field("host", "Server", { placeholder: isMain ? "email-smtp.eu-north-1.amazonaws.com" : "smtp.hostinger.com", required: true })}
            {field("port", "Port", { inputMode: "numeric", placeholder: isMain ? "587" : "465", required: true })}
          </div>
          {field("user", isMain ? "Username" : "Email address (username)", { placeholder: isMain ? "AKIA… or hello@everconvo.com" : "timilehin@everconvo.com", required: true })}
          {field("password", "Password", { type: "password", placeholder: box.passwordHint ? "Leave blank to keep the current password" : "Mailbox password", autoComplete: "new-password" })}
          {isMain && field("from", "Sends as", { placeholder: "Convo <hello@everconvo.com>", required: true })}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" size="sm" disabled={saveDraft.isPending}>{saveDraft.isPending ? "Saving…" : "Save"}</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={saveDraft.isPending}>Cancel</Button>
          </div>
        </form>
      ) : (box.configured || isMain) && (
        <>
          <div className="mt-1 divide-y divide-border">
            {row("Server", box.host, true)}
            {row("Port", box.port)}
            {row(isMain ? "Username" : "Email address", box.user, true)}
            <div className="flex items-center justify-between gap-3 py-2.5">
              <span className="shrink-0 text-xs font-medium text-muted-foreground">Password</span>
              <span className="flex min-w-0 items-center gap-2">
                <code className="truncate text-sm">{shown ?? box.passwordHint ?? <span className="text-destructive">Not set</span>}</code>
                {box.passwordHint && (
                  <>
                    <button type="button" aria-label={shown ? "Hide password" : "Show password"} onClick={() => toggleReveal.mutate()} disabled={toggleReveal.isPending} className="text-muted-foreground hover:text-foreground">
                      {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                    {shown && (
                      <button type="button" aria-label="Copy password" onClick={() => copy(shown, "Password")} className="text-muted-foreground hover:text-foreground">
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                )}
              </span>
            </div>
            {isMain && row("Sends as", box.from ?? null)}
          </div>
          {box.source === "dashboard" && (
            <button
              type="button"
              onClick={confirmReset}
              disabled={resetToVercel.isPending}
              className="mt-2 text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Use Vercel's settings instead
            </button>
          )}
        </>
      )}
    </section>
  );
}
