import { createFileRoute } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Instagram, Mail, MessageCircle, Copy, Check, ExternalLink } from "lucide-react";
import { useAppConfig } from "@/hooks/use-app-config";
import { toast } from "sonner";

export const Route = createFileRoute("/_app/dashboard/contact")({
  head: () => ({ meta: [{ title: "Contact us — Convo" }] }),
  component: ContactPage,
});

// Nigerian numbers are often written 0803…; wa.me needs the full
// international form without "+" or spaces (2348031234567).
function whatsappDigits(raw: string) {
  const d = raw.replace(/\D/g, "");
  if (!d) return "";
  if (d.startsWith("0") && d.length === 11) return `234${d.slice(1)}`;
  return d;
}

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12.53.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
    </svg>
  );
}

function XIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24H16.17l-5.21-6.82-5.97 6.82H1.68l7.73-8.84L1.25 2.25H8.08l4.71 6.23zm-1.16 17.52h1.83L7.08 4.13H5.12z" />
    </svg>
  );
}

type Channel = {
  key: string;
  name: string;
  handle: string;
  href: string;
  icon: ReactNode;
  tint: string;
  note: string;
  copy?: string;
};

function ContactPage() {
  const cfg = useAppConfig();
  const [copied, setCopied] = useState<string | null>(null);

  const wa = whatsappDigits(cfg.contact_whatsapp);
  const channels: Channel[] = [
    wa && {
      key: "whatsapp", name: "WhatsApp", handle: `+${wa}`,
      href: `https://wa.me/${wa}?text=${encodeURIComponent("Hi Convo, I need help with ")}`,
      icon: <MessageCircle className="h-5 w-5" />, tint: "bg-emerald-500/15 text-emerald-400",
      note: "Fastest way to reach us. Send a message any time.", copy: `+${wa}`,
    },
    cfg.contact_instagram && {
      key: "instagram", name: "Instagram", handle: `@${cfg.contact_instagram}`,
      href: `https://instagram.com/${cfg.contact_instagram}`,
      icon: <Instagram className="h-5 w-5" />, tint: "bg-pink-500/15 text-pink-400",
      note: "Tutorials, demos and updates. DMs open.",
    },
    cfg.contact_tiktok && {
      key: "tiktok", name: "TikTok", handle: `@${cfg.contact_tiktok}`,
      href: `https://www.tiktok.com/@${cfg.contact_tiktok}`,
      icon: <TikTokIcon className="h-5 w-5" />, tint: "bg-foreground/10 text-foreground",
      note: "Short videos on running automated webinars.",
    },
    cfg.contact_x && {
      key: "x", name: "X", handle: `@${cfg.contact_x}`,
      href: `https://x.com/${cfg.contact_x}`,
      icon: <XIcon className="h-4 w-4" />, tint: "bg-foreground/10 text-foreground",
      note: "Product updates and announcements.",
    },
    cfg.contact_email && {
      key: "email", name: "Email", handle: cfg.contact_email,
      href: `mailto:${cfg.contact_email}`,
      icon: <Mail className="h-5 w-5" />, tint: "bg-primary/15 text-primary",
      note: "For billing questions and anything detailed. We reply within a day.", copy: cfg.contact_email,
    },
  ].filter(Boolean) as Channel[];

  async function copy(c: Channel) {
    if (!c.copy) return;
    try {
      await navigator.clipboard.writeText(c.copy);
      setCopied(c.key);
      toast.success(`${c.name} copied`);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      toast.error("Couldn't copy. Select the text instead.");
    }
  }

  return (
    <div className="mx-auto max-w-3xl p-6 md:p-10">
      <h1 className="text-3xl font-semibold tracking-tight">Contact us</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Questions about a webinar, billing or anything else? Reach the Convo team on any of these.
      </p>

      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        {channels.map((c) => (
          <div key={c.key} className="flex flex-col rounded-xl border border-border bg-card p-5 shadow-card">
            <div className="flex items-center gap-3">
              <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-lg ${c.tint}`}>{c.icon}</span>
              <div className="min-w-0">
                <div className="font-semibold">{c.name}</div>
                <div className="truncate text-sm text-muted-foreground">{c.handle}</div>
              </div>
            </div>
            <p className="mt-3 flex-1 text-sm text-muted-foreground">{c.note}</p>
            <div className="mt-4 flex gap-2">
              <a
                href={c.href}
                target={c.key === "email" ? undefined : "_blank"}
                rel="noreferrer"
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-gradient-primary px-3 text-sm font-medium text-primary-foreground shadow-glow hover:opacity-90"
              >
                {c.key === "whatsapp" ? "Chat on WhatsApp" : c.key === "email" ? "Send an email" : `Open ${c.name}`}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              {c.copy && (
                <button
                  type="button"
                  onClick={() => copy(c)}
                  className="inline-flex h-9 items-center justify-center rounded-md border border-border px-3 text-muted-foreground hover:text-foreground"
                  aria-label={`Copy ${c.name}`}
                >
                  {copied === c.key ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {channels.length === 0 && (
        <p className="mt-8 text-sm text-muted-foreground">Contact details are being set up. Check back soon.</p>
      )}
    </div>
  );
}
