# Changelog

## 1.7.1 — 2026-12-03 (Fase 7.1 — Revisão e reforço)
- PGlite usa `.data/pglite` por omissão, com `:memory:` explícito para testes; teste de fecho e reabertura verifica persistência local.
- Restauro de snapshot exige destino vazio, verifica versão, tabelas e colunas e rejeita dados inválidos sem apagar dados existentes; ligação é fechada se as migrações falharem.
- Ajustada a acessibilidade e o preenchimento automático do formulário de acesso usando os componentes shadcn/ui já existentes.
- Verificações locais: 50 testes, typecheck, lint, formatação, build e lockfile congelado aprovados. Limitações de backup, worker e produção registadas em `docs/reports/PHASE-07.1-REPORT.md`.

## 1.7.0 — 2026-12-03 (Fase 7 Concluída)
- Implementados o pipeline documental privado, OCR estruturado gratuito, revisão humana (`D-014`) e histórico comercial unificado (`RF-19`) mantendo `0 €` de custo e zero novas dependências externas:
  - Migração aditiva `supabase/migrations/0009_documents_ocr_review.sql`: extensão de `documents` (`related_order_id`, `reviewed_by_user_id`, `reviewed_at`, `review_note`, `duplicate_of_document_id` + índices) e `document_extractions` (`arithmetic_valid`, `arithmetic_warnings`, `duplicate_signals`, `review_decision`, `review_note`), além da atualização segura da view `v_store_financial_documents` com `WITH (security_invoker = true)`.
  - Alinhamento de `DOCUMENT_STATUSES` em `src/shared/constants.ts` com o enum SQL (`uploaded`, `extracted`, `pending_review`, `approved`, `rejected`), adição de `DOCUMENT_TYPES` (incluindo `purchase_note`) e contratos Zod em `src/shared/documents-schemas.ts`.
  - Pipeline OCR e validação (`src/server/modules/documents/`): interface `OCRProvider` com `MockOCRProvider` determinístico a `0 €`, sanitização contra *prompt injection* e HTML no texto extraído (`sanitizeOcrText`), verificação aritmética determinística (linhas, subtotal, IVA e total com tolerância de `0.02 AOA`) e deteção de duplicados por hash SHA-256 e `(referenceNumber, totalAoa)`.
  - Revisão humana estrita (`D-014` + `D-022`): endpoints `GET /documents/:documentId`, `POST /documents/:documentId/extract`, `POST /documents/:documentId/review` e `GET /commercial-history`; aprovar documentos nunca altera stock nem confirma pagamentos automaticamente (`confirmed`), podendo apenas sinalizar uma encomenda `unpaid` ligada a `payment_proof` para `pending_review`; `Staff` continua restrito a envio isolado (`documents:upload`), sem acesso a listagem, downloads assinados, extrações OCR ou entradas `document` do histórico comercial.
  - Persistência PostgreSQL/PGlite (`PgDocumentRepository`, `PgDocumentExtractionRepository`, `PgOrderRepository.markPaymentPendingReview`) sob `FORCE RLS` e inclusão de `customer_memories` no snapshot de backup/restauro (`migrator.ts`).
  - UI operacional (`DocumentsPanel.tsx` + separador `Documentos & Histórico` em `StoreWorkspace.tsx`) com envio seguro, inspeção OCR, alertas aritméticos/duplicados, revisão humana e histórico comercial filtrável.
  - Suite completa aprovada (`49/49` testes em 21 ficheiros Vitest), incluindo `documents-ocr.test.ts`, `documents-api.test.ts` e `documents-rls.test.ts`.

