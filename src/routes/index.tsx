import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import {
  ArrowRight, Check, Upload, CalendarClock, Link2, Timer, Mail, CreditCard, FileDown, MessageSquare,
  Smartphone, Film, Code2, Download, Radio, Zap, PlugZap, Globe, ChevronDown, Landmark,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand-logo";
import { useAppConfig, formatNaira } from "@/hooks/use-app-config";
import { useConvoPixel } from "@/hooks/use-convo-pixel";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Convo — Automated webinars that feel live" },
      { name: "description", content: "Record your webinar once. Convo presents it on your schedule with a countdown, reminder emails and a Pay Now button, priced in Naira." },
      { property: "og:title", content: "Convo: automated webinars that feel live" },
      { property: "og:description", content: "Record once. Present every night. Priced in Naira." },
    ],
  }),
  component: Landing,
});

const signup = { mode: "signup" } as any;

function Landing() {
  useConvoPixel();
  return (
    <div className="min-h-screen bg-hero text-foreground">
      <Header />
      <Hero />
      <Pains />
      <HowItWorks />
      <Features />
      <YourPart />
      <Pricing />
      <Faq />
      <FinalCta />
      <Footer />
    </div>
  );
}

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <Link to="/" aria-label="Convo home"><Logo size={26} /></Link>
        <nav className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <a href="#how" className="hover:text-foreground">How it works</a>
          <a href="#features" className="hover:text-foreground">Features</a>
          <a href="#pricing" className="hover:text-foreground">Pricing</a>
          <a href="#faq" className="hover:text-foreground">FAQ</a>
        </nav>
        <div className="flex items-center gap-2">
          <Link to="/login"><Button variant="ghost" size="sm">Sign in</Button></Link>
          <Link to="/login" search={signup}>
            <Button size="sm" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">Start free</Button>
          </Link>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:pt-24">
      <div>
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border bg-card/50 px-4 py-1.5 text-xs text-muted-foreground backdrop-blur">
          <span className="h-1.5 w-1.5 rounded-full bg-live pulse-live" />
          Automated webinars, built in Nigeria
        </div>
        <h1 className="text-balance text-5xl font-semibold tracking-tight sm:text-6xl">
          Record once.{" "}
          <span className="bg-gradient-to-r from-blue-400 to-cyan-300 bg-clip-text text-transparent">Present every night.</span>
        </h1>
        <p className="mt-6 max-w-xl text-lg text-muted-foreground">
          Convo replays your best webinar on a schedule, so every session feels like an event: a countdown, a LIVE badge,
          reminder emails, and a Pay Now button at the minute you pitch. Priced in Naira. No dollar card.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link to="/login" search={signup}>
            <Button size="lg" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
              Start free <ArrowRight className="ml-1 h-4 w-4" />
            </Button>
          </Link>
          <a href="#how"><Button size="lg" variant="outline">See how it works</Button></a>
        </div>
        <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
          <li className="flex items-center gap-1.5"><Check className="h-4 w-4 text-success" /> Free plan, no card to sign up</li>
          <li className="flex items-center gap-1.5"><Check className="h-4 w-4 text-success" /> Pay by card or bank transfer</li>
        </ul>
      </div>
      <SessionTimeline />
    </section>
  );
}

