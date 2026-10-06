// Follow-up emails for hosts who signed up but aren't on Pro. Sent by the tick
// job (src/lib/nurture.server.ts), one step at a time, until they subscribe or
// unsubscribe. `day` counts from signup.

export type NurtureContext = {
  firstName: string | null;
  hasWebinar: boolean;
  price: string; // e.g. "₦7,000"
  annualPrice: string; // 10x monthly
  twelveMonths: string; // 12x monthly, for the yearly saving
  links: { billing: string; newWebinar: string; guide: string };
};

// A paragraph is a string (supports **bold** and [text](url)); a list is { list: [...] }.
export type Block = string | { list: string[] };

export type NurtureEmail = {
  subject: string;
  preheader: string;
  blocks: Block[];
  cta: { label: string; url: string };
};

export type NurtureStep = { step: number; day: number; build: (c: NurtureContext) => NurtureEmail };

export const NURTURE_STEPS: NurtureStep[] = [
  {
    step: 1,
    day: 1,
    build: (c) => ({
      subject: "Your webinar could run tonight. Without you.",
      preheader: "Record once, and Convo presents it every night at 8pm.",
      blocks: [
        "You signed up for Convo, so you probably already teach something people pay for.",
        "Here's the part most people miss: **you don't have to keep teaching it live.**",
        "Record your best session once. Convo presents it on your schedule, every night if you like. Reminder emails go out, a countdown starts, everyone watches the same moment, and your Pay Now button appears at the exact minute you make your offer.",
        "You could be asleep. Or at a wedding. Or stuck on Third Mainland Bridge. The showing still starts at 8:00pm on the dot.",
        c.hasWebinar
          ? "You've already created a webinar. Put it on a schedule and let it work every night."
          : `Setting it up takes about 10 minutes, and a phone recording is fine. [Here's the step-by-step guide](${c.links.guide}).`,
      ],
      cta: c.hasWebinar
        ? { label: "Put my webinar on autopilot", url: c.links.billing }
        : { label: "Set up my first webinar", url: c.links.newWebinar },
    }),
  },
  {
    step: 2,
    day: 3,
    build: (c) => ({
      subject: "7:58pm. NEPA just took light.",
      preheader: "Your audience is waiting. Your inverter isn't.",
      blocks: [
        "You know this one. The room is full, your offer is ready, and two minutes before you go live, the light goes. Or your data finishes. Or the network decides it's on leave.",
        "Everyone waits. Some leave. The ones who stay are a lot less ready to buy.",
        "With an automated webinar on Convo, **there's nothing to go wrong at 7:58pm.** Your recording is already uploaded and the showing runs from our servers. Your light, your data and your network can do whatever they like.",
        {
          list: [
            "Reminder emails go out before every showing, on their own",
            "The countdown starts on time, every time",
            "Your Pay Now button appears at your minute",
            "Anyone who missed it gets a replay link",
          ],
        },
        `Automated webinars are part of Pro: ${c.price} a month, paid in Naira.`,
      ],
      cta: { label: "Go Pro and stop going live", url: c.links.billing },
    }),
  },
  {
    step: 3,
    day: 6,
    build: (c) => ({
      subject: "The Pay Now button that never forgets",
      preheader: "Plus AI chat, timed handouts and ad tracking, all on autopilot.",
      blocks: [
        "Live, it's easy to rush your offer, forget the link, or paste it into the chat too late. Automated, it lands exactly right every single time.",
        "On Convo Pro your webinar runs on a schedule, and everything happens at the minute you choose:",
        {
          list: [
            "**Pay Now at your minute.** The button appears the moment you reach your offer, linked to Selar, Paystack or your own checkout.",
            "**AI chat timed to your video.** Messages that react to what you're saying, so the room never feels empty.",
            "**Handouts on cue.** Your worksheet unlocks at minute 12, your bonus at minute 25.",
            "**Ad pixels.** Meta and TikTok see who registers and who clicks Pay Now, so your ads find more people like them.",
            "**Your list, exported.** Download every registrant, WhatsApp numbers included, as a CSV.",
          ],
        },
        "Set it up once. Then it runs every night, for a new audience.",
      ],
      cta: { label: "See what Pro unlocks", url: c.links.billing },
    }),
  },
  {
    step: 4,
    day: 10,
    build: (c) => ({
      subject: "Teaching the same class every Sunday? Do the maths.",
      preheader: "One recording vs 52 live sessions a year.",
      blocks: [
        "If you run your webinar live once a week, that's **52 evenings a year** delivering the same 45 minutes. Miss one, and that week's sales go to zero.",
        "Record it once on Convo and it can run every night instead. That's up to 365 showings a year from one recording, plus extra time slots for buyers in London, Houston or Nairobi.",
        `Pro is ${c.price} a month. If your offer sells for more than that, one extra sale a month covers it.`,
        "And paying is easy:",
        {
          list: [
            "**Naira only.** No dollar card.",
            "**Card or bank transfer.** Transfer or USSD is paid once, with no auto-debit, and we remind you before it ends.",
            `**Yearly saves two months.** ${c.annualPrice} a year instead of ${c.twelveMonths}.`,
            "**Cancel anytime** from your Billing page.",
          ],
        },
      ],
      cta: { label: "Upgrade to Pro", url: c.links.billing },
    }),
  },
  {
    step: 5,
    day: 14,
    build: (c) => ({
      subject: "Should we stop emailing you?",
      preheader: "One quick question, then we'll leave you alone.",
      blocks: [
        "This is the last of these emails.",
        "You haven't moved to Pro yet, and that's okay. Your free account stays: unlimited live webinars, real-time chat, branded registration pages and reminder emails, for as long as you want.",
        "But if something stopped you, we'd really like to know. **Just hit reply and tell us in one line:**",
        { list: ["Was it the price?", "Was something confusing to set up?", "Is there a feature you need that we don't have?"] },
        "A real person reads every reply, and it shapes what we build next.",
        `And if you're ready to stop going live every week, Pro is ${c.price} a month.`,
      ],
      cta: { label: "Start Pro", url: c.links.billing },
    }),
  },
];

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]!));
}
const inline = (s: string) =>
  escapeHtml(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[(.+?)\]\((https?:[^)\s]+)\)/g, '<a href="$2" style="color:#0072E8;">$1</a>');

