import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ExternalLink, MessageCircle, Send, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { getWhatsAppSetup, sendWhatsAppTest } from "@/lib/whatsapp.functions";
import { toast } from "sonner";

async function token() {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error("Sign in again.");
  return t;
}

// Admin tab for WhatsApp through Termii: connection status, setup steps,
// numbers collected, follow-up delivery, and a test send to your own number.
export function WhatsAppSettings() {
  const fetchSetup = useServerFn(getWhatsAppSetup);
  const sendTest = useServerFn(sendWhatsAppTest);
  const [mode, setMode] = useState<"template" | "text">("template");
  const [templateId, setTemplateId] = useState("");
  const [values, setValues] = useState("");
  const [text, setText] = useState("Hello from Convo 👋 This is a test message.");

  const { data: setup, isLoading } = useQuery({
    queryKey: ["whatsapp-setup"],
    queryFn: async () => fetchSetup({ data: { accessToken: await token() } }),
  });

  const { data: stats } = useQuery({
    queryKey: ["whatsapp-stats"],
    queryFn: async () => {
      const [{ count: numbers }, { data: sends }] = await Promise.all([
        supabase.from("host_contacts" as any).select("user_id", { count: "exact", head: true }),
        supabase.from("nurture_sends" as any).select("whatsapp_status").not("whatsapp_status", "is", null),
      ]);
      const rows = (sends ?? []) as unknown as { whatsapp_status: string }[];
      return { numbers: numbers ?? 0, sent: rows.filter((r) => r.whatsapp_status === "sent").length, failed: rows.filter((r) => r.whatsapp_status !== "sent").length };
    },
  });

  const test = useMutation({
    mutationFn: async () =>
      sendTest({
        data: mode === "template"
          ? { accessToken: await token(), templateId: templateId.trim(), values: values.split(",").map((v) => v.trim()).filter(Boolean) }
          : { accessToken: await token(), text },
      }),
    onSuccess: (r) => toast.success(`Sent to ${r.to}`),
    onError: (e: Error) => toast.error(e.message),
  });

  const s = setup?.status;
  const connected = !!s && s.apiKey && s.baseUrl && s.deviceId;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-5 shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><MessageCircle className="h-4 w-4" /> WhatsApp (Termii)</h2>
          {!isLoading && (
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${connected ? "bg-emerald-500/15 text-emerald-500" : "bg-amber-500/15 text-amber-500"}`}>
              {connected ? "Connected" : "Not set up"}
            </span>
          )}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          {([["apiKey", "TERMII_API_KEY"], ["baseUrl", "TERMII_BASE_URL"], ["deviceId", "TERMII_WHATSAPP_DEVICE_ID"]] as const).map(([k, label]) => (
            <div key={k} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs">
              {s?.[k] ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <X className="h-3.5 w-3.5 text-muted-foreground" />}
              <code className="truncate">{label}</code>
            </div>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-3 gap-3 text-center">
          <Stat label="Hosts with a number" value={stats?.numbers ?? 0} />
          <Stat label="Follow-ups sent on WhatsApp" value={stats?.sent ?? 0} />
          <Stat label="WhatsApp failures" value={stats?.failed ?? 0} />
        </div>
      </div>

      {!connected && !isLoading && (
        <div className="rounded-xl border border-border bg-card p-5 shadow-card">
          <h3 className="font-semibold">Set up Termii</h3>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            <li>Create an account at <a href="https://termii.com" target="_blank" rel="noreferrer" className="text-primary underline">termii.com</a> and complete business verification.</li>
            <li>Register the WhatsApp number Convo will send from (a number not already on the WhatsApp app). Termii gives it a <b className="text-foreground">Device ID</b>.</li>
            <li>Create your message templates in Termii and wait for WhatsApp to approve them. Each approved template gets a <b className="text-foreground">Template ID</b>.</li>
            <li>Fund your Termii wallet. WhatsApp charges per message.</li>
            <li>Copy your <b className="text-foreground">API key</b> and <b className="text-foreground">base URL</b> from the Termii dashboard.</li>
            <li>In Vercel, open the Convo project → Settings → Environment Variables and add <code>TERMII_API_KEY</code>, <code>TERMII_BASE_URL</code> and <code>TERMII_WHATSAPP_DEVICE_ID</code>. Then redeploy.</li>
          </ol>
          <a href="https://developers.termii.com/templates" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-primary hover:underline">
            Termii template docs <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      <div className="rounded-xl border border-border bg-card p-5 shadow-card">
        <h3 className="font-semibold">Send yourself a test</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Goes to your own number{setup?.myNumber ? ` (${setup.myNumber})` : ""}. To send follow-ups on WhatsApp, add a template ID to an email in Emails → Follow-up emails.
        </p>
        <div className="mt-3 inline-flex rounded-md border border-border p-0.5 text-sm">
          {(["template", "text"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`rounded px-3 py-1 ${mode === m ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              {m === "template" ? "Approved template" : "Free-form text"}
            </button>
          ))}
        </div>
        {mode === "template" ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="wa-tpl" className="text-xs font-medium text-muted-foreground">Template ID</label>
              <Input id="wa-tpl" value={templateId} onChange={(e) => setTemplateId(e.target.value)} placeholder="From Termii → Device Subscription" className="mt-1.5" />
            </div>
            <div>
              <label htmlFor="wa-vals" className="text-xs font-medium text-muted-foreground">Values for {"{{1}}, {{2}}, …"} (comma-separated)</label>
              <Input id="wa-vals" value={values} onChange={(e) => setValues(e.target.value)} placeholder="Timilehin, ₦7,000" className="mt-1.5" />
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={1000} />
            <p className="mt-1 text-xs text-muted-foreground">Only arrives if you've messaged the Convo WhatsApp number in the last 24 hours.</p>
          </div>
        )}
        <Button size="sm" className="mt-3 gap-1.5" onClick={() => test.mutate()} disabled={test.isPending || !connected || (mode === "template" ? !templateId.trim() : !text.trim())}>
          <Send className="h-3.5 w-3.5" /> {test.isPending ? "Sending…" : "Send test"}
        </Button>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="mt-0.5 text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}
