import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import {
  ArrowRight, Check, Upload, CalendarClock, Link2, Timer, Mail, CreditCard, FileDown,
  Smartphone, Film, Code2, Download, Radio, PlugZap, Globe, ChevronDown, Landmark, Lock,
} from "lucide-react";
import { useAppConfig, formatNaira } from "@/hooks/use-app-config";
import { useConvoPixel } from "@/hooks/use-convo-pixel";
import { SiteHeader, SiteFooter } from "@/components/site-chrome";
import { LogoMark } from "@/components/brand-logo";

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

// Shared looks for the landing page (navy + blue→cyan brand).
const sec = "px-4 sm:px-8";
const wrap = "mx-auto max-w-[1200px]";
const card = "rounded-[20px] border border-[#1F2638] bg-[#121929]";
const inset = "rounded-[14px] border border-[#1E2740] bg-[#0C1222]";
const eyebrow = "mb-3.5 text-[13px] font-bold uppercase tracking-[0.12em] text-[#7DB8FF]";
const h2 = "text-[clamp(32px,4vw,48px)] font-extrabold leading-[1.08] tracking-[-0.03em]";
const gradText = "bg-gradient-to-r from-[#60A5FA] to-[#67E8F9] bg-clip-text text-transparent";
const gradBtn = "inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-br from-[#3B9BFF] to-[#22D3EE] font-bold text-[#0A0E1A] transition-opacity hover:opacity-90";
const iconTile = "grid h-10 w-10 place-items-center rounded-xl bg-[#3B9BFF]/12 text-[#7DB8FF]";
const proPill = "rounded-full bg-[#3B9BFF]/14 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[#9CCBFF]";

function Landing() {
  useConvoPixel();
  return (
    <div className="min-h-screen bg-[#0A0E1A] text-[#F3F6FB] antialiased">
      <SiteHeader />
      <Hero />
      <SessionTimeline />
      <Pains />
      <HowItWorks />
      <Features />
      <YourPart />
      <Pricing />
      <Faq />
      <FinalCta />
      <SiteFooter />
    </div>
  );
}

function Hero() {
  return (
    <section className={`${sec} bg-[radial-gradient(720px_520px_at_80%_18%,rgba(59,155,255,.22),transparent_70%),radial-gradient(560px_420px_at_0%_100%,rgba(34,211,238,.10),transparent_70%)] pb-[72px] pt-12 sm:pt-[88px]`}>
      <div className={`${wrap} grid items-center gap-12 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,0.98fr)] lg:gap-14`}>
        <div>
          <div className="mb-7 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-[#263048] bg-[#131A2B]/70 px-3.5 py-1.5 text-[13px] text-[#B4BDCE]">
              <span className="h-[7px] w-[7px] rounded-full bg-[#EF4444] shadow-[0_0_0_4px_rgba(239,68,68,.18)] pulse-live" />
              Automated webinars, built in Nigeria
            </span>
            <Link
              to="/blog"
              className="group inline-flex items-center gap-1.5 rounded-full border border-[#3B9BFF]/45 bg-[#3B9BFF]/12 px-3.5 py-1.5 text-[13px] font-semibold text-[#9CCBFF] transition-colors hover:bg-[#3B9BFF]/20"
            >
              What's new on the blog <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
          <h1 className="text-balance text-[clamp(44px,6.2vw,80px)] font-extrabold leading-none tracking-[-0.035em]">
            Record once. <span className={gradText}>Present every night.</span>
          </h1>
          <p className="mt-7 max-w-[560px] text-[19px] leading-relaxed text-[#9AA6BC]">
            Convo replays your best webinar on a schedule, so every session feels like an event: a countdown, a LIVE badge,
            reminder emails, and a Pay Now button at the minute you pitch. Priced in Naira. No dollar card.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link to="/login" search={signup} className={`${gradBtn} min-h-[52px] px-6 text-base shadow-[0_12px_40px_-12px_rgba(59,155,255,.7)]`}>
              Start free <ArrowRight className="h-[18px] w-[18px]" />
            </Link>
            <a href="#how" className="inline-flex min-h-[52px] items-center rounded-xl border border-[#2A3349] px-[22px] text-base font-semibold transition-colors hover:bg-white/5">
              See how it works
            </a>
          </div>
          <ul className="mt-6 flex flex-wrap gap-x-[22px] gap-y-2.5 text-sm text-[#9AA6BC]">
            <li className="flex items-center gap-[7px]"><Check className="h-4 w-4 text-[#4ADE80]" strokeWidth={2.4} /> Free plan, no card to sign up</li>
            <li className="flex items-center gap-[7px]"><Check className="h-4 w-4 text-[#4ADE80]" strokeWidth={2.4} /> Pay by card or bank transfer</li>
          </ul>
        </div>
        <RoomIllustration />
      </div>
    </section>
  );
}

