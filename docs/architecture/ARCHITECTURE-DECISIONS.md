# Decisões Arquiteturais — Edvânia (Fase 0)

**Data:** 2026-12-02  
**Estado:** Diagnóstico arquitetural da Fase 0 (baseado na inspeção real do workspace `/app/applet` e documentação oficial consultada em 2026-12-02 / 2026-12-03 UTC)

---

## 1. Capacidades Reais e Limitações do Google AI Studio Build Mode

Fonte verificada: `https://ai.google.dev/gemini-api/docs/aistudio-build-mode` (consultada em 2026-12-02).

### Capacidades confirmadas
- Geração e edição iterativa de aplicações Web full-stack com **React + Vite** no cliente e **Node.js + Express** no servidor (porta `3000`, `vite.middlewares` em desenvolvimento).
- Gestão de dependências npm, ficheiros estáticos e proxy server-side (`/api/*`) para proteger chaves de API (como `GEMINI_API_KEY`).
- Publicação opcional para **Google Cloud Run** através do fluxo integrado do AI Studio.
- Integrações nativas integradas no ambiente para **Cloud SQL (PostgreSQL)** e **Firebase** (Firestore/Auth) quando solicitadas.

### Limitações e atritos detetados face ao `MASTER-PLAN.md`
1. **Processo único no preview do AI Studio vs. API + Worker separados (`D-006`):**
   - O preview do AI Studio executa um único servidor Node (`npm run dev`, ex.: `tsx server.ts`) na porta `3000`. Não gere nativamente dois containers/processos independentes em paralelo (API HTTP + Worker de fila/outbox).
   - **Mitigação proposta:** Manter um monólito modular no mesmo repositório com entrypoints separados para produção portátil (`src/server/api.ts` e `src/server/worker.ts`) e um entrypoint unificado de desenvolvimento local/AI Studio (`server.ts`) ou execução controlada de jobs no preview, sem acoplar a lógica de domínio ao AI Studio.
2. **Supabase não tem provisionamento nativo no AI Studio (`D-007`):**
   - O AI Studio não provisiona projetos Supabase automaticamente. A ligação ao Supabase exige criação manual do projeto pelo utilizador na consola Supabase e configuração manual de variáveis de ambiente / segredos.
   - **Alternativa comparada:** Google Cloud SQL (PostgreSQL) + Firebase Auth têm provisionamento nativo no AI Studio, mas o Cloud SQL exige conta de faturação Google Cloud ativa (cartão) e não inclui Storage integrado no mesmo modelo RLS simples do Supabase. Mantém-se **Supabase como escolha inicial sujeita a validação (`D-007`)**, com revisão explícita na Fase 1/3 se o utilizador preferir outra opção antes de criar schema.
3. **Sem Git local nem histórico automático no starter:**
   - `/app/applet` não possui `.git`. A portabilidade (`D-001`, `R-16`) exige manter scripts padrão (`package.json`), documentação de ambiente (`.env.example`) e sincronização regular com o GitHub fora do AI Studio.
4. **Scaffold existente no workspace:**
   - O workspace já contém React `^19.0.1`, Vite `^8.3.0`, Tailwind CSS `^4.3.3`, Express `^4.21.2`, `@google/genai` `^2.4.0`, `typescript` `7.0.2` e `bun.lock`. Deve ser preservado e evoluído na Fase 1 sem reescritas destrutivas.

---

## 2. Análise de Decisões Técnicas (Justificações e Alternativas)

### AD-01 — Arquitetura de Aplicação: Monólito Modular com Separação Lógica de Domínios
- **Estado:** Confirmada (`D-005`).
- **Alternativas consideradas:** Microsserviços desde o início vs. Monólito modular.
- **Justificação:** Microsserviços prematuros multiplicam custos de infra, complexidade de rede, transações distribuídas e falhas operacionais para uma equipa pequena. Um monólito modular com fronteiras claras por domínio (`DOMAIN-CONTRACTS.md`) permite transações ACID no PostgreSQL e futura extração se necessário.

### AD-02 — Processos API e Worker + Transactional Outbox
- **Estado:** Recomendada (`D-006`).
- **Alternativas consideradas:** Tudo síncrono nos endpoints HTTP vs. Redis/BullMQ vs. PostgreSQL Transactional Outbox + Worker separado.
- **Justificação:** O processamento de webhooks WhatsApp, chamadas a IA e OCR pode demorar vários segundos. O padrão *transactional outbox* em PostgreSQL evita introduzir Redis prematuramente (menos custo e menos dependências), garante atomicidade entre alteração de estado e agendamento do job, e permite correr `worker` em processo separado em produção e de forma compatível no ambiente de desenvolvimento.

### AD-03 — Plataforma de Dados, Auth e Storage (`D-007` — Confirmada com ressalvas)
- **Estado:** Confirmada com ressalvas (revalidar antes da Fase 3).
- **Alternativas consideradas:**
  1. **Supabase Cloud (PostgreSQL + Auth + Storage + RLS)** — escolhido inicialmente.
  2. **Google Cloud SQL (PostgreSQL) + Auth próprio/Firebase + GCS** — integração nativa AI Studio, mas exige cartão desde o dia 1 e maior cola de integração para Storage/RLS.
  3. **PostgreSQL local/Docker em dev + VPS em produção** — portátil, mas perde Auth/Storage geridos.
