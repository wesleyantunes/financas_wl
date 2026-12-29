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
