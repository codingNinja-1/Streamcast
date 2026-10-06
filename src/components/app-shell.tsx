import { Link, Outlet, useNavigate, useLocation } from "@tanstack/react-router";
import { LayoutDashboard, Plus, LogOut, Mail, ShieldCheck, CreditCard, X, Info, AlertTriangle, CheckCircle2, Bell, UserPlus, CreditCard as CreditCardIcon, Users, Megaphone, LifeBuoy, Newspaper, SquarePen } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useAppConfig } from "@/hooks/use-app-config";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand-logo";
import { WhatsAppGate } from "@/components/whatsapp-gate";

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
        <div className="mb-8 flex items-center justify-between px-2">
          <Link to="/" className="flex items-center gap-2">
            <Logo size={28} />
          </Link>
          <NotificationCenter />
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          <NavItem to="/dashboard" icon={<LayoutDashboard className="h-4 w-4" />} label="Webinars" />
          <NavItem to="/dashboard/new" icon={<Plus className="h-4 w-4" />} label="New webinar" />
          <NavItem to="/dashboard/emails" icon={<Mail className="h-4 w-4" />} label="Email log" />
          <NavItem to="/dashboard/billing" icon={<CreditCard className="h-4 w-4" />} label="Billing" />
          <NavItem to="/dashboard/contact" icon={<LifeBuoy className="h-4 w-4" />} label="Contact us" />
          <NavItem to="/blog" icon={<Newspaper className="h-4 w-4" />} label="Blog" />
          {isAdmin && <NavItem to="/dashboard/admin" icon={<ShieldCheck className="h-4 w-4" />} label="Admin" />}
          {isAdmin && <NavItem to="/dashboard/blog" icon={<SquarePen className="h-4 w-4" />} label="Manage blog" />}
        </nav>
        <Button variant="ghost" className="justify-start gap-2 text-muted-foreground" onClick={signOut}>
          <LogOut className="h-4 w-4" /> Sign out
        </Button>
      </aside>

      {/* Mobile top header */}
      <div className="fixed inset-x-0 top-0 z-40 flex items-center justify-between border-b border-border bg-background/95 px-4 py-3 backdrop-blur md:hidden">
        <Link to="/" className="flex items-center gap-2">
          <Logo size={24} />
        </Link>
        <div className="flex items-center gap-1">
          <Link to="/blog" aria-label="Blog" className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
            <Newspaper className="h-4 w-4" />
          </Link>
          <NotificationCenter />
          <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={signOut}>
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Page content — padded for mobile header + bottom nav */}
      <main className="flex-1 overflow-x-hidden pt-14 pb-20 md:pt-0 md:pb-0">
        <BroadcastBanner />
        <Outlet />
      </main>
      <WhatsAppGate onSignOut={signOut} />

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border bg-background/95 backdrop-blur md:hidden">
        <MobileNavItem to="/dashboard" icon={<LayoutDashboard className="h-5 w-5" />} label="Webinars" exact />
        <MobileNavItem to="/dashboard/new" icon={<Plus className="h-5 w-5" />} label="New" />
        <MobileNavItem to="/dashboard/emails" icon={<Mail className="h-5 w-5" />} label="Emails" />
        <MobileNavItem to="/dashboard/billing" icon={<CreditCard className="h-5 w-5" />} label="Billing" />
        <MobileNavItem to="/dashboard/contact" icon={<LifeBuoy className="h-5 w-5" />} label="Contact" />
        {isAdmin && <MobileNavItem to="/dashboard/admin" icon={<ShieldCheck className="h-5 w-5" />} label="Admin" />}
      </nav>
    </div>
  );
}

type Notification = { id: string; type: string; title: string; body: string | null; created_at: string; read: boolean };

function timeAgo(iso: string) {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// Notification centre: a bell with an unread badge and a dropdown of the
// current user's notifications — new registrations on their webinars, their
// payments, broadcasts, plus (for admins) signups and platform payments.
function NotificationCenter() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data } = useQuery({
    queryKey: ["my-notifications", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_notifications" as any);
      if (error) throw error;
      return (data ?? []) as unknown as Notification[];
    },
    refetchInterval: 60_000,
  });

  if (!user) return null;
  const items = data ?? [];
  const unread = items.filter((i) => !i.read).length;

  async function markAllRead() {
    await supabase.rpc("mark_notifications_read" as any, { _ids: null });
    qc.invalidateQueries({ queryKey: ["my-notifications"] });
  }

  return (
    <>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="Notifications"
        className="relative grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed right-3 top-14 z-50 max-h-[70vh] w-80 overflow-hidden rounded-xl border border-border bg-card shadow-xl md:right-4 md:top-16">
            <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
              <span className="text-sm font-semibold">Notifications</span>
              {unread > 0 && (
                <button onClick={markAllRead} className="text-xs text-primary hover:underline">Mark all read</button>
              )}
            </div>
            <div className="max-h-[60vh] overflow-y-auto">
              {items.length === 0 ? (
                <p className="p-6 text-center text-sm text-muted-foreground">No notifications yet.</p>
              ) : (
                items.map((n) => {
                  const Icon = n.type === "new_user" ? UserPlus
                    : n.type === "payment" ? CreditCardIcon
                    : n.type === "registration" ? Users
                    : n.type === "broadcast" ? Megaphone
                    : Info;
                  const tint = n.type === "payment" ? "bg-emerald-500/15 text-emerald-500"
                    : n.type === "broadcast" ? "bg-amber-500/15 text-amber-500"
                    : "bg-primary/15 text-primary";
                  return (
                    <div key={n.id} className={`flex gap-2.5 border-b border-border/50 px-4 py-3 ${n.read ? "" : "bg-primary/5"}`}>
                      <div className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${tint}`}>
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium">{n.title}</span>
                          {!n.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />}
                        </div>
                        {n.body && <p className="mt-0.5 break-words text-xs text-muted-foreground">{n.body}</p>}
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{timeAgo(n.created_at)}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </>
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
