-- Admins can edit any host's webinar and its content (schedule, video, AI
-- chat, offers, polls, presenters, handouts, recordings). Until now only the
-- host could write these, so an admin's save matched no rows and silently did
-- nothing. Pro-only rules still follow the host's plan (the triggers check
-- get_user_plan(new.host_id)).

drop policy if exists "admins can update any webinar" on public.webinars;
create policy "admins can update any webinar" on public.webinars
  for update to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "admins manage occurrences" on public.webinar_occurrences;
create policy "admins manage occurrences" on public.webinar_occurrences
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "admins manage offers" on public.offers;
create policy "admins manage offers" on public.offers
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "admins manage polls" on public.polls;
create policy "admins manage polls" on public.polls
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "admins manage presenters" on public.presenters;
create policy "admins manage presenters" on public.presenters
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "admins manage recordings" on public.recordings;
create policy "admins manage recordings" on public.recordings
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "admins manage handouts" on public.webinar_handouts;
create policy "admins manage handouts" on public.webinar_handouts
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "handouts admin upload" on storage.objects;
create policy "handouts admin upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'handouts' and public.has_role(auth.uid(), 'admin'));

drop policy if exists "handouts admin delete" on storage.objects;
create policy "handouts admin delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'handouts' and public.has_role(auth.uid(), 'admin'));

-- AI chat. Admins can read a draft webinar's chat and save a new AI chat.
drop policy if exists "admins read all chat" on public.chat_messages;
create policy "admins read all chat" on public.chat_messages
  for select to authenticated
  using (public.has_role(auth.uid(), 'admin'));

drop policy if exists "admins add chat messages" on public.chat_messages;
create policy "admins add chat messages" on public.chat_messages
  for insert to authenticated
  with check (public.has_role(auth.uid(), 'admin') and (user_id is null or user_id = auth.uid()));

-- There was no delete policy at all, so "replace the AI chat" kept the old
-- batch and added the new one on top. The host (or an admin) may delete the
-- AI messages only; real attendee messages stay.
drop policy if exists "host or admin deletes ai chat" on public.chat_messages;
create policy "host or admin deletes ai chat" on public.chat_messages
  for delete to authenticated
  using (
    is_ai and (
      public.has_role(auth.uid(), 'admin')
      or exists (select 1 from public.webinars w where w.id = chat_messages.webinar_id and w.host_id = auth.uid())
    )
  );
