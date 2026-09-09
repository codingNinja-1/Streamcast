import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CreditCard, CheckCircle2, AlertTriangle, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useUserPlan } from "@/hooks/use-user-plan";
import { useAppConfig, formatNaira } from "@/hooks/use-app-config";
import { Button } from "@/components/ui/button";
import { initializeSubscriptionCheckout, getSubscriptionManageLink } from "@/lib/paystack.functions";
import { toast } from "sonner";
import { Gift, Copy } from "lucide-react";

const search = z.object({ checkout: z.enum(["success"]).optional() });

export const Route = createFileRoute("/_app/dashboard/billing")({
  validateSearch: search,
  head: () => ({ meta: [{ title: "Billing — Convo" }] }),
  component: BillingPage,
});

type SubscriptionRow = {
  status: "active" | "non_renewing" | "attention" | "cancelled" | "expired";
  current_period_end: string | null;
};

function BillingPage() {
  const { user } = useAuth();
  const { checkout } = Route.useSearch();
  const { isPro } = useUserPlan();
  const config = useAppConfig();

  const { data: referral } = useQuery({
    queryKey: ["referral-summary", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_referral_summary" as any);
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return row as { code: string | null; total: number; rewarded: number; pending: number } | null;
    },
  });
  const initCheckout = useServerFn(initializeSubscriptionCheckout);
  const getManageLink = useServerFn(getSubscriptionManageLink);
  const [busy, setBusy] = useState(false);
  const [pollCount, setPollCount] = useState(checkout === "success" ? 1 : 0);

  const { data: sub, refetch } = useQuery({
    queryKey: ["subscription", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscriptions" as any)
        .select("status,current_period_end")
        .eq("user_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data as SubscriptionRow | null;
    },
  });

  // After returning from Paystack checkout, the webhook and this redirect
  // land independently — poll briefly until the subscription row shows up.
  useEffect(() => {
    if (pollCount === 0 || pollCount > 6) return;
    const t = setTimeout(async () => {
      await refetch();
      setPollCount((c) => c + 1);
    }, 2000);
    return () => clearTimeout(t);
  }, [pollCount, refetch]);

  useEffect(() => {
    if (checkout === "success" && sub?.status === "active") {
      toast.success("You're on Pro!");
      setPollCount(0);
    }
  }, [checkout, sub?.status]);

  async function handleUpgrade() {
    setBusy(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      const { authorizationUrl } = await initCheckout({
        data: { accessToken, callbackUrl: `${window.location.origin}/dashboard/billing?checkout=success` },
      });
      window.location.href = authorizationUrl;
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  }

  async function handleManage() {
    setBusy(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const accessToken = sess.session?.access_token;
      if (!accessToken) throw new Error("Not signed in");
      const { link } = await getManageLink({ data: { accessToken } });
      window.location.href = link;
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(false);
    }
  }

  const periodEndStr = sub?.current_period_end
    ? new Date(sub.current_period_end).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })
    : null;

  return (
    <div className="mx-auto max-w-3xl p-6 md:p-10">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Billing</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage your Convo plan.</p>
      </div>

      {checkout === "success" && sub?.status !== "active" && pollCount > 0 && (
        <div className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          Payment received — activating your Pro plan… (this can take a minute to reflect)
        </div>
      )}

      {sub?.status === "non_renewing" && periodEndStr && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-500">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Your subscription will end on {periodEndStr} — you'll move to Free after that. Pro features remain until then.
        </div>
      )}

      {sub?.status === "attention" && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          We couldn't process your last payment — please update your card.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className={`rounded-xl border p-6 shadow-card ${!isPro ? "border-primary bg-primary/5" : "border-border bg-card"}`}>
          <h2 className="text-lg font-semibold">Free</h2>
          <p className="mt-1 text-2xl font-bold">₦0<span className="text-sm font-normal text-muted-foreground">/mo</span></p>
          <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
            <li>Unlimited live &amp; automated webinars</li>
            <li>Real-time chat, polls, Q&amp;A</li>
            <li>Recordings kept for 7 days</li>
          </ul>
          {!isPro && <div className="mt-4 text-xs font-medium text-primary">Current plan</div>}
        </div>

        <div className={`rounded-xl border p-6 shadow-card ${isPro ? "border-primary bg-primary/5" : "border-border bg-card"}`}>
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-primary" />
            <h2 className="text-lg font-semibold">Pro</h2>
          </div>
          <p className="mt-1 text-2xl font-bold">{formatNaira(config.pro_price_naira)}<span className="text-sm font-normal text-muted-foreground">/mo</span></p>
          <ul className="mt-4 space-y-2 text-sm text-muted-foreground">
            <li>Everything in Free</li>
            <li>AI-generated replay chat</li>
            <li>Recordings kept indefinitely</li>
          </ul>

          {isPro ? (
            <div className="mt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-500">
                <CheckCircle2 className="h-3.5 w-3.5" /> Current plan
                {periodEndStr && sub?.status === "active" && <span className="text-muted-foreground font-normal">· renews {periodEndStr}</span>}
              </div>
              <Button size="sm" variant="outline" onClick={handleManage} disabled={busy} className="w-full">
                <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                {busy ? "Loading…" : "Manage subscription"}
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              onClick={handleUpgrade}
              disabled={busy}
              className="mt-4 w-full bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90"
            >
              {busy ? "Loading…" : "Upgrade to Pro"}
            </Button>
          )}
        </div>
      </div>

      {/* Refer & earn */}
      {referral?.code && (
        <div className="mt-6 rounded-xl border border-border bg-card p-6 shadow-card">
          <div className="flex items-center gap-1.5">
            <Gift className="h-4 w-4 text-primary" />
            <h2 className="text-lg font-semibold">Refer &amp; earn</h2>
          </div>
          {config.referral_enabled ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Refer <b>{config.referral_threshold}</b> people who sign up and get{" "}
              <b>1 {config.referral_reward_period} of Pro free</b>. Repeats every {config.referral_threshold}.
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              Share your link — every signup is tracked to you, ready for when rewards go live.
            </p>
          )}

          <div className="mt-4 flex items-center gap-2">
            <input
              readOnly
              value={`${typeof window !== "undefined" ? window.location.origin : "https://everconvo.com"}/login?mode=signup&ref=${referral.code}`}
              className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                navigator.clipboard.writeText(`${window.location.origin}/login?mode=signup&ref=${referral.code}`);
                toast.success("Referral link copied");
              }}
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-muted/40 p-3">
              <div className="text-2xl font-semibold">{referral.total}</div>
              <div className="text-xs text-muted-foreground">Total referred</div>
            </div>
            <div className="rounded-lg bg-muted/40 p-3">
              <div className="text-2xl font-semibold">{referral.pending}</div>
              <div className="text-xs text-muted-foreground">Toward next reward</div>
            </div>
            <div className="rounded-lg bg-muted/40 p-3">
              <div className="text-2xl font-semibold">{referral.rewarded}</div>
              <div className="text-xs text-muted-foreground">Rewarded</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
