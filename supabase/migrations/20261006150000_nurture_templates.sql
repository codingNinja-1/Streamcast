-- Follow-up email content, editable by admins from the Admin page. One row
-- per email in the sequence. Body format: blank lines separate paragraphs,
-- lines starting with "- " are bullets, **bold**, [text](url), and
-- {{placeholders}} (see src/lib/nurture-emails.ts).

create table if not exists public.nurture_templates (
  step int primary key,
  day int not null check (day between 0 and 90),
  subject text not null,
  preheader text not null default '',
  body text not null,
  cta_label text not null,
  cta_target text not null default 'billing' check (cta_target in ('billing','new_webinar','guide')),
  updated_at timestamptz not null default now()
);
alter table public.nurture_templates enable row level security;
drop policy if exists "nurture templates admin" on public.nurture_templates;
create policy "nurture templates admin" on public.nurture_templates for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

insert into public.nurture_templates (step, day, subject, preheader, body, cta_label, cta_target) values
(1, 1,
 'How long will you keep leaving money on the table?',
 'Every night you don''t show up, nobody buys. There''s a fix.',
 $b$Quick question: how many nights this week did your offer get in front of new people?

If you only sell when you're live, the answer is probably one. Maybe two. Every other night, your course, coaching or product just sits there. That's money on the table.

Here's the fix: **record your best webinar once, and let Convo present it every night.**

- Reminder emails go out on their own
- A countdown starts, and everyone watches the same moment
- Your Pay Now button appears at the exact minute you make your offer

You could be asleep, at a wedding, or stuck on Third Mainland Bridge. The showing still starts at 8:00pm on the dot.

Setting it up takes about 10 minutes, and a phone recording is fine. [Here's the step-by-step guide]({{guide_url}}).$b$,
 'Set up my webinar', 'new_webinar'),

(2, 3,
 '7:58pm. NEPA just took light.',
 'Your audience is waiting. Your inverter isn''t.',
 $b$You know this one. The room is full, your offer is ready, and two minutes before you go live, the light goes. Or your data finishes. Or the network decides it's on leave.

Everyone waits. Some leave. The ones who stay are a lot less ready to buy.

With an automated webinar on Convo, **there's nothing to go wrong at 7:58pm.** Your recording is already uploaded and the showing runs from our servers. Your light, your data and your network can do whatever they like.

- Reminder emails go out before every showing, on their own
- The countdown starts on time, every time
- Your Pay Now button appears at your minute
- Anyone who missed it gets a replay link

Automated webinars are part of Pro: {{price}} a month, paid in Naira.$b$,
 'Go Pro and stop going live', 'billing'),

(3, 6,
 '₦2 million from one recording? Do the maths.',
 'One webinar, every night, for 90 nights. Here''s how the numbers stack up.',
 $b$Let's do some quick maths. Your numbers will be different, so plug in your own.

Say your course sells for **₦25,000**, and you put one recorded webinar on Convo that runs every night at 8pm.

- 1 sale a night = ₦750,000 a month
- Keep it running for 90 days = **₦2.25 million**
- All from one recording you made once

Now compare that with going live once a week: about 13 sessions in those same 90 days, and every one depends on your light, your data and your energy that evening.

We can't promise you sales. That depends on your offer and the people you send to it. What we can promise is that your webinar shows up every single night, on time, with your Pay Now button exactly where it should be.

Pro is {{price}} a month. In this example, one sale covers it.$b$,
 'Put my webinar on autopilot', 'billing'),

(4, 10,
 'Your best sales pitch is sitting in your phone gallery',
 'That class you recorded months ago could be selling every night.',
 $b$That live class you ran a while back? The one where the questions were flowing and people bought at the end?

It's probably sitting in your gallery or on YouTube, doing nothing.

Upload it to Convo and it becomes a webinar that runs on a schedule, with everything happening at the minute you choose:

- **Pay Now at your minute.** The button appears the moment you reach your offer, linked to Selar, Paystack or your own checkout.
- **AI chat timed to your video.** Messages that react to what you're saying, so the room never feels empty.
- **Handouts on cue.** Your worksheet unlocks at minute 12, your bonus at minute 25.
- **Ad pixels.** Meta and TikTok see who registers and who clicks Pay Now.
- **Your list, exported.** Every registrant, WhatsApp numbers included, as a CSV.

Paying is easy too: Naira only, card or bank transfer (no auto-debit on transfers), and {{annual_price}} a year if you pay yearly instead of {{twelve_months}}.$b$,
 'Upgrade to Pro', 'billing'),

(5, 14,
 'Last email. Then we''ll leave you alone.',
 'One quick question before we go.',
 $b$This is the last of these emails.

You haven't moved to Pro yet, and that's okay. Your free account stays: unlimited live webinars, real-time chat, branded registration pages and reminder emails, for as long as you want.

But if something stopped you, we'd really like to know. **Just hit reply and tell us in one line:**

- Was it the price?
- Was something confusing to set up?
- Is there a feature you need that we don't have?

A real person reads every reply, and it shapes what we build next.

And if you're ready to stop going live every week, Pro is {{price}} a month.$b$,
 'Start Pro', 'billing')
on conflict (step) do nothing;
