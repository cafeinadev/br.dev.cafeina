# Cafeína HUB

O espaço pessoal da Cafeína usa `cafeinadesign` como identidade do projeto. O login aceita a conta GitHub `thiagoprazeres`, verificada pelo ID da conta.

## Login local

O HUB usa o Supabase Auth com GitHub. Apenas o ID GitHub `3335463` (`thiagoprazeres`) pode abrir uma sessão. O Supabase renova a sessão por meio de cookies HTTP-only. O rótulo `cafeinadesign` identifica o projeto.

Copie `.env.example` para `.env` e preencha a chave publicável do Supabase. O projeto Supabase precisa autorizar `http://127.0.0.1:4200/auth/github/callback` como URL de redirecionamento.

```sh
npm ci
node --env-file=.env ./node_modules/@angular/cli/bin/ng.js serve --host 127.0.0.1
```

Abra `http://127.0.0.1:4200/` para entrar.

## Verificação

```sh
npm run build
npm test -- --watch=false
```

## Supabase local

Com o Docker em execução, rode `supabase start` dentro de `apps/hub/`. Valide a configuração com `supabase config validate`. As migrações do Postgres ficam em `supabase/migrations/` a partir da primeira tabela. Para tabelas acessadas pela API, habilite RLS e limite o acesso ao usuário Supabase da conta `thiagoprazeres`.

## Produção

O Cloudflare Pages publica o HTML prerenderizado e as Pages Functions atendem às rotas de autenticação. A configuração do projeto fica em `wrangler.jsonc`. No ambiente de produção do Pages, configure o binding `SUPABASE_PUBLISHABLE_KEY` com `wrangler pages secret put SUPABASE_PUBLISHABLE_KEY --project-name cafeina-hub`.

O OAuth App no GitHub usa `https://jlkaujuqsqjmnhztndbz.supabase.co/auth/v1/callback`. O Supabase autoriza o retorno ao HUB em `https://hub.cafeina.dev.br/auth/github/callback` e ao endereço de teste `https://cafeina-hub.pages.dev/auth/github/callback`. A migração em `supabase/migrations/` cria a função `hub_auth.restrict_signup`, que é chamada pelo hook **Before User Created**.

O workflow [Deploy Cafeína HUB](../../.github/workflows/hub-production.yml) testa, compila e publica o HUB quando uma alteração em `apps/hub/` ou no workflow chega à branch `main`. O secret `CLOUDFLARE_API_TOKEN` do ambiente `hub-production` no GitHub autoriza o deploy no Pages.