// Illustration of one scheduled showing, minute by minute. Describes what the
// product does; it is not a screenshot.
function SessionTimeline() {
  const steps = [
    { t: "7:45pm", icon: <Mail className="h-4 w-4" />, title: "Reminder email goes out", sub: "Registrants get their join link" },
    { t: "7:59pm", icon: <Timer className="h-4 w-4" />, title: "Countdown on the room page", sub: "Starts in 00:59" },
    { t: "8:00pm", icon: <span className="rounded bg-live px-1.5 py-0.5 text-[10px] font-bold text-white">LIVE</span>, title: "Your recording starts", sub: "Everyone sees the same moment" },
    { t: "8:12pm", icon: <FileDown className="h-4 w-4" />, title: "Handout unlocks", sub: "Your worksheet, on cue" },
    { t: "8:20pm", icon: <CreditCard className="h-4 w-4" />, title: "Pay Now button appears", sub: "Right when you reach the offer" },
  ];
  return (
    <div className="relative rounded-2xl border border-border bg-card/80 p-6 shadow-card backdrop-blur">
      <div className="mb-5 flex items-center justify-between">
        <div className="text-sm font-semibold">Tonight's showing</div>
        <div className="text-xs text-muted-foreground">Runs daily · you're offline</div>
      </div>
      <ol className="relative space-y-5 before:absolute before:bottom-2 before:left-[4.35rem] before:top-2 before:w-px before:bg-border">
        {steps.map((s) => (
          <li key={s.t} className="relative grid grid-cols-[3.5rem_1.75rem_1fr] items-center gap-3">
            <span className="text-right text-xs tabular-nums text-muted-foreground">{s.t}</span>
            <span className="z-10 grid h-7 w-7 place-items-center rounded-full bg-muted text-primary ring-4 ring-card">{s.icon}</span>
            <div>
              <div className="text-sm font-medium">{s.title}</div>
              <div className="text-xs text-muted-foreground">{s.sub}</div>
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-6 rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
        Tomorrow at 8:00pm it runs again, for a new audience. You recorded it once.
      </div>
    </div>
  );
}

function Pains() {
  const pains = [
    { icon: <Radio className="h-5 w-5" />, title: "The same class, every Sunday", desc: "You teach the same thing week after week, and the one week you can't make it, the sales stop." },
    { icon: <PlugZap className="h-5 w-5" />, title: "7:58pm and NEPA takes light", desc: "Power, data or network fails right before you go live, and a room full of people waits." },
    { icon: <Globe className="h-5 w-5" />, title: "Buyers in other time zones", desc: "Your audience in London, Houston or Nairobi can't make 8pm Lagos time. Run extra showings for them." },
  ];
  return (
    <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
      <h2 className="max-w-2xl text-balance text-3xl font-semibold tracking-tight">Stop going live every week</h2>
      <p className="mt-3 max-w-2xl text-muted-foreground">Your webinar already works. Convo lets it keep working without you standing in front of the camera each time.</p>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {pains.map((p) => (
          <div key={p.title} className="rounded-xl border border-border bg-card p-6 shadow-card">
            <div className="mb-4 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">{p.icon}</div>
            <h3 className="font-semibold">{p.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{p.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { icon: <Upload className="h-5 w-5" />, title: "Add your video", desc: "Upload your recording or paste a YouTube link. A phone recording is fine." },
    { icon: <CalendarClock className="h-5 w-5" />, title: "Pick your schedule", desc: "Daily, several times a day, or weekly. Reminder emails go out on their own." },
    { icon: <Link2 className="h-5 w-5" />, title: "Share one link", desc: "Your registration page collects names, emails and WhatsApp numbers. Post it on your status, bio or ads." },
  ];
  return (
    <section id="how" className="scroll-mt-20 border-y border-border/60 bg-card/30 py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">How Convo works</h2>
        <p className="mt-3 max-w-2xl text-muted-foreground">Three steps, set up once.</p>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className="relative rounded-xl border border-border bg-card p-6 shadow-card">
              <div className="mb-4 flex items-center gap-3">
                <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-primary text-sm font-bold text-primary-foreground">{i + 1}</span>
                <span className="text-primary">{s.icon}</span>
              </div>
              <h3 className="font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{s.desc}</p>
            </li>
          ))}
        </ol>
        <p className="mt-8 text-sm text-muted-foreground">
          Then it runs on time: countdown, LIVE badge, handouts and your Pay Now button, at the minutes you set.
        </p>
      </div>
    </section>
  );
}

function Features() {
  const features = [
    { icon: <Timer className="h-5 w-5" />, title: "Countdown and LIVE badge", desc: "Each showing opens with a countdown and runs as a scheduled event, so it feels like an occasion, not a replay." },
    { icon: <CreditCard className="h-5 w-5" />, title: "Pay Now at your minute", desc: "Choose the minute your offer starts. The button appears right then and links to any checkout, including Selar." },
    { icon: <MessageSquare className="h-5 w-5" />, title: "AI chat timed to your video", desc: "Chat messages generated from what you say in the video, so the room isn't silent. Pro." },
    { icon: <Mail className="h-5 w-5" />, title: "Reminders and follow-ups", desc: "Confirmation, reminder and follow-up email sequences that send themselves." },
    { icon: <FileDown className="h-5 w-5" />, title: "Timed handouts", desc: "Attach slides, PDFs or worksheets that unlock at the minute you choose." },
    { icon: <Smartphone className="h-5 w-5" />, title: "WhatsApp number capture", desc: "Registration pages can ask for a phone number, so you can follow up where your buyers actually reply." },
    { icon: <Code2 className="h-5 w-5" />, title: "Embeddable signup form", desc: "Put your registration form on your website or sales page, styled to match." },
    { icon: <Film className="h-5 w-5" />, title: "Replays", desc: "Registrants who missed the showing get a replay link." },
    { icon: <Download className="h-5 w-5" />, title: "Export your list", desc: "Download every registrant as a CSV. Your audience stays yours. Pro." },
  ];
  return (
    <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20 sm:px-6">
      <h2 className="text-3xl font-semibold tracking-tight">Everything the showing needs</h2>
      <p className="mt-3 max-w-2xl text-muted-foreground">Built for affiliate marketers, digital-product sellers, course creators and coaches.</p>
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((f) => (
          <div key={f.title} className="rounded-xl border border-border bg-card p-6 shadow-card">
            <div className="mb-4 grid h-10 w-10 place-items-center rounded-lg bg-primary/10 text-primary">{f.icon}</div>
            <h3 className="font-semibold">{f.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{f.desc}</p>
          </div>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        Need to go live for real? Convo runs live webinars too, with real-time chat, on the free plan.
      </p>
    </section>
  );
}

function YourPart() {
  const you = ["Record a webinar worth watching", "Make a real, clear offer", "Send people to your registration link"];
  const convo = ["Presents it on your schedule", "Sends the reminders and follow-ups", "Shows your Pay Now button on time"];
  return (
    <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
      <div className="rounded-2xl border border-border bg-card p-8 shadow-card md:p-10">
        <h2 className="text-2xl font-semibold tracking-tight">What Convo does, and what you still do</h2>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Convo handles the showing up. It can't fix a weak offer or send traffic for you, and we won't promise you income.
        </p>
        <div className="mt-8 grid gap-6 md:grid-cols-2">
          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-widest text-muted-foreground">You do</div>
            <ul className="space-y-3">
              {you.map((t) => <li key={t} className="flex gap-2 text-sm"><Check className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />{t}</li>)}
            </ul>
          </div>
          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-widest text-primary">Convo does</div>
            <ul className="space-y-3">
              {convo.map((t) => <li key={t} className="flex gap-2 text-sm font-medium"><Zap className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t}</li>)}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  const config = useAppConfig();
  const [annual, setAnnual] = useState(false);
  const monthly = config.pro_price_naira;
  return (
    <section id="pricing" className="scroll-mt-20 border-y border-border/60 bg-card/30 py-20">
      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">Pricing in Naira</h2>
        <p className="mt-3 max-w-2xl text-muted-foreground">Start free. Upgrade when you want your webinar running on a schedule.</p>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-7 shadow-card">
            <h3 className="text-lg font-semibold">Free</h3>
            <p className="mt-2 text-4xl font-bold">₦0</p>
            <p className="mt-1 text-sm text-muted-foreground">No card needed</p>
            <ul className="mt-6 space-y-2.5 text-sm">
              {["Unlimited live webinars", "Real-time chat", "Branded registration pages", "Reminder emails", "Recordings kept for 7 days"].map((t) => (
                <li key={t} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" />{t}</li>
              ))}
            </ul>
            <Link to="/login" search={signup} className="mt-7 block">
              <Button variant="outline" className="w-full">Start free</Button>
            </Link>
          </div>

          <div className="relative rounded-2xl border border-primary bg-card p-7 shadow-glow">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">Pro</h3>
              <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-500">Founding price</span>
            </div>
            <div className="mt-3 inline-flex rounded-lg border border-border p-0.5 text-xs" role="group" aria-label="Billing period">
              <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)} className={`rounded-md px-3 py-1 ${!annual ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Monthly</button>
              <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)} className={`rounded-md px-3 py-1 ${annual ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}>Yearly · 2 months free</button>
            </div>
            <p className="mt-3 text-4xl font-bold tabular-nums">
              {formatNaira(annual ? monthly * 10 : monthly)}
              <span className="text-base font-normal text-muted-foreground">{annual ? "/year" : "/month"}</span>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {annual ? `Save ${formatNaira(monthly * 2)} a year` : `or ${formatNaira(monthly * 10)}/year, two months free`}
            </p>
            <ul className="mt-6 space-y-2.5 text-sm">
              {["Everything in Free", "Automated webinars on a recurring schedule", "AI chat timed to your video", "Export registrants to CSV", "Recordings kept indefinitely"].map((t) => (
                <li key={t} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t}</li>
              ))}
            </ul>
            <Link to="/login" search={signup} className="mt-7 block">
              <Button className="w-full bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">Start free, upgrade anytime</Button>
            </Link>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <div className="flex gap-3 rounded-xl border border-border bg-card/60 p-4 text-sm">
            <CreditCard className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div><div className="font-medium">Pay by card</div><div className="text-muted-foreground">Naira card through Paystack. Renews automatically; cancel anytime from Billing.</div></div>
          </div>
          <div className="flex gap-3 rounded-xl border border-border bg-card/60 p-4 text-sm">
            <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div><div className="font-medium">Pay by bank transfer</div><div className="text-muted-foreground">Transfer or USSD, paid once. No auto-debit; we remind you before it ends.</div></div>
          </div>
        </div>
      </div>
    </section>
  );
}

function Faq() {
  const faqs = [
    { q: "Is it actually live?", a: "No, and we don't pretend it is. Convo presents your recording at the times you schedule, like a TV premiere: everyone joins at the same moment and watches together. We recommend telling your audience it's a scheduled showing of your class." },
    { q: "Do I need a dollar card?", a: "No. Everything is priced in Naira and paid through Paystack, by Naira card or by bank transfer." },
    { q: "What can I do on the free plan?", a: "Run unlimited live webinars with chat and branded registration pages. Automated webinars that run on a schedule are part of Pro." },
    { q: "Does it work with Selar or my own checkout?", a: "Yes. The Pay Now button links to any checkout URL, including Selar, Paystack payment pages or your own site." },
    { q: "How does the AI chat work?", a: "Convo reads your video's transcript and generates chat messages timed to what you're saying, so the room doesn't feel empty. You can clear them and generate a new set anytime. It's a Pro feature." },
    { q: "I don't have a webinar recorded yet.", a: "Record one on your phone. A clear 30-minute class with a simple offer at the end is enough to start. Upload it or paste a YouTube link." },
    { q: "Can I cancel?", a: "Yes. Card subscriptions can be cancelled anytime from Billing and stay active until the end of the period. Bank-transfer payments never auto-debit." },
  ];
  return (
    <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-20 sm:px-6">
      <h2 className="text-3xl font-semibold tracking-tight">Questions</h2>
      <div className="mt-8 divide-y divide-border rounded-2xl border border-border bg-card">
        {faqs.map((f) => (
          <details key={f.q} className="group px-6 py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium [&::-webkit-details-marker]:hidden">
              {f.q}
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
            <p className="mt-3 text-sm text-muted-foreground">{f.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
      <div className="rounded-2xl border border-border bg-card p-10 text-center shadow-card">
        <h2 className="text-balance text-3xl font-semibold tracking-tight">Your best webinar, running every night</h2>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">Set it up once this week. Start free, no card needed.</p>
        <Link to="/login" search={signup} className="mt-8 inline-block">
          <Button size="lg" className="bg-gradient-primary text-primary-foreground shadow-glow hover:opacity-90">
            Start free <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-border py-10">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-sm text-muted-foreground sm:flex-row sm:px-6">
        <div className="flex items-center gap-3">
          <Logo size={20} />
          <span>· Built in Nigeria</span>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span>hello@everconvo.com</span>
          <span>© {new Date().getFullYear()} Convo</span>
        </div>
      </div>
    </footer>
  );
}
