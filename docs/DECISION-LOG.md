# Decision Log — Edvânia

**Última atualização:** 2026-12-03 (Fase 7)

| ID | Decisão | Estado | Observação / Evidência (Fase 0–3) |
|---|---|---|---|
| D-001 | Google AI Studio como ambiente principal de autoria | Confirmada | Workspace portátil com scripts padrão, `server.ts` compatível e CI fora do AI Studio |
| D-002 | React + TypeScript no frontend | Confirmada | React `^19.0.1`, Vite `^8.3.0`, TypeScript `7.0.2` validados |
| D-003 | Tailwind 4 + shadcn/ui + ChatCN UI gratuito | Confirmada | Tailwind 4 + shadcn/ui configurados na Fase 1; `leonickson1/chatcn` (MIT) adiado para fases com chat |
| D-004 | Node.js + TypeScript no backend | Confirmada | Node `v22.23.5` + Express `^4.21.2` + `tsx` |
| D-005 | Monólito modular | Confirmada | Separação lógica `src/client`, `src/server`, `src/shared` |
| D-006 | API e worker em processos separados | Confirmada | `src/server/api.ts` e `src/server/worker.ts` independentes + `server.ts` unificado para preview AI Studio |
| D-007 | Supabase como plataforma alvo com execução local em PGlite a 0 € | Confirmada (Fase 3) | Migrações SQL compatíveis com Postgres 15+/Supabase testadas via `@electric-sql/pglite` a 0 €; ligação remota opcional via `DATABASE_URL` e revisão Free vs. Pro antes do piloto |
| D-008 | RLS + autorização de backend | Confirmada (Fase 3) | `ENABLE` + `FORCE ROW LEVEL SECURITY` em 25 tabelas de domínio e testes negativos `SELECT/INSERT/UPDATE/DELETE` sob `edvania_app` |
| D-009 | Meta Cloud API oficial | Direção confirmada | Onboarding/Tech Provider, tarifário `+244` e Coexistence pendentes |
| D-010 | AI Provider Gateway | Confirmada (Fase 6) | `AIProviderGateway` com `MockAIProvider` por omissão em testes/sem chave, `GeminiProvider` opcional server-side (`gemini-4-hydrogen`), fallback determinístico automático, metering por loja e quotas configuráveis |
| D-011 | IA não executa SQL nem ações sem validação | Obrigatória | Saídas estruturadas validadas por Zod + revalidação server-side + bloqueio de prompt injection + propostas com confirmação humana obrigatória |
| D-012 | Inventory Ledger | Recomendada | Movimentos imutáveis |
| D-013 | Encomendas pendentes até aprovação e reserva na aprovação | Confirmada (Fase 5) | Encomenda nasce `pending` com snapshot de preço sem prender stock; aprovação (`Owner`/`Manager`) reserva `quantity_reserved` via `FOR UPDATE`; conclusão debita movimento `'sale'`; cancelamento pós-aprovação liberta reserva |
| D-014 | Documentos sujeitos a revisão humana | Confirmada | OCR não autentica pagamentos |
| D-015 | Dados de teste sintéticos | Obrigatória | Obrigatório nas Fases 1–9 e primeiro teste integrado |
| D-016 | Fases com aprovação individual | Confirmada | Cada fase exige pedido explícito |
| D-017 | ORM/abordagem de acesso a dados | Confirmada (Fase 3 — Opção A) | Migrações SQL versionadas (`supabase/migrations/`) + cliente SQL transacional (`postgres` / `PGlite`) + Zod + `@supabase/supabase-js` restrito a Storage privado (`DATA-ACCESS-DECISION.md`) |
| D-018 | Hosting/worker de produção | Pendente | Cloud Run exige cartão mesmo no Always Free; comparar alternativas e latência para Angola |
| D-019 | OCR/document AI | Confirmada (Fase 7 — base gratuita) | Interface `OCRProvider` implementada com `MockOCRProvider` determinístico a `0 €`, validação aritmética, deteção de duplicados e revisão humana `D-014`; fornecedor externo pago só será avaliado após autorização antes do piloto |
| D-020 | Provider de pagamentos/verificação | Pendente | Não selecionar sem evidência |
| D-021 | Retenção e eliminação de dados | Confirmada (Fase 6 — base operacional) | Contexto ativo de conversa expira após `24h` de inatividade (`conversationContextTtlHours = 24`, configurável `1–168h` em `StoreSettings`) preservando o histórico; retenção inicial de mensagens e logs de `90` dias (`messageRetentionDays = 90`, configurável `7–730d`) com purga dedicada; revisão jurídica final (Lei n.º 22/11 e APD Angola) mantida para a Fase 10 |
| D-022 | Matriz final de papéis | Confirmada (Fase 2) | Aprovada: `Staff` não aprova encomendas; `Staff` apenas faz upload de documentos; apenas `Owner` gere membros (`src/shared/permissions.ts`) |
| D-023 | Preservar scaffold AI Studio e governança em `docs/` | Confirmada | Aplicado nas Fases 0–2 sem perda de configuração AI Studio |
| D-024 | Tooling TS 7.0.2 (`@biomejs/biome`) e lockfile (`bun.lock`) | Confirmada (Fase 1) | `@biomejs/biome` + `tsc --noEmit` + Vitest 5 validados com `typescript 7.0.2`; CI configurado com `bun install --frozen-lockfile` |
| D-025 | Identidade e multi-tenancy da Fase 2 com repositórios assíncronos + `scrypt` + sessões `HttpOnly` | Confirmada (Fase 2) | Contratos assíncronos (`Promise<...>`) em memória, `node:crypto` `scrypt`, CSRF, rate-limit e auditoria sem serviços externos (`0 €`), prontos para ligar a Postgres/RLS na Fase 3 |
| D-026 | Segurança SQL (RLS, `security_invoker`, `SECURITY DEFINER` mínimo) e Storage privado | Confirmada (Fase 3) | Views com `security_invoker=true`; `SECURITY DEFINER` restrito apenas a `app_user_has_store_role` (`search_path` fixo, `EXECUTE` revogado de `PUBLIC`); Storage valida *magic bytes*, path confinement e URLs assinados curtos |
