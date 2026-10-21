-- The offer shown beside the Pay Now button in the room, e.g.
-- "The Launch Lab" / "₦25,000 · one-time". Both optional.
alter table public.webinars
  add column if not exists pay_offer_title text,
  add column if not exists pay_offer_note text;