## 1.6.0 — 2026-12-03 (Fase 6 Concluída)
- Implementados o motor conversacional, memória em 3 camadas, AI Provider Gateway e controlo de quotas/fallback (Fase 6) mantendo `0 €` de custo e zero novas dependências externas:
  - Migração aditiva `supabase/migrations/0008_conversations_ai_quotas.sql`: extensão de `conversations` (`merchant_user_id`, `memory_summary`, `pending_action`, `handoff_reason`, `last_message_at`, `retention_expires_at` e índices de expiração), criação da tabela `customer_memories` com `ENABLE + FORCE ROW LEVEL SECURITY`, policies `usage_quotas_insert_lead`/`usage_quotas_update_lead` alinhadas com `D-022` e `GRANT UPDATE` em `outbox_jobs` para `edvania_app`.
  - Política operacional `D-021` em `StoreSettings` (`conversationContextTtlHours = 24`, configurável `1–168h`; `messageRetentionDays = 90`, configurável `7–730d`), com expiração automática no motor e em `runWorkerTick`, além de purga explícita de retenção vencida sem perder histórico quando apenas o contexto ativo expira.
  - `AIProviderGateway` (`src/server/modules/ai/`): normalização de mensagens, proteção determinística contra *prompt injection* e tentativas de SQL livre (`TM-04`), `MockAIProvider` por omissão em testes/ausência de chave, `GeminiProvider` opcional server-side (`gemini-4-hydrogen` via `@google/genai` existente), validação estrita de grounding no catálogo/encomendas da loja, fallback determinístico automático em indisponibilidade/erro/offline e metering transacional com `softLimit`/`hardLimit` por loja (`ai_requests_daily`, `ai_tokens_monthly`).
  - `ConversationEngine` (`src/server/modules/conversations/`, `pg-conversation-repository.ts`, `pg-ai-usage-repository.ts`): simulador e canal central do comerciante (`central_whatsapp`), consulta rápida read-only (`POST /conversations/central-query`), memória em 3 camadas (`messages`, `active_context` com TTL, `customer_memories`), encaminhamento humano (`handoff`) e propostas estruturadas (`create_pending_order`, `inventory_movement`, `order_decision`) sempre sujeitas a confirmação humana explícita e revalidação `D-022`.
  - UI operacional (`ConversationsPanel.tsx`, `StoreSettingsPanel.tsx`, `StoreWorkspace.tsx`) com separador `Conversas & IA`, simulador de cliente/número central, confirmação/cancelamento de propostas e gestão de quotas para `Owner`/`Manager`.
  - Suite completa aprovada (`43/43` testes em 18 ficheiros Vitest), incluindo testes de guardrails, quotas/fallback, RBAC `D-022`, worker e RLS em `PGlite`.

## 1.5.0 — 2026-12-03 (Fase 5 Concluída)
- Implementada a gestão comercial de clientes e encomendas (Fase 5) mantendo `0 €` de custo e zero novas dependências externas:
  - Migração aditiva `supabase/migrations/0007_customers_orders_enhancements.sql`: índice único parcial `uq_customers_store_whatsapp` em `customers`; colunas `order_code`, `notes`, `decision_reason`, `completed_at`, `cancelled_at` e `idempotency_key` (`uq_orders_store_idempotency`) em `orders`; snapshots `product_name_snapshot`, `variant_label_snapshot` e `unit_snapshot` em `order_items`.
  - Alinhamento de `PAYMENT_STATUSES` em `src/shared/constants.ts` com o enum SQL (`unpaid`, `pending_review`, `confirmed`, `refunded`) e formalização de `ALLOWED_ORDER_TRANSITIONS`.
  - Módulo de Clientes (`src/server/modules/customers/`, `pg-customer-repository.ts`): criação, edição, pesquisa, unicidade de telefone E.164 e ID WhatsApp por loja, eliminação restrita a `Owner` (`D-022`) e isolamento via RLS `db.withAppUser`.
  - Módulo de Encomendas (`src/server/modules/orders/`, `pg-order-repository.ts`) com política de reserva na aprovação confirmada (`D-013` / Questão 9): criação exclusivamente em `pending` com cálculo server-side de `unit_price_snapshot_aoa` e `total_aoa`; aprovação/rejeição/cancelamento/conclusão restritos a `Owner`/`Manager` (`D-022`); bloqueio `SELECT ... FOR UPDATE` ordenado por `variant_id` impedindo *overselling* e dupla aprovação; conclusão debita `quantity_on_hand` + `quantity_reserved` gerando movimento imutável `'sale'` no ledger; cancelamento pós-aprovação liberta a reserva.
  - UI operacional (`CustomersPanel.tsx`, `OrdersPanel.tsx`, `StoreWorkspace.tsx`) com separadores `Clientes` e `Encomendas`, valores `tabular-nums` em `Kz`, filtros por estado e controlo por permissões.
  - Suite completa aprovada (`37/37` testes em 15 ficheiros Vitest), incluindo concorrência de aprovação e RLS em `PGlite`.

