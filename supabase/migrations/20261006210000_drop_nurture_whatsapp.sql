-- Termii WhatsApp sending was removed; drop the columns it added.
-- Hosts' WhatsApp numbers (public.host_contacts) are kept.
alter table public.nurture_templates
  drop column if exists whatsapp_template_id,
  drop column if exists whatsapp_vars;
alter table public.nurture_sends
  drop column if exists whatsapp_status;
