-- Fix: deleting a host account was impossible. Removing a user cascades to
-- their per-host email_templates rows, but prevent_locked_template_delete()
-- blocked deletion of any is_locked row — including the per-host built-in
-- copies — which aborted the whole account deletion.
--
-- Only the GLOBAL built-in defaults (host_id IS NULL) actually need protection;
-- they never cascade from a user delete. Per-host locked rows are already
-- shielded from hosts by the RLS delete policy (USING (NOT is_locked)), so the
-- trigger only needs to guard the global set. This lets account deletion
-- (and its cascade) proceed while keeping the built-in defaults intact.
create or replace function public.prevent_locked_template_delete()
returns trigger language plpgsql as $$
begin
  if old.is_locked and old.host_id is null then
    raise exception 'This step is built-in and cannot be deleted';
  end if;
  return old;
end;
$$;