## 1.4.0 — 2026-12-03 (Fase 4 Concluída)
- Implementada a gestão operacional de lojas, catálogo e inventário ledger (Fase 4) mantendo `0 €` de custo e zero novas dependências externas:
  - Migração aditiva `supabase/migrations/0006_catalog_inventory_enhancements.sql`: adição de `label`, `barcode` e `low_stock_threshold` em `product_variants`; `reference_movement_id`, `idempotency_key` e restrição `CHECK (new_balance = previous_balance + quantity_delta)` em `inventory_movements`.
  - Perfil e configurações comerciais da loja (`StoreSettings`): telefone, localização, fuso horário IANA validado, limiar padrão de stock baixo, limiar de entrada sensível e política de confirmação em saídas (`PATCH /api/stores/:storeId` restrito a `Owner`/`Manager`).
  - Módulo de Catálogo (`src/server/modules/catalog/`, `pg-catalog-repository.ts`): categorias, produtos, múltiplas variantes com unidade explícita (discretas inteiras vs. contínuas até 3 decimais), SKU/código únicos por loja, preço em `AOA` (`Kz`) e disponibilidade (`active`/`draft`/`archived` e `isActive`), aplicando RLS via `db.withAppUser` e permissões `D-022`.
  - Módulo de Inventário Ledger (`src/server/modules/inventory/`, `pg-inventory-repository.ts`): entradas, saídas, ajustes manuais e correções compensatórias imutáveis com `SELECT ... FOR UPDATE` sobre `inventory_balances`, proteção contra saldo negativo e violação de stock reservado, `idempotencyKey`, deteção de conflito de saldo (`STALE_BALANCE_CONFLICT`) e pré-visualização + confirmação humana obrigatória para movimentos sensíveis (`CONFIRMATION_REQUIRED`).
  - UI operacional (`StoreSettingsPanel.tsx`, `CatalogPanel.tsx`, `InventoryPanel.tsx`, `StoreWorkspace.tsx`) com tabelas numéricas `tabular-nums`, formatação de datas no fuso da loja e confirmação humana explícita.
  - Suite completa aprovada (`31/31` testes em 12 ficheiros Vitest), incluindo concorrência real sobre `PGlite`, integridade matemática SQL, RLS `D-022` e isolamento multi-tenant.

## 1.3.0 — 2026-12-02 (Fase 3 Concluída)
- Implementados o modelo de dados versionado, Row Level Security (RLS), Storage privado e procedimento de backup/restauro (Fase 3) mantendo `0 €` de custo e zero serviços externos ligados:
  - Decisão `D-017` confirmada (Opção A: SQL migrations versionadas + cliente SQL transacional `postgres`/`PGlite` + Zod + `@supabase/supabase-js` apenas como adaptador de Storage privado) e `D-007` operacionalizado com `@electric-sql/pglite` local.
  - Documentação de arquitetura e operação: `docs/architecture/DATABASE-ERD.md`, `docs/architecture/DATA-DICTIONARY.md` e `docs/operations/BACKUP-RESTORE-RUNBOOK.md`.
  - Migrações SQL idempotentes (`supabase/migrations/0001` a `0005`) cobrindo tipos, identidade, sessões, lojas, memberships, catálogo, inventário ledger, clientes, encomendas, conversas/IA, documentos, WhatsApp/webhooks, outbox, auditoria e quotas, mais `supabase/seed.sql` estritamente sintético.
  - Segurança Postgres: `ENABLE` + `FORCE ROW LEVEL SECURITY` em 25 tabelas de domínio, papel `edvania_app` sem `BYPASSRLS`, revogação de `PUBLIC`/`anon`, views com `security_invoker = true` e políticas por operação (`SELECT`, `INSERT`, `UPDATE` com `USING` + `WITH CHECK`, `DELETE`) alinhadas com `D-022`.
  - Camada DB e repositórios Postgres (`src/server/db/client.ts`, `migrator.ts`, `repositories/pg-*-repository.ts`) ligados em `src/server/container.ts`, `server.ts` e `src/server/api.ts`.
  - Storage privado (`src/server/modules/storage/`): validação MIME + extensão + *magic bytes*, limite 10 MB, chave gerada pelo servidor, path confinement, URLs assinados HMAC curtos, rotas protegidas por `D-022` (`Staff` só upload; `Owner`/`Manager` leitura/download) e adaptador Supabase Storage.
  - Testes completos aprovados (`25/25` em 9 ficheiros Vitest), incluindo testes negativos RLS sob papel restrito, isolamento de Storage privado e ensaio completo de backup/restauro em ambiente não produtivo.

