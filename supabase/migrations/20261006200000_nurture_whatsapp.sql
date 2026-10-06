-- WhatsApp alongside the follow-up emails, sent through Termii. A step sends
-- a WhatsApp message when it has an approved Termii template ID and the host
-- has a number on file. whatsapp_vars lists, in order, the placeholders that
-- fill the template's {{1}}, {{2}}, … (e.g. "first_name, price").

alter table public.nurture_templates
  add column if not exists whatsapp_template_id text,
  add column if not exists whatsapp_vars text not null default '';

-- Outcome of the WhatsApp send for each step: 'sent', or the error.
alter table public.nurture_sends
  add column if not exists whatsapp_status text;
