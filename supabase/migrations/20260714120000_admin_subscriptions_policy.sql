-- Admins can see all subscription rows (billing overview on the admin page).
create policy "admins can view all subscriptions"
  on public.subscriptions for select
  using (public.has_role(auth.uid(), 'admin'));