## 1.2.0 — 2026-12-02 (Fase 2 Concluída)
- Implementada a camada de identidade, memberships, multi-tenancy e autorização (Fase 2) mantendo `0 €` de custo e sem serviços externos:
  - Matriz de papéis e permissões aprovada (`D-022`) em `docs/security/ROLE-PERMISSION-MATRIX.md` e `src/shared/permissions.ts` (`owner`, `manager`, `staff`, `viewer`) + validação Zod em `src/shared/auth-schemas.ts`.
  - Backend de identidade (`src/server/modules/identity/`): hashing `node:crypto` `scrypt` com salt aleatório e comparação `timingSafeEqual`, sessões opacas com cookie `HttpOnly`/`SameSite=Lax`, recuperação de palavra-passe com token hasheado de uso único e revogação de sessões ativas.
  - Middleware de segurança (`src/server/middleware/` + `identity/middleware.ts`): `requireAuth`, `requireStoreMembership`, `requirePermission`, validação CSRF via `X-CSRF-Token`, `asyncHandler` e rate limiting em memória para endpoints sensíveis.
  - Gestão multi-loja e memberships (`src/server/modules/stores/`): criação/consulta/atualização de lojas, alternância de loja ativa validada no servidor, convites com hash de token, aceitação com correspondência de email, alteração de papel, remoção imediata de membership e guarda contra remoção/rebaixamento do último `Owner`.
  - Auditoria de segurança (`src/server/modules/audit/service.ts`) para eventos de login, logout, reset, criação de loja, troca de loja ativa e alterações de membros.
  - UI de autenticação e workspace multi-loja (`AuthPanel.tsx`, `StoreWorkspace.tsx`, `api-client.ts`, `App.tsx`).
  - Testes unitários e de integração (`18/18` aprovados em 6 ficheiros Vitest) validando isolamento Loja A vs. Loja B, troca de loja ativa sem escalada de privilégios, bloqueio imediato pós-remoção e proteção do último `Owner`.
  - Relatório e governança atualizados (`docs/reports/PHASE-02-REPORT.md`, `docs/PROJECT-STATE.md`, `docs/DECISION-LOG.md`).

## 1.1.0 — 2026-12-02 (Fase 1 Concluída)
- Implementada a fundação técnica portátil do projeto Edvânia:
  - Identidade sincronizada em `metadata.json` e `index.html` (`lang="pt"`, Edvânia).
  - Estrutura modular `src/shared/`, `src/client/`, `src/server/` e `server.ts` (Express + Vite middlewares na porta `3000`, com entrypoints separados `src/server/api.ts` e `src/server/worker.ts`).
  - Validação estrita de configuração/ambiente com Zod (`src/server/config/env.ts`) e `.env.example` apenas com placeholders.
  - UI base React 19 + Tailwind CSS v4 + shadcn/ui (`components.json`, `Button`, `Card`, `src/index.css`, `src/App.tsx`).
  - Qualidade e CI configurados: `@biomejs/biome` (lint + formatação), `tsc --noEmit`, Vitest + Supertest (`10/10` testes aprovados) e `.github/workflows/ci.yml` sem deploy automático.
  - Documentação técnica adicionada: `docs/DEVELOPMENT.md`, `docs/architecture/DATA-ACCESS-DECISION.md` (`D-017`), `docs/reports/PHASE-01-REPORT.md`.

## 1.0.1 — 2026-12-02 (Fase 0 Concluída)
- Executada a Fase 0 (diagnóstico e especificação) sem alteração de código ou dependências da aplicação.
- Criada estrutura de documentação em `docs/` e atualizados os registos de governança.

## 1.0.0 — 2026-12-02
- Criado pacote inicial de implementação faseada.
