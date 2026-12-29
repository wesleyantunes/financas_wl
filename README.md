# Finanças Duo

Finanças a dois: contas, cartões, extrato, reserva e acerto do casal.

React + TypeScript + Vite, com dados e login no Supabase. A leitura de cupom fiscal passa pela função `api/nfce.js` (Vercel).

## Rodar

```bash
npm install
cp .env.example .env   # preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm run dev
```

`npm run build` gera a versão de produção e `npm run lint` verifica o código.

## Banco

`supabase/pagamentos.sql` cria a tabela que guarda faturas e contas avulsas já pagas. Rode uma vez no SQL Editor do Supabase.

`supabase/seguranca.sql` restringe todas as tabelas a quem está em `allowed_users`. Rode de novo se criar uma tabela (e inclua o nome dela na lista do arquivo).

## Avisos de vencimento

O sino no topo mostra as contas vencidas e as dos próximos 7 dias. Com os avisos ativados no aparelho, `api/lembretes.ts` roda todo dia às 8h (horário de Brasília, agendado em `vercel.json`) e avisa 3 dias antes, na véspera, no dia e no dia seguinte, enquanto a conta não for confirmada.

Para configurar:

1. Rode `supabase/notificacoes.sql` no SQL Editor, depois de `seguranca.sql`.
2. Na Vercel, em Settings > Environment Variables, crie `VAPID_PRIVATE_KEY`, `CRON_SECRET` e `SUPABASE_SERVICE_ROLE_KEY` (Supabase > Settings > API Keys). São segredos: nunca use o prefixo `VITE_` neles nem os coloque no repositório.
3. Publique, abra o sino em cada aparelho e toque em "Ativar avisos". No iPhone, antes adicione o app à Tela de Início.

A chave pública fica em `src/utils/vapid.ts` e forma par com `VAPID_PRIVATE_KEY`. Para trocar, gere outro par com `npx web-push generate-vapid-keys` e ative os avisos de novo nos aparelhos.

## Identidade

- **Nome e slogan:** `src/brand.ts` (repita em `index.html` e `public/manifest.webmanifest`).
- **Símbolo:** dois círculos que se cruzam, em `src/components/BrandMark.tsx` e `public/favicon.svg`.
- **Cores e fontes:** variáveis no topo de `src/index.css`, com tema claro e escuro.

A marca é tinta escura. Cor viva só aparece com significado:

| Cor | Significado | Variável |
| --- | --- | --- |
| Azul | Wesley | `--color-wesley` |
| Rosa | Luana | `--color-luana` |
| Violeta | Dos dois | `--color-shared` |
| Verde | Dinheiro que entrou, conta paga | `--color-success` |
| Vermelho | Dinheiro que saiu, erro | `--color-danger` |
| Âmbar | Pendente | `--color-warning` |

## Convenções de interface

- Alternar entre visões: `<Segmented>`.
- Avisos: `notify.success()` e `notify.error()`, nunca `alert()`.
- O mês é um só para o app inteiro e fica na barra do topo (`<MonthSwitcher>`).
- Cada tela é carregada sob demanda em `src/App.tsx` e tem endereço próprio (`#/extrato`).