export function renderNurtureEmail(email: NurtureEmail, opts: { firstName: string | null; origin: string; unsubscribeUrl: string }) {
  const p = "margin:0 0 16px;font-size:16px;line-height:1.6;color:#1F2937;";
  const body = email.blocks
    .map((b) =>
      typeof b === "string"
        ? `<p style="${p}">${inline(b)}</p>`
        : `<ul style="margin:0 0 16px;padding-left:22px;font-size:16px;line-height:1.6;color:#1F2937;">${b.list.map((li) => `<li style="margin:0 0 8px;">${inline(li)}</li>`).join("")}</ul>`,
    )
    .join("\n");
  const greet = opts.firstName ? `Hi ${escapeHtml(opts.firstName)},` : "Hi there,";

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(email.subject)}</title></head>
<body style="margin:0;padding:0;background:#F3F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(email.preheader)}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3F5F9;"><tr><td align="center" style="padding:32px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;">
      <tr><td style="padding:0 4px 20px;"><a href="${opts.origin}"><img src="${opts.origin}/logo-email.png" alt="Convo" height="32" style="height:32px;border:0;display:block;"></a></td></tr>
      <tr><td style="background:#FFFFFF;border-radius:14px;padding:32px 28px;">
        <p style="${p}font-weight:600;">${greet}</p>
        ${body}
        <table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:10px;background:#0072E8;">
          <a href="${email.cta.url}" style="display:inline-block;padding:14px 24px;font-size:16px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:10px;">${escapeHtml(email.cta.label)} &rarr;</a>
        </td></tr></table>
        <p style="margin:0;font-size:16px;line-height:1.6;color:#1F2937;">The Convo team</p>
      </td></tr>
      <tr><td style="padding:20px 8px 0;font-size:12px;line-height:1.6;color:#6B7280;text-align:center;">
        You're getting this because you created a Convo account. Reply to this email to reach us.<br>
        <a href="${opts.unsubscribeUrl}" style="color:#6B7280;text-decoration:underline;">Unsubscribe from these emails</a>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject: email.subject, html };
}

// Day and subject of each step, for the admin overview.
export function nurtureOutline() {
  const sample: NurtureContext = {
    firstName: null, hasWebinar: false, price: "", annualPrice: "", twelveMonths: "",
    links: { billing: "", newWebinar: "", guide: "" },
  };
  return NURTURE_STEPS.map((s) => ({ step: s.step, day: s.day, subject: s.build(sample).subject }));
}
