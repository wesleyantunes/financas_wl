-- Aparelhos que recebem avisos de vencimento.
-- Rode uma vez no Supabase, depois de seguranca.sql: SQL Editor > New query > Run.
create table if not exists public.push_subscriptions (
  endpoint text primary key,    -- endereço do aparelho no serviço de push do navegador
  p256dh text not null,
  auth text not null,
  user_email text not null default lower(auth.jwt() ->> 'email'),
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

drop policy if exists "so_usuarios_permitidos" on public.push_subscriptions;
create policy "so_usuarios_permitidos" on public.push_subscriptions for all to authenticated
  using ((select public.is_allowed_user())) with check ((select public.is_allowed_user()));

notify pgrst, 'reload schema';
