# PROJECT-STATE — Edvânia

**Última atualização:** 2026-12-03  
**Estado global:** Fase 7 concluída anteriormente; revisão e melhorias pontuais registadas na Fase 7.1. Persistência remota, worker e recuperação de produção continuam por validar. WhatsApp (Fase 8) não iniciado.

**Fase atual:** Fase 7.1 (revisão local documentada) / Fase 8 (`NOT_STARTED`).

**Próxima ação permitida:** Rever `docs/reports/PHASE-07.1-REPORT.md` e tratar os riscos pendentes como uma subfase 7.2. **Não há autorização para iniciar a Fase 8.**

---

## Estado real do workspace observado (2026-12-03)
- Projeto modular estruturado em `/app/applet`:
  - `server.ts`, `src/server/api.ts`, `src/server/worker.ts` (entrypoint ainda sem repositório de conversas ligado; ver relatório 7.1), `src/server/app.ts`, `src/server/container.ts` (container persistente ligado a PostgreSQL/PGlite + Storage privado + `AIProviderGateway` + `ConversationEngine` + `DocumentWorkflowService` + `MockOCRProvider`).
  - `src/server/config/env.ts` (validação Zod incluindo `DB_DRIVER`, `DATABASE_URL`, `PGLITE_DATA_DIR`, `STORAGE_DRIVER`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_PROVIDER_MODE`, `GEMINI_API_KEY`, `GEMINI_MODEL`).
  - `supabase/migrations/` (`0001_extensions_and_types.sql` a `0009_documents_ocr_review.sql`) e `supabase/seed.sql` (dados 100% sintéticos).
  - `src/server/db/` (`client.ts` dual `PGlite`/`postgres` com `withAppUser`, `migrator.ts` idempotente + backup/restauro lógico, e `repositories/` PostgreSQL para Identity, Sessions, Memberships, Stores, Audit, Documents/Extractions, Catalog, Inventory, Customers, Orders, Conversations/Memória e Uso/Quotas de IA).
  - `src/server/modules/documents/` (`types.ts`, `validation.ts`, `mock-ocr-provider.ts`, `repository.ts`, `service.ts`, `routes.ts`) + `src/server/modules/storage/` e `src/server/modules/{ai,conversations,identity,stores,catalog,inventory,customers,orders,audit}/` e `src/server/middleware/`.
  - `src/shared/` (`constants.ts`, `permissions.ts`, `auth-schemas.ts`, `catalog-inventory-schemas.ts`, `customers-orders-schemas.ts`, `conversations-ai-schemas.ts`, `documents-schemas.ts`) e `src/client/features/{auth,stores,catalog,inventory,customers,orders,conversations,documents}/`.
  - `tests/unit/*.test.ts` (32 testes unitários) e `tests/integration/*.test.ts` (17 testes de integração multi-tenant, RLS, Storage privado, backup/restauro, concorrência de inventário/encomendas, conversas/memória/worker e documentos/OCR/duplicados).
  - Documentação: `docs/architecture/{DATABASE-ERD,DATA-DICTIONARY,DATA-ACCESS-DECISION}.md`, `docs/operations/BACKUP-RESTORE-RUNBOOK.md`, `.github/workflows/ci.yml`.
- Versões e lockfile verificados: `bun.lock` consistente (`0` vulnerabilidades em auditoria da Fase 3 e `0` novas dependências instaladas nas Fases 4–7), Node `v22.23.5`, TypeScript `7.0.2`, Vite `^8.3.0`, React `^19.0.1`, Biome `^2.6.9`, Vitest `^5.1.2`, Zod `^4.6.7`, `postgres` `4.2.0`, `@electric-sql/pglite` `0.6.1`, `@supabase/supabase-js` `2.120.0`, `@google/genai` `2.32.0`.
- Nenhum serviço externo (Supabase remoto, Meta, Gemini real com billing, OCR pago) ativado; todos os testes executam com `MockAIProvider` e `MockOCRProvider`.

---

## Estado das fases

| Fase | Estado | Observações |
|---|---|---|
| 0 — Introdução e diagnóstico | Concluída | Entregáveis documentais e relatório em `docs/` |
| 1 — Fundação técnica | Concluída | Build, typecheck, Biome lint/format, Vitest (10/10) e arranque API/Worker/Unified verificados |
| 2 — Identidade e multi-tenancy | Concluída | Auth (`scrypt` + sessões `HttpOnly` + CSRF + rate-limit), lojas, convites/memberships, matriz `D-022` aprovada e testes negativos A vs. B |
| 3 — Dados, migrações, RLS e Storage | Concluída | ERD, dicionário, 5 migrações SQL, `FORCE RLS`, views `security_invoker`, Storage privado c/ *magic bytes*, backup/restauro e `25/25` testes Vitest |
| 4 — Lojas, catálogo e inventário | Concluída | Migração `0006`, configurações comerciais da loja, catálogo/variantes/unidades, Inventory Ledger imutável c/ `FOR UPDATE`, confirmação humana, UI e `31/31` testes Vitest |
| 5 — Clientes e encomendas | Concluída | Migração `0007`, política de reserva na aprovação (`D-013`), clientes por loja, encomendas `pending` com snapshot de preço, aprovar/rejeitar/concluir/cancelar com `FOR UPDATE`, RLS `D-022`, UI e `37/37` testes Vitest |
| 6 — Conversação e IA | Concluída | Migração `0008`, base operacional `D-021` (`24h` contexto / `90d` retenção), `AIProviderGateway` c/ `MockAIProvider` + `GeminiProvider` opcional + fallback determinístico, quotas por loja, memória em 3 camadas (`customer_memories`), simulador/número central com confirmação humana e `43/43` testes Vitest |
| 7 — Documentos e OCR | Concluída | Migração `0009`, alinhamento `DOCUMENT_STATUSES`, `MockOCRProvider` (`0 €`), validação aritmética, deteção de duplicados (SHA-256 + referência/total), revisão humana `D-014`, histórico comercial unificado (`RF-19`), RLS `D-022`, UI e `49/49` testes Vitest |
| 7.1 — Revisão e reforço | Verificada localmente | Persistência PGlite, restauro defensivo e acessibilidade do acesso; 50 testes aprovados. Worker e infraestrutura remota permanecem pendentes. |
| 8 — WhatsApp | Não iniciada | Requer validação Meta (Tech Provider/Embedded Signup/+244) |
| 9 — Dashboard integrado | Não iniciada | UI/simulador com ChatCN UI gratuito e dados sintéticos |
| 10 — Testes e piloto | Não iniciada | Requer todos os gates anteriores + revisão legal/APD + backups |

---

## Decisões confirmadas
- Google AI Studio é o ambiente principal de autoria, não runtime obrigatório (`D-001`).
- Supabase é a plataforma alvo de produção/cloud (`D-007`), executando as mesmas migrações SQL padrão localmente em `@electric-sql/pglite` a `0 €` durante o desenvolvimento.
- Acesso a dados (`D-017` — Opção A confirmada): SQL migrations versionadas em `supabase/migrations/` + driver transacional (`postgres` / `PGlite`) + Zod + `@supabase/supabase-js` apenas como adaptador de Storage privado/Auth quando ligado.
- RLS + autorização server-side (`D-008`, `D-026`): `ENABLE` + `FORCE ROW LEVEL SECURITY` em 26 tabelas de domínio, papel aplicacional `edvania_app` sem `BYPASSRLS`, views `security_invoker = true`, `SECURITY DEFINER` restrito apenas a `app_user_has_store_role` (com `search_path` fixo e `EXECUTE` revogado de `PUBLIC`).
- Frontend React + TypeScript (`D-002`), Tailwind CSS 4 + shadcn/ui configurados (`D-003`), Node.js + TypeScript (`D-004`), monólito modular (`D-005`), API e worker separados (`D-006`).
- Meta WhatsApp Cloud API oficial como direção de produção (`D-009`), `AIProviderGateway` com `MockAIProvider` / `GeminiProvider` opcional e fallback determinístico (`D-010`), IA sem SQL livre (`D-011`).
- Matriz final de papéis (`D-022`), política de encomendas/reserva na aprovação (`D-013`) e política base de expiração de contexto e retenção (`D-021` — `24h` contexto ativo, `90d` retenção inicial) aprovadas e aplicadas.
- Nenhum serviço pago ou ação que gere custos sem aprovação explícita (`D-016`).

---

## Questões pendentes de validação
1. Requisitos de Meta Tech Provider, Embedded Signup, revisão de app e elegibilidade de Coexistence para Angola (`+244`).
2. Tarifário vigente e regras atuais de mensagens WhatsApp para Angola (`+244`).
3. Estratégia perante limitações do Supabase Free (pausa aos 7 dias, sem backups automáticos, ausência de região em África) e momento de passagem ao Pro ($25/mês) antes do piloto.
4. Hosting e worker: opções sem cartão vs. Cloud Run (que exige cartão mesmo no *Always Free*), região europeia vs. latência e custos (`D-018`).
5. Fornecedor de OCR/documentos e condições de tratamento de dados (`D-019`).
6. Integração financeira em Angola que possa confirmar pagamentos, se existir e for adequada (`D-020`).
7. Revisão jurídica final dos prazos operacionais de retenção (`90d` configurável em `D-021`) face à Lei n.º 22/11 e obrigações perante a APD (`https://apd.ao/`).

---

## Regras de atualização
No fim de cada fase:
- atualizar estados e evidências;
- listar decisões novas e respetiva justificação;
- registar pendências e riscos;
- indicar exatamente a próxima fase possível;
- manter a próxima fase como não autorizada até aprovação explícita.

Nunca marcar uma fase como concluída apenas porque o código foi gerado. Exigir testes e critérios de aceitação.
