# Relatório de Fase — Fase 3: Base de Dados, RLS e Storage

**Data:** 2026-12-02  
**Branch/commit:** Sem repositório Git local no workspace `/app/applet` (ficheiros prontos para commit)  
**Estado:** COMPLETED

---

## Âmbito autorizado
- Confirmar `D-017` (Opção A: SQL migrations versionadas + driver SQL transacional `postgres`/`PGlite` + Zod + `@supabase/supabase-js` apenas para Storage) e `D-007` (execução local autónoma a `0 €` via `@electric-sql/pglite` compatível com PostgreSQL 15+ / Supabase).
- Produzir ERD, dicionário de dados e runbook de backup/restauro.
- Criar migrações SQL versionadas (`0001` a `0005`), `ENABLE` + `FORCE ROW LEVEL SECURITY` em todas as tabelas expostas, policies `SELECT`, `INSERT`, `UPDATE` (`USING` + `WITH CHECK`), `DELETE`, views `security_invoker = true` e políticas SQL para bucket privado `store-documents`.
- Implementar cliente SQL dual (`PGlite` / `postgres`), runner de migrações, repositórios PostgreSQL e serviço/rotas de Storage privado com validação MIME/*magic bytes*, path confinement e URLs assinados curtos.
- Executar testes de migrações, RLS negativa cross-tenant, isolamento de Storage e ensaio de backup/restauro em ambiente não produtivo, mantendo custos a `0 €`.

---

## Alterações realizadas
- **Dependências instaladas (em chamada única):** `postgres`, `@electric-sql/pglite`, `@supabase/supabase-js` (`bun audit`: 0 vulnerabilidades em 324 pacotes).
- **Documentação de dados e operação:** `docs/architecture/DATABASE-ERD.md`, `docs/architecture/DATA-DICTIONARY.md`, `docs/operations/BACKUP-RESTORE-RUNBOOK.md`.
- **Schema SQL e RLS (`supabase/`):**
  - `supabase/migrations/0001_extensions_and_types.sql`
  - `supabase/migrations/0002_identity_stores_audit.sql`
  - `supabase/migrations/0003_core_commerce_schema.sql`
  - `supabase/migrations/0004_rls_policies_and_views.sql`
  - `supabase/migrations/0005_private_storage_policies.sql`
  - `supabase/seed.sql` (dados 100% sintéticos `@edvania.test`)
- **Camada DB e Storage (`src/server/`):**
  - `src/server/config/env.ts` e `.env.example` (variáveis opcionais `DB_DRIVER`, `DATABASE_URL`, `PGLITE_DATA_DIR`, `STORAGE_DRIVER`, `STORAGE_LOCAL_DIR`, placeholders Supabase server-side).
  - `src/server/db/client.ts` (`PGlite` + `postgres.js` + `withAppUser` sob `SET LOCAL ROLE edvania_app`).
  - `src/server/db/migrator.ts` (`runMigrations`, `applySeedSql`, `exportDatabaseSnapshot`, `restoreDatabaseSnapshot`).
  - `src/server/db/repositories/` (`helpers.ts`, `pg-identity-repository.ts`, `pg-membership-repository.ts`, `pg-store-repository.ts`, `pg-audit-repository.ts`, `pg-document-repository.ts`).
  - `src/server/modules/storage/` (`types.ts`, `service.ts`, `routes.ts`), `src/server/container.ts`, `src/server/app.ts`, `server.ts`, `src/server/api.ts`, `src/server/modules/audit/service.ts`, `.gitignore`.
- **Testes:** `tests/integration/db-migrations-rls.test.ts`, `tests/integration/storage-isolation.test.ts`, `tests/integration/backup-restore.test.ts`, e atualização de `tests/unit/env.test.ts`.

---

## Ficheiros alterados e criados
- **Alterados:** `package.json`, `bun.lock`, `.gitignore`, `.env.example`, `src/server/config/env.ts`, `src/server/modules/audit/service.ts`, `src/server/container.ts`, `src/server/app.ts`, `server.ts`, `src/server/api.ts`, `tests/unit/env.test.ts`, `docs/PROJECT-STATE.md`, `docs/DECISION-LOG.md`, `docs/RISK-REGISTER.md`, `docs/CHANGELOG.md`
- **Criados:** `docs/architecture/DATABASE-ERD.md`, `docs/architecture/DATA-DICTIONARY.md`, `docs/operations/BACKUP-RESTORE-RUNBOOK.md`, `supabase/migrations/0001_extensions_and_types.sql`, `supabase/migrations/0002_identity_stores_audit.sql`, `supabase/migrations/0003_core_commerce_schema.sql`, `supabase/migrations/0004_rls_policies_and_views.sql`, `supabase/migrations/0005_private_storage_policies.sql`, `supabase/seed.sql`, `src/server/db/client.ts`, `src/server/db/migrator.ts`, `src/server/db/repositories/helpers.ts`, `src/server/db/repositories/pg-identity-repository.ts`, `src/server/db/repositories/pg-membership-repository.ts`, `src/server/db/repositories/pg-store-repository.ts`, `src/server/db/repositories/pg-audit-repository.ts`, `src/server/db/repositories/pg-document-repository.ts`, `src/server/modules/storage/types.ts`, `src/server/modules/storage/service.ts`, `src/server/modules/storage/routes.ts`, `tests/integration/db-migrations-rls.test.ts`, `tests/integration/storage-isolation.test.ts`, `tests/integration/backup-restore.test.ts`, `docs/reports/PHASE-03-REPORT.md`

---

## Testes executados

| Comando / Cenário | Resultado | Evidência |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | Passou | Exit code 0 (0 erros TypeScript 7.0.2) |
| `npm run lint:code` (`biome lint src server.ts tests`) | Passou | Exit code 0 (`Checked 55 files ... No fixes applied`, 0 warnings) |
| `npm run format:check` (`biome format src server.ts tests`) | Passou | Exit code 0 (`Checked 55 files ... No fixes applied`) |
| `npm test` (`vitest run`) | Passou | 9 ficheiros, 25/25 testes aprovados (`db-migrations-rls.test.ts`: 4, `storage-isolation.test.ts`: 1, `backup-restore.test.ts`: 1, `auth-multitenancy.test.ts`: 3, `memberships-security.test.ts`: 1, `health.test.ts`: 5, `env.test.ts`: 4, `permissions.test.ts`: 4, `worker.test.ts`: 2) |
| `bun install --frozen-lockfile --dry-run` e `bun audit` | Passou | Lockfile consistente; `No vulnerabilities found (checked 324 packages)` |
| Auditoria de segredos em `src/client` | Passou | `CLIENT_BUNDLE_CLEAN` (sem chaves ou segredos de DB/Storage no frontend) |
| `compile_applet` e `lint_applet` | Passou | Build Vite e typecheck concluídos com êxito antes do encerramento da fase |

---

## Critérios de aceitação (`phases/PHASE-03-DATABASE-RLS-STORAGE.md`)

| Critério | Estado | Evidência |
|---|---|---|
| Migrações reproduzíveis | Cumprido | `runMigrations` aplica `0001`–`0005` de forma limpa numa instância vazia e ignora na segunda execução com verificação SHA-256 |
| Sem tabela exposta sem RLS e grants revistos | Cumprido | Verificação em `pg_class`/`pg_tables` confirma `relrowsecurity = true` e `relforcerowsecurity = true` em todas as 25 tabelas de domínio; `PUBLIC` revogado; `edvania_app` com `rolsuper = false` e `rolbypassrls = false`; views `v_user_active_stores` e `v_store_financial_documents` com `security_invoker=true` |
| Policies `SELECT/INSERT/UPDATE/DELETE` verificadas | Cumprido | Testes negativos sob `SET LOCAL ROLE edvania_app` comprovam isolamento total Loja A vs. Loja B e enforcement da matriz `D-022` (`Staff` só faz `INSERT` em `documents` e não aprova `orders`; `Manager` não gere `store_memberships`; `audit_logs` imutável) |
| `UPDATE` com `USING` e `WITH CHECK` | Cumprido | Tentativa de alterar `store_id` de produto da Loja A para Loja B via `UPDATE` é rejeitada por RLS (`WITH CHECK`), e atualização de registo da Loja B devolve 0 linhas |
| Storage não permite enumerar ou descarregar ficheiros de outra loja | Cumprido | `tests/integration/storage-isolation.test.ts` valida bloqueio `403`/`404` entre Loja A e Loja B, negação a `Staff` na listagem/download (`D-022`), rejeição de *magic bytes* falsos e path traversal |
| Restauro demonstrado num ambiente não produtivo | Cumprido | `tests/integration/backup-restore.test.ts` exporta snapshot completo com dados sintéticos, restaura noutra instância limpa migrada e valida preservação dos dados e das policies RLS |

---

## Segurança e dados
- Justificação documentada de `SECURITY DEFINER`: usada exclusivamente na função auxiliar somente-leitura `public.app_user_has_store_role(UUID, public.store_role[])` para evitar recursão infinita de RLS ao consultar `public.store_memberships`, com `SET search_path = pg_catalog, public`, `STABLE` e `REVOKE ALL FROM PUBLIC`.
- Todas as queries aplicacionais usam parâmetros posicionais (`$1`, `$2`, ...), sem concatenação de input não confiável.
- Armazenamento privado valida tipo MIME, extensão, tamanho (`<= 10 MiB`) e *magic bytes*, gera caminho opaco no servidor e confina paths com `path.resolve` + verificação de prefixo.

---

## Custos e serviços externos
- **Custo na Fase 3:** `0 €`.
- Nenhum projeto Supabase remoto, Cloud SQL pago ou serviço com cartão foi ligado ou ativado.

---

## Problemas, limitações e dívida técnica
- O container atual não dispõe do binário nativo `pg_dump`/`pg_restore` nem de Docker; por isso, o ensaio automatizado de backup/restauro foi executado via snapshot lógico em PostgreSQL embebido (`PGlite`), mantendo o procedimento oficial `pg_dump`/`pg_restore` documentado em `docs/operations/BACKUP-RESTORE-RUNBOOK.md` para ambientes com PostgreSQL/Supabase remoto.
- A execução real das policies `storage.objects` contra o serviço gerido do Supabase Storage fica preparada em `0005_private_storage_policies.sql` e `SupabasePrivateObjectStorage`, aguardando ligação futura a um projeto Supabase quando autorizado.

---

## Estado do projeto atualizado
- `docs/PROJECT-STATE.md`: **Fase 3 — Concluída**.

---

## Próxima fase proposta
- **Fase 4 — Lojas, catálogo, variantes e inventário ledger** (`phases/PHASE-04-CATALOG-INVENTORY.md`).
- **Pré-requisitos antes de iniciar a Fase 4:** revisão deste relatório e pedido explícito de análise/preparação para a Fase 4.
- **A próxima fase não está autorizada por este relatório.**
