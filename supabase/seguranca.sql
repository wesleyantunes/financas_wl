-- Fecha o banco: só quem entrou no app e está em allowed_users lê ou altera os dados.
-- Rode no Supabase: SQL Editor > New query > Run. Pode rodar mais de uma vez.
-- Não apaga nem altera nenhum dado. Se algo falhar, nada é aplicado.
begin;

-- Sem ninguém em allowed_users, vocês ficariam trancados do lado de fora
do $$
begin
  if not exists (select 1 from public.allowed_users) then
    raise exception 'allowed_users está vazia: cadastre os emails de vocês antes de rodar este arquivo.';
  end if;
end $$;

-- security definer: consulta allowed_users sem depender das regras da própria tabela
create or replace function public.is_allowed_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_users u
    where lower(trim(u.email)) = lower(auth.jwt() ->> 'email')
  );
$$;

revoke all on function public.is_allowed_user() from public, anon;
grant execute on function public.is_allowed_user() to authenticated;

do $$
declare
  t text;
  p record;
begin
  foreach t in array array[
    'expenses', 'incomes', 'recurring_rules', 'categories', 'credit_cards', 'reserve_settings',
    'receipts', 'market_items', 'item_category_rules', 'payments', 'push_subscriptions', 'allowed_users'
  ] loop
    -- payments e push_subscriptions só existem depois de rodar os arquivos delas
    continue when to_regclass('public.' || t) is null;

    execute format('alter table public.%I enable row level security', t);

    -- Regras antigas precisam sair: no Postgres basta uma regra permissiva para liberar tudo
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;

    execute format('revoke all on public.%I from public, anon, authenticated', t);

    if t = 'allowed_users' then
      -- O app só confere o próprio email; incluir pessoas é pelo painel do Supabase
      execute 'grant select on public.allowed_users to authenticated';
      execute 'create policy "le_o_proprio_email" on public.allowed_users for select to authenticated
        using (lower(trim(email)) = lower(auth.jwt() ->> ''email''))';
    else
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      execute format('create policy "so_usuarios_permitidos" on public.%I for all to authenticated
        using ((select public.is_allowed_user())) with check ((select public.is_allowed_user()))', t);
    end if;
  end loop;
end $$;

commit;

notify pgrst, 'reload schema';

-- Conferência: a coluna "protegida" deve ser true em todas as linhas
select c.relname as tabela,
       c.relrowsecurity as protegida,
       (select string_agg(p.policyname, ', ') from pg_policies p
         where p.schemaname = 'public' and p.tablename = c.relname) as regras
from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
order by c.relrowsecurity, c.relname;
