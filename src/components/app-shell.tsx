import { Link, Outlet, useNavigate, useLocation } from "@tanstack/react-router";
import { Video, LayoutDashboard, Plus, LogOut, Mail, ShieldCheck, CreditCard, X, Info, AlertTriangle, CheckCircle2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useAppConfig } from "@/hooks/use-app-config";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";

export function AppShell() {
  const { user, loading } = useAuth();
  const { isAdmin } = useIsAdmin();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!loading && !user) {
      navigate({ to: "/login", search: { redirect: location.pathname } as any });
    }
  }, [loading, user, navigate, location.pathname]);

  // Consume a stashed referral code once authenticated (works whether or not
  // email confirmation delayed the session). record_referral is idempotent and
  // ignores self-referrals / invalid codes server-side.
  useEffect(() => {
    if (!user) return;
    let code: string | null = null;
    try { code = localStorage.getItem("convo_ref"); } catch { /* ignore */ }
    if (!code) return;
    (async () => {
      try {
        await supabase.rpc("record_referral" as any, { _code: code });
      } finally {
        try { localStorage.removeItem("convo_ref"); } catch { /* ignore */ }
      }
    })();
  }, [user]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const isLive = location.pathname.endsWith("/live");
  if (isLive) return <Outlet />;

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/login" });
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop sidebar */}
      <aside className="hidden w-60 flex-col border-r border-sidebar-border bg-sidebar p-4 md:flex">
        <Link to="/" className="mb-8 flex items-center gap-2 px-2">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-primary shadow-glow">
            <Video className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="text-lg font-semibold tracking-tight">Convo</span>
        </Link>
        <nav className="flex flex-1 flex-col gap-1">
          <NavItem to="/dashboard" icon={<LayoutDashboard className="h-4 w-4" />} label="Webinars" />
          <NavItem to="/dashboard/new" icon={<Plus className="h-4 w-4" />} label="New webinar" />
          <NavItem to="/dashboard/emails" icon={<Mail className="h-4 w-4" />} label="Email log" />
          <NavItem to="/dashboard/billing" icon={<CreditCard className="h-4 w-4" />} label="Billing" />
          {isAdmin && <NavItem to="/dashboard/admin" icon={<ShieldCheck className="h-4 w-4" />} label="Admin" />}
        </nav>
        <Button variant="ghost" className="justify-start gap-2 text-muted-foreground" onClick={signOut}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      </aside>

      {/* Mobile top header */}
      <div className="fixed inset-x-0 top-0 z-40 flex items-center justify-between border-b border-border bg-background/95 px-4 py-3 backdrop-blur md:hidden">
        <Link to="/" className="flex items-center gap-2">
          <div className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-primary shadow-glow">
            <Video className="h-3.5 w-3.5 text-primary-foreground" />
          </div>
          <span className="text-base font-semibold tracking-tight">Convo</span>
        </Link>
        <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={signOut}>
          <LogOut className="h-4 w-4" />
        </Button>
      </div>

      {/* Page content — padded for mobile header + bottom nav */}
      <main className="flex-1 overflow-x-hidden pt-14 pb-20 md:pt-0 md:pb-0">
        <BroadcastBanner />
        <Outlet />
      </main>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-background/95 backdrop-blur md:hidden">
        <MobileNavItem to="/dashboard" icon={<LayoutDashboard className="h-5 w-5" />} label="Webinars" exact />
        <MobileNavItem to="/dashboard/new" icon={<Plus className="h-5 w-5" />} label="New" />
        <MobileNavItem to="/dashboard/emails" icon={<Mail className="h-5 w-5" />} label="Emails" />
        <MobileNavItem to="/dashboard/billing" icon={<CreditCard className="h-5 w-5" />} label="Billing" />
        {isAdmin && <MobileNavItem to="/dashboard/admin" icon={<ShieldCheck className="h-5 w-5" />} label="Admin" />}
      </nav>
    </div>
  );
}

// Admin-controlled announcement shown to every logged-in user. Dismissible
// per-viewer, and a new message re-shows even if a previous one was dismissed.
function BroadcastBanner() {
  const cfg = useAppConfig();
  const msg = cfg.banner_message?.trim();
  const [dismissed, setDismissed] = useState<string | null>(() => {
    try { return localStorage.getItem("convo_banner_dismissed"); } catch { return null; }
  });

  if (!cfg.banner_enabled || !msg || dismissed === msg) return null;

  const styles: Record<string, { bg: string; border: string; text: string; Icon: typeof Info }> = {
    info: { bg: "bg-primary/10", border: "border-primary/30", text: "text-foreground", Icon: Info },
    warning: { bg: "bg-amber-500/10", border: "border-amber-500/30", text: "text-amber-600 dark:text-amber-400", Icon: AlertTriangle },
    success: { bg: "bg-emerald-500/10", border: "border-emerald-500/30", text: "text-emerald-600 dark:text-emerald-400", Icon: CheckCircle2 },
  };
  const v = styles[cfg.banner_variant] ?? styles.info;
  const Icon = v.Icon;

  return (
    <div className={`flex items-start gap-2.5 border-b ${v.border} ${v.bg} px-4 py-2.5 md:px-6`}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${v.text}`} />
      <p className="flex-1 whitespace-pre-line text-sm text-foreground">{msg}</p>
      <button
        aria-label="Dismiss"
        onClick={() => { try { localStorage.setItem("convo_banner_dismissed", msg); } catch { /* ignore */ } setDismissed(msg); }}
        className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

function NavItem({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent"
      activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" }}
      activeOptions={{ exact: to === "/dashboard" }}
    >
      {icon} {label}
    </Link>
  );
}

function MobileNavItem({ to, icon, label, exact }: { to: string; icon: React.ReactNode; label: string; exact?: boolean }) {
  return (
    <Link
      to={to}
      className="flex flex-1 flex-col items-center gap-1 py-3 text-muted-foreground transition-colors"
      activeProps={{ className: "text-primary" }}
      activeOptions={{ exact }}
    >
      {icon}
      <span className="text-[10px] font-medium">{label}</span>
    </Link>
  );
}