- **Ressalvas confirmadas nesta Fase 0:**
  - Sem região nativa em África na Supabase Cloud (região mais próxima: Europa).
  - Plano Free pausa após 7 dias sem queries Postgres e não tem backups automáticos.
  - Plano Pro ($25/mês, cartão) necessário antes de qualquer piloto ou uso comercial contínuo.

### AD-04 — UI: Tailwind CSS 4 + shadcn/ui + "ChatCN UI gratuito"
- **Estado:** Confirmada com clarificação necessária (`D-003`).
- **Descoberta na Fase 0:** Existem duas referências distintas para "ChatCN":
  - `leonickson1/chatcn` (GitHub, licença **MIT**, open source gratuito).
  - `chatcn.dev` (kit freemium/source-available: componentes gratuitos para uso em produto final, mas tier Pro pago ~$99 e restrições de redistribuição como kit).
  - Alternativa oficial: primitivos de chat do `shadcn/ui` ou `jakobhoeg/shadcn-chat` (MIT).
- **Recomendação:** Adotar componentes compatíveis com **MIT** (`leonickson1/chatcn` ou primitivos oficiais `shadcn/ui`) e testar na Fase 1 a compatibilidade real com **React 19.0.1** e **Tailwind CSS 4.3.3**.

### AD-05 — Acesso a Dados / ORM (`D-017` — Pendente)
- **Estado:** Pendente (decidir na Fase 1 / antes da Fase 3).
- **Opções a comparar na Fase 1:**
  1. **SQL Migrations puras (Supabase CLI / `node-pg-migrate`) + driver `pg` / `postgres.js` com queries parametrizadas + Zod** — controlo total de RLS, `SECURITY INVOKER`, CTEs e transações atómicas de ledger; zero magia opaca.
  2. **Drizzle ORM + SQL migrations** — tipagem TypeScript forte, leve e próximo do SQL, requer cuidado com políticas RLS e compatibilidade com `typescript 7.0.2`.
  3. **Supabase JS SDK no servidor** — conveniente para Auth/Storage, mas em lógica transacional complexa (ledger, lock otimista/pessimista, outbox) o acesso SQL direto em transação é superior.
- **Recomendação preliminar:** SQL migrations versionadas como fonte de verdade do schema/RLS + cliente SQL transacional no backend (ex.: `postgres` ou Drizzle sobre SQL), usando Supabase client apenas para Auth/Storage (ou via adaptadores).

### AD-06 — Gestão de Pacotes e TypeScript no Workspace (`Pendente para Fase 1`)
- **Observação real:** O starter contém `bun.lock` e `typescript: ^7.0.2`, enquanto os scripts de `package.json` são padrão npm (`npm run dev/build/lint`) e Node está em `v22.23.5`.
- **Recomendação:** Na Fase 1, testar compatibilidade de `typescript 7.0.2` com o ecossistema (ESLint, Vitest, Zod, shadcn) e padronizar o lockfile versionado conforme o gestor utilizado no CI (ex.: `package-lock.json` com `npm ci` ou `bun.lock` consistente).

### AD-07 — AI Provider Gateway (`D-010`)
- **Estado:** Confirmada.
- **Desenho:** Interface interna `AIProvider` com roteamento por tarefa (`intent`, `reply`, `classify`, `extract`, `summarize`), budgets de tokens/latência, validação de saída por Zod, `MockAIProvider` obrigatório para testes sem custo/rede, e `GeminiProvider` usando `@google/genai` exclusivamente no servidor.
- **Regra de privacidade:** O Free Tier do Gemini permite uso de dados pela Google para melhoria de produtos; logo, **nunca** enviar dados pessoais ou documentos reais no Free Tier.

---

## 3. Estrutura Proposta de Repositório (para a Fase 1)

Estrutura modular e portátil fora do AI Studio, preservando os ficheiros base do starter:

```text
/
├── docs/                          # Documentação técnica, governança, relatórios (Fase 0+)
├── src/
│   ├── client/                    # Frontend React + TypeScript (ou src/ adaptado do Vite)
│   │   ├── app/                   # Rotas, layout, providers
│   │   ├── components/            # UI base (shadcn/ui), chat (ChatCN), comuns
│   │   ├── features/              # Módulos por domínio (stores, catalog, inventory, orders, docs, chat)
│   │   └── lib/                   # Cliente HTTP, formatação AOA/Africa-Luanda
│   ├── server/                    # Backend Node.js + TypeScript (Express / HTTP)
│   │   ├── config/                # Validação estrita de env vars (Zod)
│   │   ├── modules/               # Domínios isolados (identity, stores, catalog, inventory, orders, conversations, ai, documents, whatsapp, audit, usage)
│   │   ├── jobs/                  # Handlers assíncronos e transactional outbox
│   │   ├── api.ts                 # Entrypoint HTTP standalone (produção)
│   │   └── worker.ts              # Entrypoint worker standalone (produção)
│   └── shared/                    # Contratos Zod, tipos, constantes (AOA, estados) partilhados
├── server.ts                      # Entrypoint dev unificado para AI Studio (Express + vite.middlewares na porta 3000)
├── supabase/                      # Migrations SQL versionadas, policies RLS e seeds sintéticos (Fase 3)
├── tests/                         # Testes unitários, integração, isolamento e E2E (Vitest + Playwright)
└── .github/workflows/             # CI sem deploy automático (lint, typecheck, test, build)
```

*(Nota: Na Fase 1 avaliar-se-á manter `src/App.tsx` e `src/main.tsx` na raiz de `src/` ou ajustar `index.html` minimamente para evitar quebrar o `vite.config.ts` do AI Studio.)*