// What a viewer sees during a showing. Illustration, not a screenshot.
function RoomIllustration() {
  const chat = [
    { i: "CO", name: "Chinedu O.", msg: "Good evening from Enugu", c: "bg-amber-500/20 text-amber-400" },
    { i: "AB", name: "Aisha B.", msg: "This part about pricing is gold", c: "bg-emerald-500/20 text-emerald-400" },
    { i: "KA", name: "Kwame A.", msg: "Watching from Accra, very clear", c: "bg-violet-500/20 text-violet-300" },
  ];
  return (
    <div
      role="img"
      aria-label="Illustration of a Convo webinar room during a scheduled showing: the recording plays with a LIVE badge, chat messages appear, a worksheet unlocks and a Pay Now button shows."
      className="rounded-[22px] border border-[#222B40] bg-gradient-to-b from-[#151C2E] to-[#10162A] p-3.5 shadow-[0_40px_100px_-30px_rgba(0,0,0,.7),0_0_90px_-30px_rgba(59,155,255,.55)]"
    >
      <div className="flex items-center justify-between px-1.5 pb-3.5 pt-1.5">
        <div className="text-sm font-semibold">Tonight's showing</div>
        <div className="flex items-center gap-2 text-[13px] tabular-nums text-[#9AA6BC]">
          <span className="rounded-md bg-[#EF4444] px-[7px] py-[3px] text-[11px] font-extrabold tracking-[0.06em] text-white">LIVE</span>12:40
        </div>
      </div>
      <div className="relative aspect-video overflow-hidden rounded-[14px] border border-[#1E2740] bg-[radial-gradient(420px_260px_at_30%_30%,rgba(59,155,255,.30),transparent_70%),radial-gradient(360px_240px_at_85%_90%,rgba(34,211,238,.18),transparent_70%),#0C1222]">
        <div className="absolute inset-0 grid place-items-center opacity-90"><LogoMark size={88} /></div>
        <div className="absolute left-3.5 top-3.5 rounded-lg bg-[#0A0E1A]/60 px-2.5 py-[5px] text-xs text-[#C9D3E4]">Your recording</div>
        <div className="absolute inset-x-3.5 bottom-3.5 h-[5px] rounded-full bg-white/12">
          <div className="h-full w-[42%] rounded-full bg-gradient-to-r from-[#3B82F6] to-[#22D3EE]" />
        </div>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <div className="rounded-[14px] border border-[#1E2740] bg-[#0E1426] p-3.5">
          <div className="mb-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-[#9AA6BC]">Chat</div>
          <div className="flex flex-col gap-2.5">
            {chat.map((m) => (
              <div key={m.i} className="flex items-start gap-2.5">
                <span className={`grid h-7 w-7 flex-none place-items-center rounded-full text-[11px] font-bold ${m.c}`}>{m.i}</span>
                <div>
                  <div className="text-xs font-semibold text-[#9AA6BC]">{m.name}</div>
                  <div className="text-[13px]">{m.msg}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5 rounded-[14px] border border-[#1E2740] bg-[#0E1426] p-3.5">
            <span className="grid h-[34px] w-[34px] flex-none place-items-center rounded-[10px] bg-[#3B9BFF]/15 text-[#7DB8FF]"><FileDown className="h-[18px] w-[18px]" /></span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold">Worksheet.pdf</div>
              <div className="text-xs text-[#6EE7A0]">Unlocked at 12:00</div>
            </div>
          </div>
          <div className="flex flex-1 flex-col justify-center gap-2.5 rounded-[14px] border border-[#3B9BFF]/35 bg-gradient-to-b from-[#3B9BFF]/14 to-[#22D3EE]/6 p-3.5">
            <div className="text-xs text-[#9CCBFF]">Your offer is open</div>
            <div className={`${gradBtn} h-11 rounded-[10px] text-[15px]`}><CreditCard className="h-4 w-4" strokeWidth={2.2} />Pay Now</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// One scheduled showing, minute by minute: a row across on wide screens,
// a vertical list on phones and tablets.
function SessionTimeline() {
  const iconCls = "grid h-11 w-11 flex-none place-items-center rounded-full shadow-[0_0_0_6px_#0E1424]";
  const plain = `${iconCls} bg-[#172036] text-[#7DB8FF]`;
  const steps: { t: string; icon: ReactNode; title: string; sub: string }[] = [
    { t: "7:45pm", icon: <span className={plain}><Mail className="h-5 w-5" /></span>, title: "Reminder email goes out", sub: "Registrants get their join link" },
    { t: "7:59pm", icon: <span className={plain}><Timer className="h-5 w-5" /></span>, title: "Countdown on the room page", sub: "Starts in 00:59" },
    {
      t: "8:00pm",
      icon: <span className={`${iconCls} bg-[#EF4444] text-[11px] font-extrabold tracking-[0.05em] text-white shadow-[0_0_0_6px_#0E1424,0_0_30px_rgba(239,68,68,.5)]`}>LIVE</span>,
      title: "Your recording starts",
      sub: "Everyone sees the same moment",
    },
    { t: "8:12pm", icon: <span className={plain}><FileDown className="h-5 w-5" /></span>, title: "Handout unlocks", sub: "Your worksheet, on cue" },
    {
      t: "8:20pm",
      icon: <span className={`${iconCls} bg-gradient-to-br from-[#3B9BFF] to-[#22D3EE] text-[#0A0E1A]`}><CreditCard className="h-5 w-5" strokeWidth={2.2} /></span>,
      title: "Pay Now button appears",
      sub: "Right when you reach the offer",
    },
  ];
  return (
    <section className={`${sec} pb-16 pt-6 sm:pb-24`}>
      <div className={`${wrap} rounded-2xl border border-[#1F2638] bg-[#0E1424] px-5 py-[22px] sm:rounded-[20px] sm:p-8`}>
        <div className="mb-7 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 className="text-xl font-bold tracking-[-0.01em]">One showing, minute by minute</h2>
          <div className="text-sm text-[#9AA6BC]">Runs daily · you're offline</div>
        </div>
        <div className="relative">
          <div className="absolute inset-x-[22px] top-[22px] hidden h-px bg-gradient-to-r from-[#263048] via-[#3B9BFF] to-[#263048] lg:block" />
          <ol className="relative grid gap-[22px] lg:grid-cols-5 lg:gap-0">
            {steps.map((s, i) => (
              <li key={s.t} className="relative flex items-start gap-4 lg:flex-col lg:gap-3.5 lg:pr-4">
                {i < steps.length - 1 && (
                  <span className="absolute -bottom-[22px] left-[22px] top-[44px] w-px bg-gradient-to-b from-[#263048] to-[#3B9BFF]/70 lg:hidden" />
                )}
                {s.icon}
                <div>
                  <div className="text-[13px] tabular-nums text-[#9AA6BC]">{s.t}</div>
                  <div className="mt-0.5 text-base font-semibold">{s.title}</div>
                  <div className="mt-0.5 text-sm text-[#9AA6BC]">{s.sub}</div>
                </div>
              </li>
            ))}
          </ol>
        </div>
        <p className="mt-7 border-t border-[#1F2638] pt-5 text-[15px] text-[#B4BDCE]">
          Tomorrow at 8:00pm it runs again, for a new audience. <span className="font-semibold text-[#F3F6FB]">You recorded it once.</span>
        </p>
      </div>
    </section>
  );
}

function Pains() {
  const pains = [
    { icon: <Radio className="h-[22px] w-[22px]" />, title: "The same class, every Sunday", desc: "You teach the same thing week after week, and the one week you can't make it, the sales stop." },
    { icon: <PlugZap className="h-[22px] w-[22px]" />, title: "7:58pm and NEPA takes light", desc: "Power, data or network fails right before you go live, and a room full of people waits." },
    { icon: <Globe className="h-[22px] w-[22px]" />, title: "Buyers in other time zones", desc: "Your audience in London, Houston or Nairobi can't make 8pm Lagos time. Run extra showings for them." },
  ];
  return (
    <section className={`${sec} pb-16 sm:pb-28`}>
      <div className={wrap}>
        <div className="max-w-[720px]">
          <div className={eyebrow}>Why Convo</div>
          <h2 className={h2}>Stop going live every week</h2>
          <p className="mt-[18px] text-lg text-[#9AA6BC]">Your webinar already works. Convo lets it keep working without you standing in front of the camera each time.</p>
        </div>
        <div className="mt-12 grid divide-y divide-[#1F2638] border-y border-[#1F2638] md:grid-cols-3 md:divide-x md:divide-y-0">
          {pains.map((p) => (
            <div key={p.title} className="py-7 md:p-8 md:first:pl-0 md:last:pr-0">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#3B9BFF]/12 text-[#7DB8FF]">{p.icon}</span>
              <h3 className="mt-5 text-[19px] font-bold">{p.title}</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">{p.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function HowItWorks() {
  const steps = [
    { icon: <Upload className="h-6 w-6" />, title: "Add your video", desc: "Upload your recording or paste a YouTube link. A phone recording is fine." },
    { icon: <CalendarClock className="h-6 w-6" />, title: "Pick your schedule", desc: "Daily, several times a day, or weekly. Reminder emails go out on their own." },
    { icon: <Link2 className="h-6 w-6" />, title: "Share one link", desc: "Your registration page collects names, emails and WhatsApp numbers. Post it on your status, bio or ads." },
  ];
  return (
    <section id="how" className={`${sec} scroll-mt-[68px] border-y border-[#1A2133] bg-[#0D1321] py-16 sm:py-[104px]`}>
      <div className={wrap}>
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div>
            <div className={eyebrow}>How it works</div>
            <h2 className={h2}>How Convo works</h2>
          </div>
          <p className="text-lg text-[#9AA6BC]">Three steps, set up once.</p>
        </div>
        <ol className="mt-14 grid gap-5 md:grid-cols-3">
          {steps.map((s, i) => (
            <li key={s.title} className={`${card} p-6 sm:p-8`}>
              <div className="flex items-center justify-between">
                <span className={`text-[56px] font-extrabold leading-none tracking-[-0.04em] ${gradText}`}>0{i + 1}</span>
                <span className="text-[#7DB8FF]">{s.icon}</span>
              </div>
              <h3 className="mt-9 text-[21px] font-bold">{s.title}</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">{s.desc}</p>
            </li>
          ))}
        </ol>
        <p className="mt-8 text-base text-[#B4BDCE]">
          Then it runs on time: countdown, LIVE badge, handouts and your Pay Now button, at the minutes you set.
        </p>
      </div>
    </section>
  );
}

function Features() {
  const tile = `${card} p-7`;
  const span2 = "lg:col-span-2";
  const span3 = "lg:col-span-3";
  const bar = "h-full rounded-full bg-gradient-to-r from-[#3B82F6] to-[#22D3EE]";
  const events = [
    { e: "PageView", d: "Opens your page", w: "100%" },
    { e: "Lead", d: "Registers", w: "74%" },
    { e: "ViewContent", d: "Watches the showing", w: "52%" },
    { e: "InitiateCheckout", d: "Clicks Pay Now", w: "30%" },
  ];
  return (
    <section id="features" className={`${sec} scroll-mt-[68px] py-16 sm:py-28`}>
      <div className={wrap}>
        <div className="max-w-[720px]">
          <div className={eyebrow}>Features</div>
          <h2 className={h2}>Everything the showing needs</h2>
          <p className="mt-[18px] text-lg text-[#9AA6BC]">Built for affiliate marketers, digital-product sellers, course creators and coaches.</p>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className={`${tile} flex flex-col gap-6 ${span3}`}>
            <div>
              <h3 className="text-xl font-bold">Pay Now at your minute</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Choose the minute your offer starts. The button appears right then and links to any checkout, including Selar.</p>
            </div>
            <div className={`${inset} mt-auto p-[18px]`}>
              <div className="relative h-1.5 rounded-full bg-white/8">
                <div className={`${bar} w-[59%]`} />
                <span className="absolute left-[59%] top-[-5px] -ml-2 h-4 w-4 rounded-full bg-white shadow-[0_0_0_4px_rgba(59,155,255,.35)]" />
              </div>
              <div className="mt-2.5 flex justify-between text-xs tabular-nums text-[#8D99AF]">
                <span>00:00</span><span className="font-semibold text-[#9CCBFF]">Offer starts · 20:00</span>
              </div>
              <div className={`${gradBtn} mt-4 h-[46px] w-full rounded-[10px] text-[15px]`}>Pay Now</div>
            </div>
          </div>

          <div className={`${tile} flex flex-col gap-6 ${span3}`}>
            <div>
              <div className="flex items-center gap-2.5"><h3 className="text-xl font-bold">AI chat timed to your video</h3><span className={proPill}>Pro</span></div>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Chat messages generated from what you say in the video, so the room isn't silent.</p>
            </div>
            <div className={`${inset} mt-auto flex flex-col gap-2.5 p-4`}>
              {[["06:12", "Good evening from Enugu"], ["14:30", "This part about pricing is gold"]].map(([t, m]) => (
                <div key={t} className="flex items-center gap-2.5">
                  <span className="w-10 text-xs tabular-nums text-[#8D99AF]">{t}</span>
                  <span className="rounded-[10px] bg-[#172036] px-3 py-2 text-sm">{m}</span>
                </div>
              ))}
              <div className="flex items-center gap-2.5">
                <span className="w-10 text-xs tabular-nums text-[#8D99AF]">20:05</span>
                <span className="rounded-[10px] border border-[#3B9BFF]/30 bg-[#3B9BFF]/16 px-3 py-2 text-sm">How do I join the programme?</span>
              </div>
            </div>
          </div>

          <div className={`${tile} flex flex-col gap-[22px] ${span2}`}>
            <div>
              <h3 className="text-lg font-bold">Timed handouts</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Attach slides, PDFs or worksheets that unlock at the minute you choose.</p>
            </div>
            <div className="mt-auto flex flex-col gap-2 text-[13px]">
              <div className="flex items-center justify-between rounded-[10px] border border-[#1E2740] bg-[#0C1222] px-3 py-2.5"><span>Slides.pdf</span><span className="font-semibold text-[#6EE7A0]">Open</span></div>
              <div className="flex items-center justify-between rounded-[10px] border border-[#1E2740] bg-[#0C1222] px-3 py-2.5"><span>Worksheet.pdf</span><span className="font-semibold tabular-nums text-[#FCD86B]">12:00</span></div>
              <div className="flex items-center justify-between rounded-[10px] border border-[#1E2740] bg-[#0C1222] px-3 py-2.5">
                <span>Bonus checklist.pdf</span>
                <span className="inline-flex items-center gap-[5px] font-semibold tabular-nums text-[#9AA6BC]"><Lock className="h-3 w-3" />25:00</span>
              </div>
            </div>
          </div>

          <div className={`${tile} flex flex-col gap-[22px] ${span2}`}>
            <div>
              <h3 className="text-lg font-bold">Countdown and LIVE badge</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Each showing opens with a countdown and runs as a scheduled event, so it feels like an occasion, not a replay.</p>
            </div>
            <div className={`${inset} mt-auto p-4 text-center`}>
              <div className="text-xs uppercase tracking-[0.1em] text-[#8D99AF]">Starts in</div>
              <div className="mt-2 flex items-center justify-center gap-1.5 text-[30px] font-extrabold tabular-nums tracking-[-0.02em]">
                <span className="rounded-lg bg-[#172036] px-2.5 py-0.5">00</span><span className="text-[#8D99AF]">:</span><span className="rounded-lg bg-[#172036] px-2.5 py-0.5">59</span>
              </div>
            </div>
          </div>

          <div className={`${tile} flex flex-col gap-[22px] sm:col-span-2 ${span2}`}>
            <div>
              <h3 className="text-lg font-bold">Reminders and follow-ups</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Confirmation, reminder and follow-up email sequences that send themselves.</p>
            </div>
            <div className="mt-auto flex flex-col gap-2 text-[13px]">
              {[["bg-[#3B9BFF]", "Confirmation", "on signup"], ["bg-[#2FB4F0]", "Reminder", "before the showing"], ["bg-[#22D3EE]", "Follow-up", "after it ends"]].map(([c, n, w]) => (
                <div key={n} className="flex items-center gap-2.5">
                  <span className={`h-2 w-2 rounded-full ${c}`} /><span className="font-semibold">{n}</span><span className="ml-auto text-[#8D99AF]">{w}</span>
                </div>
              ))}
            </div>
          </div>

          <div className={`${tile} flex flex-wrap gap-7 sm:col-span-2 lg:col-span-4`}>
            <div className="flex-[1_1_240px]">
              <h3 className="text-xl font-bold">Know which ad, post or status brought each signup</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Add your Meta and TikTok pixels, and your ad account sees who registers, watches and clicks Pay Now. Tracked links show where every registration came from.</p>
              <div className="mt-[18px] flex flex-wrap gap-1.5">
                {["Facebook ad", "Instagram bio", "WhatsApp status", "TikTok"].map((s) => (
                  <span key={s} className="rounded-full bg-[#172036] px-[11px] py-[5px] text-xs font-semibold text-[#B4BDCE]">{s}</span>
                ))}
              </div>
            </div>
            <div className={`${inset} flex-[1_1_300px] px-[18px] py-4`}>
              <div className="flex items-center justify-between border-b border-[#1E2740] pb-2.5 text-[13px] text-[#9AA6BC]">
                <span className="font-semibold text-[#F3F6FB]">Sent to your ad account</span><span>Meta · TikTok</span>
              </div>
              <div className="mt-3 flex flex-col gap-3 text-[13px]">
                {events.map((e) => (
                  <div key={e.e}>
                    <div className="flex justify-between"><span className="font-semibold">{e.e}</span><span className="text-[#8D99AF]">{e.d}</span></div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-white/6"><div className={bar} style={{ width: e.w }} /></div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {[
            { icon: <Smartphone className="h-5 w-5" />, title: "WhatsApp number capture", desc: "Registration pages can ask for a phone number, so you can follow up where your buyers actually reply." },
            { icon: <Code2 className="h-5 w-5" />, title: "Embeddable signup form", desc: "Put your registration form on your website or sales page, styled to match." },
            { icon: <Film className="h-5 w-5" />, title: "Replays", desc: "Registrants who missed the showing get a replay link." },
          ].map((f) => (
            <div key={f.title} className={`${tile} ${span2}`}>
              <span className={iconTile}>{f.icon}</span>
              <h3 className="mt-[18px] text-lg font-bold">{f.title}</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">{f.desc}</p>
            </div>
          ))}

          <div className={`${tile} flex items-start gap-[18px] ${span3}`}>
            <span className={`${iconTile} flex-none`}><Download className="h-5 w-5" /></span>
            <div>
              <div className="flex items-center gap-2.5"><h3 className="text-lg font-bold">Export your list</h3><span className={proPill}>Pro</span></div>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Download every registrant as a CSV. Your audience stays yours.</p>
            </div>
          </div>

          <div className={`flex items-start gap-[18px] rounded-[20px] border border-dashed border-[#2A3349] p-7 sm:col-span-2 ${span3}`}>
            <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-[#EF4444]/14 text-[#FCA5A5]"><Radio className="h-5 w-5" /></span>
            <div>
              <h3 className="text-lg font-bold">Need to go live for real?</h3>
              <p className="mt-2 text-[15px] text-[#9AA6BC]">Convo runs live webinars too, with real-time chat, on the free plan.</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

function YourPart() {
  const you = ["Record a webinar worth watching", "Make a real, clear offer", "Send people to your registration link"];
  const convo = ["Presents it on your schedule", "Sends the reminders and follow-ups", "Shows your Pay Now button on time"];
  return (
    <section className={`${sec} pb-16 sm:pb-28`}>
      <div className={`${wrap} grid overflow-hidden rounded-3xl border border-[#1F2638] md:grid-cols-2`}>
        <div className="bg-[#0E1424] p-6 sm:p-11">
          <h2 className="text-[clamp(26px,3vw,34px)] font-extrabold leading-[1.15] tracking-[-0.025em]">What Convo does, and what you still do</h2>
          <p className="mt-3.5 text-base text-[#9AA6BC]">Convo handles the showing up. It can't fix a weak offer or send traffic for you, and we won't promise you income.</p>
          <div className="mt-9 text-xs font-bold uppercase tracking-[0.12em] text-[#9AA6BC]">You do</div>
          <ul className="mt-3.5 flex flex-col gap-3.5 text-base">
            {you.map((t, i) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-[26px] w-[26px] flex-none place-items-center rounded-full border border-[#2A3349] text-xs font-bold text-[#9AA6BC]">{i + 1}</span>{t}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col justify-end bg-[linear-gradient(160deg,rgba(59,155,255,.16),rgba(34,211,238,.05)_70%),#101831] p-6 sm:p-11">
          <div className="text-xs font-bold uppercase tracking-[0.12em] text-[#7DB8FF]">Convo does</div>
          <ul className="mt-3.5 flex flex-col gap-3.5 text-lg font-semibold">
            {convo.map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-[30px] w-[30px] flex-none place-items-center rounded-[9px] bg-gradient-to-br from-[#3B9BFF] to-[#22D3EE] text-[#0A0E1A]"><Check className="h-4 w-4" strokeWidth={2.6} /></span>{t}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  const config = useAppConfig();
  const [annual, setAnnual] = useState(false);
  const monthly = config.pro_price_naira;
  const seg = (on: boolean) =>
    `min-h-9 rounded-lg px-3.5 py-2 text-[13px] font-semibold transition-colors ${on ? "bg-gradient-to-br from-[#3B9BFF] to-[#22D3EE] text-[#0A0E1A]" : "text-[#9AA6BC] hover:text-[#F3F6FB]"}`;
  const priceCard = "flex flex-col rounded-3xl p-6 sm:p-9";
  const list = "mt-7 flex flex-col gap-3 border-t pt-7 text-[15px]";
  return (
    <section id="pricing" className={`${sec} scroll-mt-[68px] border-y border-[#1A2133] bg-[#0D1321] py-16 sm:py-[104px]`}>
      <div className="mx-auto max-w-[1040px]">
        <div className="text-center">
          <div className={eyebrow}>Pricing</div>
          <h2 className={h2}>Pricing in Naira</h2>
          <p className="mx-auto mt-[18px] max-w-[560px] text-lg text-[#9AA6BC]">Start free. Upgrade when you want your webinar running on a schedule.</p>
          <div role="group" aria-label="Billing period" className="mt-8 inline-flex gap-1 rounded-xl border border-[#263048] bg-[#0A0E1A] p-1">
            <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)} className={seg(!annual)}>Monthly</button>
            <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)} className={seg(annual)}>Yearly · 2 months free</button>
          </div>
        </div>

        <div className="mt-10 grid items-stretch gap-5 md:grid-cols-2">
          <div className={`${priceCard} border border-[#1F2638] bg-[#121929]`}>
            <h3 className="text-xl font-bold">Free</h3>
            <div className="mt-[18px] text-[52px] font-extrabold leading-none tracking-[-0.03em]">₦0</div>
            <p className="mt-2.5 text-sm text-[#9AA6BC]">No card needed</p>
            <ul className={`${list} border-[#1F2638]`}>
              {["Unlimited live webinars", "Real-time chat", "Branded registration pages", "Reminder emails", "Recordings kept for 7 days"].map((t) => (
                <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#4ADE80]" strokeWidth={2.4} />{t}</li>
              ))}
            </ul>
            <div className="mt-auto pt-8">
              <Link to="/login" search={signup} className="flex min-h-[50px] items-center justify-center rounded-xl border border-[#2A3349] text-[15px] font-semibold transition-colors hover:bg-white/5">
                Start free
              </Link>
            </div>
          </div>

          <div className={`${priceCard} relative border border-[#3B9BFF]/70 bg-[linear-gradient(180deg,rgba(59,155,255,.10),rgba(18,25,41,0)_45%),#121929] shadow-[0_0_80px_-24px_rgba(59,155,255,.6)]`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xl font-bold">Pro</h3>
              <span className="rounded-full bg-amber-500/14 px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-amber-400">Founding price</span>
            </div>
            <div className="mt-[18px] flex flex-wrap items-baseline gap-1.5">
              <span className="text-[52px] font-extrabold leading-none tracking-[-0.03em] tabular-nums">{formatNaira(annual ? monthly * 10 : monthly)}</span>
              <span className="text-base text-[#9AA6BC]">{annual ? "/year" : "/month"}</span>
            </div>
            <p className="mt-2.5 text-sm text-[#9CCBFF]">
              {annual ? `Save ${formatNaira(monthly * 2)} a year` : `or ${formatNaira(monthly * 10)}/year, two months free`}
            </p>
            <ul className={`${list} border-[#263048]`}>
              {["Everything in Free", "Automated webinars on a recurring schedule", "AI chat timed to your video", "Export registrants to CSV", "Recordings kept indefinitely"].map((t) => (
                <li key={t} className="flex gap-2.5"><Check className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#7DB8FF]" strokeWidth={2.4} />{t}</li>
              ))}
            </ul>
            <Link to="/login" search={signup} className={`${gradBtn} mt-8 min-h-[50px] text-[15px] shadow-[0_12px_40px_-14px_rgba(59,155,255,.8)]`}>
              Start free, upgrade anytime
            </Link>
          </div>
        </div>

        <div className="mt-5 grid gap-3 md:grid-cols-2">
          {[
            { icon: <CreditCard className="h-5 w-5" />, title: "Pay by card", desc: "Naira card through Paystack. Renews automatically; cancel anytime from Billing." },
            { icon: <Landmark className="h-5 w-5" />, title: "Pay by bank transfer", desc: "Transfer or USSD, paid once. No auto-debit; we remind you before it ends." },
          ].map((m) => (
            <div key={m.title} className="flex gap-3.5 rounded-2xl border border-[#1F2638] bg-[#121929]/60 px-5 py-[18px]">
              <span className="flex-none text-[#7DB8FF]">{m.icon}</span>
              <div>
                <div className="text-[15px] font-semibold">{m.title}</div>
                <div className="mt-0.5 text-sm text-[#9AA6BC]">{m.desc}</div>
              </div>
            </div>
          ))}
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
    <section id="faq" className={`${sec} scroll-mt-[68px] py-16 sm:py-28`}>
      <div className={`${wrap} flex flex-wrap gap-x-20 gap-y-10`}>
        <div className="flex-[1_1_280px]">
          <div className={eyebrow}>FAQ</div>
          <h2 className={h2}>Questions</h2>
          <p className="mt-[18px] text-base text-[#9AA6BC]">
            Something else? Email <a href="mailto:hello@everconvo.com" className="text-[#7DB8FF] hover:text-[#B5D8FF]">hello@everconvo.com</a>.
          </p>
        </div>
        <div className="min-w-0 flex-[999_1_560px] border-t border-[#1F2638]">
          {faqs.map((f, i) => (
            <details key={f.q} open={i === 0} className="group border-b border-[#1F2638]">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-[22px] text-[17px] font-semibold transition-colors hover:text-[#B5D8FF] [&::-webkit-details-marker]:hidden">
                {f.q}
                <ChevronDown className="h-5 w-5 shrink-0 text-[#9AA6BC] transition-transform group-open:rotate-180" />
              </summary>
              <p className="pb-6 pr-10 text-[15px] leading-[1.65] text-[#9AA6BC]">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section className={`${sec} pb-16 sm:pb-24`}>
      <div className={`${wrap} relative overflow-hidden rounded-[20px] border border-[#263048] bg-[radial-gradient(600px_320px_at_50%_0%,rgba(59,155,255,.28),transparent_70%),radial-gradient(500px_280px_at_50%_110%,rgba(34,211,238,.14),transparent_70%),#0E1424] px-5 py-14 text-center sm:rounded-[28px] sm:px-8 sm:py-[88px]`}>
        <LogoMark size={56} className="mx-auto" />
        <h2 className="mx-auto mt-7 max-w-[760px] text-balance text-[clamp(34px,4.6vw,58px)] font-extrabold leading-[1.05] tracking-[-0.035em]">
          Your best webinar, <span className={gradText}>running every night</span>
        </h2>
        <p className="mx-auto mt-5 max-w-[520px] text-lg text-[#9AA6BC]">Set it up once this week. Start free, no card needed.</p>
        <Link to="/login" search={signup} className={`${gradBtn} mt-9 min-h-[54px] px-7 text-base shadow-[0_12px_40px_-12px_rgba(59,155,255,.8)]`}>
          Start free <ArrowRight className="h-[18px] w-[18px]" />
        </Link>
      </div>
    </section>
  );
}
