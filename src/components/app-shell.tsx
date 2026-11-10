import { Link, Outlet, useNavigate, useLocation } from "@tanstack/react-router";
import { LayoutDashboard, Plus, LogOut, Mail, PanelLeftClose, PanelLeftOpen, ShieldCheck, CreditCard, X, Info, AlertTriangle, CheckCircle2, Bell, UserPlus, CreditCard as CreditCardIcon, Users, Megaphone, LifeBuoy, Newspaper, SquarePen } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useAppConfig } from "@/hooks/use-app-config";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Logo, LogoMark } from "@/components/brand-logo";
import { WhatsAppGate } from "@/components/whatsapp-gate";

export function AppShell() {
  const { user, loading } = useAuth();
  const { isAdmin, isSupport } = useIsAdmin();
  const navigate = useNavigate();
  const location = useLocation();
  // Read after mount so the server render and the first client render agree.
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem("convo_sidebar_collapsed") === "1"); } catch { /* ignore */ }
  }, []);
  // A collapsed sidebar opens over the page while the mouse is on it. Short
  // delays stop it flickering when the pointer just passes across.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const peekIn = () => { clearTimeout(peekTimer.current); peekTimer.current = setTimeout(() => setPeek(true), 120); };
  const peekOut = () => { clearTimeout(peekTimer.current); peekTimer.current = setTimeout(() => setPeek(false), 200); };
  useEffect(() => () => clearTimeout(peekTimer.current), []);
  const wide = !collapsed || peek;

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

  function toggleCollapsed() {
    setPeek(false);
    setCollapsed((c) => {
      try { localStorage.setItem("convo_sidebar_collapsed", c ? "0" : "1"); } catch { /* ignore */ }
      return !c;
    });
  }

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/login" });
  }

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop sidebar: full, or collapsed to icons (remembered per browser).
          The outer slot holds the layout width; a collapsed sidebar opens over
          the page on hover without pushing the content. */}
      <div className={`sticky top-0 z-40 hidden h-screen shrink-0 transition-[width] duration-200 md:block ${collapsed ? "w-[68px]" : "w-60"}`}>
      <aside
        onMouseEnter={collapsed ? peekIn : undefined}
        onMouseLeave={collapsed ? peekOut : undefined}
        className={`absolute inset-y-0 left-0 z-50 flex flex-col overflow-hidden border-r border-sidebar-border bg-sidebar transition-[width,box-shadow] duration-200 ${wide ? "w-60 p-4" : "w-[68px] p-3"} ${collapsed && peek ? "shadow-2xl shadow-black/60" : ""}`}
      >
        <div className={`mb-8 flex items-center ${wide ? "justify-between px-2" : "flex-col gap-3"}`}>
          <Link to="/" className="flex items-center gap-2" aria-label="Convo home">
            {wide ? <Logo size={28} /> : <LogoMark size={30} />}
          </Link>
          <NotificationCenter />
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          <NavItem collapsed={!wide} to="/dashboard" icon={<LayoutDashboard className="h-4 w-4" />} label="Webinars" />
          <NavItem collapsed={!wide} to="/dashboard/new" icon={<Plus className="h-4 w-4" />} label="New webinar" />
          <NavItem collapsed={!wide} to="/dashboard/emails" icon={<Mail className="h-4 w-4" />} label="Email log" />
          <NavItem collapsed={!wide} to="/dashboard/billing" icon={<CreditCard className="h-4 w-4" />} label="Billing" />
          <NavItem collapsed={!wide} to="/dashboard/contact" icon={<LifeBuoy className="h-4 w-4" />} label="Contact us" />
          <NavItem collapsed={!wide} to="/blog" icon={<Newspaper className="h-4 w-4" />} label="Blog" />
          {(isAdmin || isSupport) && <NavItem collapsed={!wide} to="/dashboard/admin" icon={<ShieldCheck className="h-4 w-4" />} label={isAdmin ? "Admin" : "Support"} />}
          {isAdmin && <NavItem collapsed={!wide} to="/dashboard/blog" icon={<SquarePen className="h-4 w-4" />} label="Manage blog" />}
        </nav>
        <div className="flex flex-col gap-1">
          <Button
            variant="ghost"
            className={`gap-2 whitespace-nowrap text-muted-foreground ${wide ? "justify-start" : "justify-center px-0"}`}
            onClick={toggleCollapsed}
            title={collapsed ? "Keep the sidebar open" : "Collapse sidebar"}
            aria-label={collapsed ? "Keep the sidebar open" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            {wide && (collapsed ? " Keep open" : " Collapse")}
          </Button>
          <Button
            variant="ghost"
            className={`gap-2 whitespace-nowrap text-muted-foreground ${wide ? "justify-start" : "justify-center px-0"}`}
            onClick={signOut}
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />{wide && " Sign out"}
          </Button>
        </div>
      </aside>
      </div>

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
      <main className="min-w-0 flex-1 overflow-x-hidden pt-14 pb-20 font-display md:pt-0 md:pb-0">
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
        {(isAdmin || isSupport) && <MobileNavItem to="/dashboard/admin" icon={<ShieldCheck className="h-5 w-5" />} label={isAdmin ? "Admin" : "Support"} />}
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

function NavItem({ to, icon, label, collapsed }: { to: string; icon: React.ReactNode; label: string; collapsed?: boolean }) {
  return (
    <Link
      to={to}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={`flex items-center gap-2 whitespace-nowrap rounded-md py-2 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-accent ${collapsed ? "justify-center px-0" : "px-3"}`}
      activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground font-medium" }}
      activeOptions={{ exact: to === "/dashboard" }}
    >
      {icon}{!collapsed && ` ${label}`}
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
