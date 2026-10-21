import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { CreditCard, CheckCircle2, AlertTriangle, Sparkles, Landmark } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useUserPlan } from "@/hooks/use-user-plan";
import { useAppConfig, formatNaira } from "@/hooks/use-app-config";
import { Button } from "@/components/ui/button";
import {
  initializeSubscriptionCheckout,
  initializeTransferCheckout,
  verifyProTransfer,
  getSubscriptionManageLink,
} from "@/lib/paystack.functions";
import { toast } from "sonner";
import { Gift, Copy } from "lucide-react";
import { useConvoPixel } from "@/hooks/use-convo-pixel";
import { PageHeader } from "@/components/page-header";

// Paystack appends ?reference=…&trxref=… to the callback URL.
const search = z.object({
  checkout: z.enum(["success", "transfer"]).optional().catch(undefined),
  reference: z.string().max(200).optional().catch(undefined),
});

export const Route = createFileRoute("/_app/dashboard/billing")({
  validateSearch: search,
  head: () => ({ meta: [{ title: "Billing — Convo" }] }),
  component: BillingPage,
});

type SubscriptionRow = {
  status: "active" | "non_renewing" | "attention" | "cancelled" | "expired";
  current_period_end: string | null;
  payment_method: "card" | "transfer" | null;
};

async function getAccessToken() {
  const { data: sess } = await supabase.auth.getSession();
  const accessToken = sess.session?.access_token;
  if (!accessToken) throw new Error("Not signed in");
  return accessToken;
}

