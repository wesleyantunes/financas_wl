-- Guarda quais faturas e contas avulsas já foram pagas.
-- Rode uma vez no Supabase: SQL Editor > New query > Run.
create table if not exists public.payments (
  id text primary key,          -- 'expense:<id do lançamento>' ou 'invoice:<id do cartão>:<AAAA-MM>'
  paid_at date not null,
  amount numeric(12, 2) not null,
  created_at timestamptz not null default now()
);

alter table public.payments enable row level security;

-- Só quem entrou no app e está em allowed_users lê ou altera
drop policy if exists "payments_allowed_users" on public.payments;
create policy "payments_allowed_users" on public.payments
  for all to authenticated
  using (exists (
    select 1 from public.allowed_users u where lower(u.email) = lower(auth.jwt() ->> 'email')
  ))
  with check (exists (
    select 1 from public.allowed_users u where lower(u.email) = lower(auth.jwt() ->> 'email')
  ));

grant select, insert, update, delete on public.payments to authenticated;

notify pgrst, 'reload schema';
