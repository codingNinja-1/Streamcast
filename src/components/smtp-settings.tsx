import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Eye, EyeOff, KeyRound, Send } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { getSmtpSettings, revealSmtpPassword, sendSmtpTestEmail } from "@/lib/smtp-admin.functions";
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

// Admin card showing the SMTP login the server sends with. Passwords stay
// masked until an admin clicks Show, which fetches them on demand.
export function SmtpSettings() {
  const fetchSettings = useServerFn(getSmtpSettings);
  const reveal = useServerFn(revealSmtpPassword);
  const sendTest = useServerFn(sendSmtpTestEmail);
  const [shown, setShown] = useState<Partial<Record<"main" | "nurture", string>>>({});

  const { data: s, isLoading, error } = useQuery({
    queryKey: ["admin-smtp-settings"],
    queryFn: async () => fetchSettings({ data: { accessToken: await accessToken() } }),
  });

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

  return (
    <div className="mb-6 rounded-2xl border border-border bg-card/70 p-5 shadow-card">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="h-4 w-4" /> SMTP settings</h2>
        <Button variant="outline" size="sm" onClick={() => test.mutate()} disabled={test.isPending || !s?.configured}>
          <Send className="mr-1 h-3.5 w-3.5" /> {test.isPending ? "Sending…" : "Send test email"}
        </Button>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        The login Convo sends email with. To change it, edit the SMTP_ variables in Vercel's Environment Variables, then redeploy. This shows what the running server uses.
      </p>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : error ? (
        <p className="text-sm text-destructive">{(error as Error).message}</p>
      ) : s && (
        <>
          <div className="divide-y divide-border">
            {row("Server", s.host, true)}
            {row("Port", s.port)}
            {row("Username", s.user, true)}
            {passwordRow("Password", "main", s.passwordHint)}
            {row("Sends as", s.from)}
          </div>
          {(s.nurtureUser || s.nurturePasswordHint) && (
            <>
              <h3 className="mt-4 text-sm font-semibold">Follow-up mailbox</h3>
              <div className="divide-y divide-border">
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