function BillingPage() {
  const { user } = useAuth();
  const { checkout, reference } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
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
  const initTransfer = useServerFn(initializeTransferCheckout);
  const verifyTransfer = useServerFn(verifyProTransfer);
  const getManageLink = useServerFn(getSubscriptionManageLink);
  const [busy, setBusy] = useState<null | "card" | "transfer" | "manage">(null);
  const [interval, setInterval] = useState<"monthly" | "annual">("monthly");
  const [pollCount, setPollCount] = useState(checkout === "success" ? 1 : 0);
  const [transferState, setTransferState] = useState<null | "checking" | "pending" | "done">(
    checkout === "transfer" && reference ? "checking" : null,
  );
  const verifiedRef = useRef(false);
  // Convo's marketing pixel: report a Pro purchase once per successful return.
  const trackConvo = useConvoPixel();
  const purchaseTracked = useRef(false);
  const trackPurchase = (annual: boolean) => {
    if (purchaseTracked.current) return;
    purchaseTracked.current = true;
    trackConvo("Purchase", { value: config.pro_price_naira * (annual ? 10 : 1), currency: "NGN" });
  };

  const { data: sub, refetch } = useQuery({
    queryKey: ["subscription", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscriptions" as any)
        .select("status,current_period_end,payment_method")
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
      trackPurchase(false);
      setPollCount(0);
      queryClient.invalidateQueries({ queryKey: ["user-plan"] });
    }
  }, [checkout, sub?.status, queryClient]);

  // Returning from a transfer checkout: confirm the payment with Paystack
  // directly so Pro turns on without waiting for the webhook.
  useEffect(() => {
    if (checkout !== "transfer" || !reference || !user?.id || verifiedRef.current) return;
    verifiedRef.current = true;
    (async () => {
      try {
        const res = await verifyTransfer({ data: { accessToken: await getAccessToken(), reference } });
        if (res.active) {
          setTransferState("done");
          toast.success("Payment received. You're on Pro!");
          trackPurchase(false);
          await refetch();
          queryClient.invalidateQueries({ queryKey: ["user-plan"] });
          navigate({ to: "/dashboard/billing", search: {}, replace: true });
        } else {
          setTransferState("pending");
        }
      } catch {
        setTransferState("pending");
      }
    })();
  }, [checkout, reference, user?.id, verifyTransfer, refetch, queryClient, navigate]);

  async function handleCard() {
    setBusy("card");
    try {
      const { authorizationUrl } = await initCheckout({
        data: { accessToken: await getAccessToken(), callbackUrl: `${window.location.origin}/dashboard/billing?checkout=success`, interval },
      });
      window.location.href = authorizationUrl;
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(null);
    }
  }

  async function handleTransfer() {
    setBusy("transfer");
    try {
      const { authorizationUrl } = await initTransfer({
        data: { accessToken: await getAccessToken(), callbackUrl: `${window.location.origin}/dashboard/billing?checkout=transfer`, interval },
      });
      window.location.href = authorizationUrl;
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(null);
    }
  }

  async function handleManage() {
    setBusy("manage");
    try {
      const { link } = await getManageLink({ data: { accessToken: await getAccessToken() } });
      window.location.href = link;
    } catch (err) {
      toast.error((err as Error).message);
      setBusy(null);
    }
  }

  const fmtDate = (iso: string) =>
    new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
  const periodEndStr = sub?.current_period_end ? fmtDate(sub.current_period_end) : null;
  const paidByTransfer = sub?.payment_method === "transfer";
  const daysLeft = sub?.current_period_end
    ? Math.ceil((new Date(sub.current_period_end).getTime() - Date.now()) / 86400000)
    : null;
  // Transfer payers top up from here; card subscribers manage through Paystack.
  const showPlanPicker = !isPro || paidByTransfer;
  const price = interval === "annual" ? config.pro_price_naira * 10 : config.pro_price_naira;

  return (
    <div className="w-full p-6 md:p-8">
      <PageHeader
        eyebrow={isPro ? "YOUR PLAN · PRO" : "YOUR PLAN · FREE"}
        title="Billing"
        subtitle={isPro ? "You're on Pro. Manage how you pay below." : "Free to start. Upgrade when you want your webinar running on a schedule."}
      />

      {checkout === "success" && sub?.status !== "active" && pollCount > 0 && (
        <div className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          Payment received — activating your Pro plan… (this can take a minute to reflect)
        </div>
      )}

      {transferState === "checking" && (
        <div className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          Confirming your payment with Paystack…
        </div>
      )}
      {transferState === "pending" && !isPro && (
        <div className="mb-6 rounded-xl border border-primary/30 bg-primary/5 p-4 text-sm">
          We haven't received confirmation of your transfer yet. Bank transfers can take a few minutes. Pro turns on
          automatically as soon as Paystack confirms it, and you'll get a notification.
        </div>
      )}

      {sub?.status === "non_renewing" && !paidByTransfer && periodEndStr && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-500">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Your subscription will end on {periodEndStr} — you'll move to Free after that. Pro features remain until then.
        </div>
      )}

      {isPro && paidByTransfer && daysLeft !== null && daysLeft <= 3 && (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-500">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Your Pro ends on {periodEndStr}. Renew below to keep it. Nothing renews automatically.
        </div>
      )}

      {sub?.status === "attention" && (
        <div className="mb-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            We couldn't process your last card payment. Update your card, or pay by transfer instead.
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={handleManage} disabled={!!busy}>
              <CreditCard className="mr-1.5 h-3.5 w-3.5" /> {busy === "manage" ? "Loading…" : "Update card"}
            </Button>
            <Button size="sm" variant="outline" onClick={handleTransfer} disabled={!!busy}>
              <Landmark className="mr-1.5 h-3.5 w-3.5" /> {busy === "transfer" ? "Loading…" : `Pay ${formatNaira(price)} by transfer`}
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className={`rounded-2xl border p-6 ${!isPro ? "border-primary/50 bg-primary/5" : "border-border bg-card/70"}`}>
          <h2 className="text-lg font-semibold">Free</h2>
          <p className="mt-2 font-display text-4xl font-bold tracking-tight">₦0<span className="text-sm font-normal text-muted-foreground">/mo</span></p>
          <ul className="mt-5 space-y-2.5 text-sm text-muted-foreground [&>li]:flex [&>li]:gap-2.5 [&>li]:before:font-bold [&>li]:before:text-primary [&>li]:before:content-['✓']">
            <li>Unlimited live webinars</li>
            <li>Real-time chat</li>
            <li>Branded registration pages</li>
            <li>Recordings kept for 7 days</li>
          </ul>
          {!isPro && <div className="mt-4 text-xs font-medium text-primary">Current plan</div>}
        </div>

        <div className={`rounded-2xl border p-6 border-primary/70 bg-gradient-to-br from-primary/15 via-card to-card shadow-glow`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-primary" />
              <h2 className="text-lg font-semibold">Pro</h2>
            </div>
            {!isPro && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-500">
                Founding price · limited
              </span>
            )}
          </div>

          {showPlanPicker && (
            <div className="mt-3 inline-flex rounded-lg border border-border p-0.5 text-xs">
              <button
                onClick={() => setInterval("monthly")}
                className={`rounded-md px-3 py-1 ${interval === "monthly" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                Monthly
              </button>
              <button
                onClick={() => setInterval("annual")}
                className={`rounded-md px-3 py-1 ${interval === "annual" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
              >
                Annual · 2 months free
              </button>
            </div>
          )}

          {interval === "annual" && showPlanPicker ? (
            <p className="mt-2 font-display text-4xl font-bold tracking-tight">
              {formatNaira(config.pro_price_naira * 10)}<span className="text-sm font-normal text-muted-foreground">/yr</span>
              <span className="ml-2 align-middle text-xs font-medium text-emerald-500">save {formatNaira(config.pro_price_naira * 2)}</span>
            </p>
          ) : (
            <p className="mt-2 font-display text-4xl font-bold tracking-tight">{formatNaira(config.pro_price_naira)}<span className="text-sm font-normal text-muted-foreground">/mo</span></p>
          )}
          <ul className="mt-5 space-y-2.5 text-sm text-muted-foreground [&>li]:flex [&>li]:gap-2.5 [&>li]:before:font-bold [&>li]:before:text-primary [&>li]:before:content-['✓']">
            <li>Everything in Free</li>
            <li>Automated webinars on a recurring schedule</li>
            <li>AI-generated replay chat</li>
            <li>Export registrants to CSV</li>
            <li>Recordings kept indefinitely</li>
          </ul>

          {isPro && (
            <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-emerald-500">
              <CheckCircle2 className="h-3.5 w-3.5" /> Current plan
              {periodEndStr && sub?.status === "active" && (
                <span className="text-muted-foreground font-normal">
                  · {paidByTransfer ? `paid until ${periodEndStr}` : `renews ${periodEndStr}`}
                </span>
              )}
            </div>
          )}

          {isPro && !paidByTransfer ? (
            <Button size="sm" variant="outline" onClick={handleManage} disabled={!!busy} className="mt-2 w-full">
              <CreditCard className="mr-1.5 h-3.5 w-3.5" />
              {busy === "manage" ? "Loading…" : "Manage subscription"}
            </Button>
          ) : (
            <div className="mt-4 space-y-2">
              {!isPro && (
                <Button
                  size="sm"
                  onClick={handleCard}
                  disabled={!!busy}
                  className="w-full bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90"
                >
                  <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                  {busy === "card" ? "Loading…" : "Pay with card · auto-renews"}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={handleTransfer} disabled={!!busy} className="w-full">
                <Landmark className="mr-1.5 h-3.5 w-3.5" />
                {busy === "transfer"
                  ? "Loading…"
                  : isPro
                    ? `Add ${interval === "annual" ? "a year" : "a month"} by transfer`
                    : "Pay by transfer · no auto-debit"}
              </Button>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {isPro
                  ? `Added on top of your current period. Bank transfer, USSD or card, paid once.`
                  : `Transfer, USSD or card, paid once. Pro runs for ${interval === "annual" ? "1 year" : "30 days"} and we'll remind you before it ends.`}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Refer & earn — only visible when the admin has activated the program */}
      {config.referral_enabled && referral?.code && (
        <div className="mt-6 rounded-2xl border border-border bg-card/70 p-6 shadow-card">
          <div className="flex items-center gap-1.5">
            <Gift className="h-4 w-4 text-primary" />
            <h2 className="text-lg font-semibold">Refer &amp; earn</h2>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Refer <b>{config.referral_threshold}</b> people who upgrade to Pro and get{" "}
            <b>1 {config.referral_reward_period} of Pro free</b>. Repeats every {config.referral_threshold}.
          </p>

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
