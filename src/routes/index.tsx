import { createFileRoute, Link } from "@tanstack/react-router";
import { Video, Radio, Users, BarChart3, MessageSquare, Calendar, ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Streamcast — Run live webinars that convert" },
      { name: "description", content: "A modern webinar platform with live streaming, real-time chat, polls, Q&A, and automated reminders. Built for creators, marketers, and SaaS teams." },
      { property: "og:title", content: "Streamcast — Live webinars done right" },
      { property: "og:description", content: "Live streaming, real-time chat, polls, Q&A, and automated reminders." },
    ],
  }),
  component: Landing,
});

function Landing() {
  return (
    <div className="min-h-screen bg-hero text-foreground">
      <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5">
        <Link to="/" className="flex items-center gap-2">
          <div className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-primary shadow-glow">
            <Video className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="text-lg font-semibold">Streamcast</span>
        </Link>
        <nav className="flex items-center gap-2">
          <Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link>
          <Link to="/login" search={{ mode: "signup" } as any}>
            <Button size="sm" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
              Get started
            </Button>
          </Link>
        </nav>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-24 text-center">
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/50 px-4 py-1.5 text-xs text-muted-foreground backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-live pulse-live" />
          Live · Automated · Hybrid webinars
        </div>
        <h1 className="text-balance text-5xl font-semibold tracking-tight sm:text-6xl md:text-7xl">
          Webinars that feel{" "}
          <span className="bg-gradient-to-r from-blue-400 to-cyan-300 bg-clip-text text-transparent">
              live and effortless</span>
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-muted-foreground">
          Schedule, broadcast, chat, and follow up — all from one studio. Built on low-latency streaming
          with real-time engagement tools your audience can actually feel.
        </p>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link to="/login" search={{ mode: "signup" } as any}>
            <Button size="lg" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
              Create your first webinar <ArrowRight className="ml-1 h-4 w-4" />
            </Button>
          </Link>
          <Link to="/login">
            <Button size="lg" variant="outline">I already have an account</Button>
          </Link>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-24 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <div key={f.title} className="rounded-xl border border-border bg-card p-6 shadow-card">
            <div className="mb-4 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">
              {f.icon}
            </div>
            <h3 className="mb-1 text-base font-semibold">{f.title}</h3>
            <p className="text-sm text-muted-foreground">{f.desc}</p>
          </div>
        ))}
      </section>

      <section className="mx-auto max-w-5xl px-6 pb-24">
        <div className="rounded-2xl border border-border bg-card p-10 shadow-card">
          <h2 className="mb-6 text-2xl font-semibold">Everything you need to run a webinar</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {checklist.map((c) => (
              <li key={c} className="flex items-start gap-2 text-sm text-muted-foreground">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /> {c}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <footer className="border-t border-border py-8 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} Streamcast
      </footer>
    </div>
  );
}

const features = [
  { icon: <Radio className="h-5 w-5" />, title: "Low-latency live", desc: "WebRTC ingest with HLS playback for smooth, large-audience streaming." },
  { icon: <MessageSquare className="h-5 w-5" />, title: "Real-time chat", desc: "Moderated chat, Q&A, and polls update instantly across every device." },
  { icon: <Users className="h-5 w-5" />, title: "Public registration", desc: "Branded signup pages with automatic confirmation and reminder emails." },
  { icon: <Calendar className="h-5 w-5" />, title: "Scheduling & reminders", desc: "24h, 1h, and live reminders go out automatically — no spreadsheet needed." },
  { icon: <Video className="h-5 w-5" />, title: "Recording & replay", desc: "Every session is recorded automatically and available for replay in one click." },
  { icon: <BarChart3 className="h-5 w-5" />, title: "Engagement analytics", desc: "Watch time, attendance, and chat activity — all in one dashboard." },
];

const checklist = [
  "Branded registration page per webinar",
  "Real-time chat with moderation",
  "Polls, Q&A, and timed offers",
  "Auto-recording and replay link",
  "Email reminders at 24h, 1h, and live",
  "Multi-presenter support (up to 6)",
  "Attendance and watch-time analytics",
  "Hosted on a secure, scalable backend",
];
