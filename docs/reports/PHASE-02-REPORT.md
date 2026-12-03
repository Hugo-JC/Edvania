# Relatório de Fase — Fase 2: Identidade, Memberships e Multi-tenancy

**Data:** 2026-12-02  
**Branch/commit:** Sem repositório Git local no workspace `/app/applet` (ficheiros prontos para commit)  
**Estado:** COMPLETED

---

## Âmbito autorizado
- Aprovar e implementar a matriz de papéis e permissões (`D-022`: `Staff` não aprova encomendas; `Staff` apenas faz upload de documentos financeiros sem leitura; apenas `Owner` gere membros).
- Implementar autenticação completa no backend (`register`, `login`, `logout`, `me`, recuperação de palavra-passe com token hasheado de uso único e revogação de sessões) usando `node:crypto` (`scrypt` + `timingSafeEqual`) e cookies `HttpOnly`.
- Implementar multi-tenancy estrito por `store_id` com `store_memberships` (`owner`, `manager`, `staff`, `viewer`), middleware `requireAuth` + `requireStoreMembership` + `requirePermission`, proteção CSRF (`X-CSRF-Token`), rate limiting em memória e registo de auditoria.
- Implementar gestão de lojas, troca de loja ativa validada no servidor, convites, aceitação por email correspondente, alteração de papel, remoção imediata e proteção do último `Owner`.
- Construir UI React de autenticação e workspace multi-loja (`AuthPanel`, `StoreWorkspace`) respeitando permissões exibidas vs. enforcement no servidor.
- Executar testes unitários e de integração negativos (Loja A vs. Loja B, elevação de privilégios, revogação imediata), mantendo custo a `0 €` e zero serviços externos ligados.

---

## Alterações realizadas
- **Contratos e permissões partilhadas:** `src/shared/permissions.ts` (29 permissões granulares e matriz por papel conforme `D-022`), `src/shared/auth-schemas.ts` (esquemas Zod para registo, login, reset de palavra-passe, criação/atualização de loja, convites e alterações de membros).
- **Middlewares e auditoria (`src/server/`):** `middleware/cookies.ts`, `middleware/csrf.ts`, `middleware/rate-limit.ts`, `middleware/async-handler.ts`, `modules/audit/service.ts`.
- **Módulo Identity (`src/server/modules/identity/`):** `types.ts`, `password.ts` (`scrypt` + `randomBytes` + `timingSafeEqual`), `repository.ts` (contratos assíncronos e implementação em memória para utilizadores, sessões e reset tokens), `service.ts`, `middleware.ts`, `routes.ts`.
- **Módulo Stores (`src/server/modules/stores/`):** `repository.ts` (lojas, memberships e convites), `service.ts` (isolamento multi-tenant, guarda do último `Owner`, revogação imediata de sessões na remoção), `routes.ts`.
- **Composition Root e App:** `src/server/container.ts` (injeção de dependências e notificadores em memória para convites/reset sem exposição em API HTTP) e `src/server/app.ts` (montagem de `/api/auth` e `/api/stores`).
- **Frontend (`src/client/`):** `components/ui/{input,label,badge}.tsx`, `lib/api-client.ts` (gestão de cookie + envio automático de `X-CSRF-Token`), `features/auth/AuthPanel.tsx`, `features/stores/StoreWorkspace.tsx` e `src/App.tsx`.
- **Testes:** `tests/unit/permissions.test.ts`, `tests/integration/auth-multitenancy.test.ts`, `tests/integration/memberships-security.test.ts`.
- **Documentação:** `docs/security/ROLE-PERMISSION-MATRIX.md` aprovada, `docs/PROJECT-STATE.md`, `docs/DECISION-LOG.md` (`D-022`, `D-025`), `docs/CHANGELOG.md` (`1.2.0`) e `docs/reports/PHASE-02-REPORT.md`.

---

## Ficheiros alterados e criados
- **Alterados:** `src/server/app.ts`, `src/App.tsx`, `docs/security/ROLE-PERMISSION-MATRIX.md`, `docs/PROJECT-STATE.md`, `docs/DECISION-LOG.md`, `docs/CHANGELOG.md`
- **Criados:** `src/shared/permissions.ts`, `src/shared/auth-schemas.ts`, `src/server/middleware/cookies.ts`, `src/server/middleware/csrf.ts`, `src/server/middleware/rate-limit.ts`, `src/server/middleware/async-handler.ts`, `src/server/modules/audit/service.ts`, `src/server/modules/identity/types.ts`, `src/server/modules/identity/password.ts`, `src/server/modules/identity/repository.ts`, `src/server/modules/identity/service.ts`, `src/server/modules/identity/middleware.ts`, `src/server/modules/identity/routes.ts`, `src/server/modules/stores/repository.ts`, `src/server/modules/stores/service.ts`, `src/server/modules/stores/routes.ts`, `src/server/container.ts`, `src/client/components/ui/input.tsx`, `src/client/components/ui/label.tsx`, `src/client/components/ui/badge.tsx`, `src/client/lib/api-client.ts`, `src/client/features/auth/AuthPanel.tsx`, `src/client/features/stores/StoreWorkspace.tsx`, `tests/unit/permissions.test.ts`, `tests/integration/auth-multitenancy.test.ts`, `tests/integration/memberships-security.test.ts`, `docs/reports/PHASE-02-REPORT.md`

---

## Testes executados

| Comando / Cenário | Resultado | Evidência |
|---|---|---|
| `npm run typecheck` (`tsc --noEmit`) | Passou | Exit code 0 (0 erros TypeScript 7.0.2) |
| `npm run lint:code` (`biome lint src server.ts tests`) | Passou | Exit code 0 (`Checked 41 files ... No fixes applied`, 0 warnings) |
| `npm run format:check` (`biome format src server.ts tests`) | Passou | Exit code 0 (`Checked 41 files ... No fixes applied`) |
| `npm test` (`vitest run`) | Passou | 6 ficheiros, 18/18 testes aprovados (`permissions.test.ts`: 4, `auth-multitenancy.test.ts`: 3, `memberships-security.test.ts`: 1, `env.test.ts`: 3, `health.test.ts`: 5, `worker.test.ts`: 2) |
| `bun install --frozen-lockfile --dry-run` | Passou | Exit code 0 (lockfile reproduzível validado) |
| Auditoria de segredos em `src/client` | Passou | `CLIENT_BUNDLE_CLEAN` (sem `GEMINI_API_KEY`, hashes de palavra-passe ou tokens no frontend) |
| Smoke test runtime `server.ts` (`PORT=3197`) | Passou | `GET /api/health` -> `200`, `GET /api/auth/me` (sem sessão) -> `401`, `GET /` -> HTML com título Edvânia |
| `compile_applet` e `lint_applet` | Passou | Build Vite/TypeScript concluído sem erros antes da conclusão da fase |

---

## Critérios de aceitação (`phases/PHASE-02-IDENTITY-MULTITENANCY.md`)

| Critério | Estado | Evidência |
|---|---|---|
| Utilizador A não acede a dados da Loja B | Cumprido | `tests/integration/auth-multitenancy.test.ts` valida HTTP `403` ao tentar ler/atualizar/alternar para Loja B e listagem isolada |
| Mudança de loja ativa não altera permissões de outra loja | Cumprido | Utilizador `Owner` na Loja A e `Viewer` na Loja B não obtém escrita na Loja B; `activeStoreId` inválido ou sem membership retorna `403` |
| Remoção de membership bloqueia acesso imediatamente | Cumprido | `tests/integration/memberships-security.test.ts` confirma `403` imediato em `GET /api/stores/:id`, atualização do `activeStoreId` e auditoria da remoção |
| Nenhuma decisão usa `user_metadata` ou `store_id` do cliente sem validação | Cumprido | `requireAuth` lê sessão opaca via cookie `HttpOnly` no servidor; `requireStoreMembership` e `requirePermission` consultam `store_memberships` ativa na base/repositório |
| Proteção do último `Owner` e enforcement da matriz `D-022` | Cumprido | `Manager` não convida/altera/remove membros (`403`); `Staff` não aprova encomendas nem lê documentos financeiros; último `Owner` não pode ser rebaixado ou removido (`409`) |
| Segurança HTTP e prevenção de enumeração/CSRF | Cumprido | Mutações autenticadas exigem `X-CSRF-Token`; `forgot-password` retorna mensagem genérica e token de uso único revoga sessões existentes; rate-limiting ativo |

---

## Segurança e dados
- Palavras-passe nunca armazenadas em claro; uso exclusivo de `node:crypto.scrypt` com salt aleatório de 16 bytes e verificação `timingSafeEqual`.
- Tokens de sessão, reset de palavra-passe e convite são armazenados apenas como hash SHA-256 no repositório; tokens brutos nunca são expostos em respostas de erro nem no bundle frontend.
- Dados de teste inteiramente sintéticos (`@edvania.test`), sem quaisquer dados reais de comerciantes ou clientes.

---

## Custos e serviços externos
- **Custo na Fase 2:** `0 €`.
- Nenhum serviço externo (Supabase Auth/Postgres remoto, Meta, Gemini pago, SMTP pago) foi ligado ou ativado.

---

## Problemas, limitações e dívida técnica
- Os repositórios da Fase 2 utilizam implementações assíncronas em memória (`InMemory*Repository`) para manter custo zero e isolamento determinístico antes da Fase 3; portanto, sessões e lojas não persistem após reinício do processo até à ligação ao PostgreSQL + RLS na Fase 3.
- O envio real de emails de convite/recuperação está abstraído em interfaces (`Notifier`) sem provider SMTP externo ligado (zero custo).
- Confirmação final de `D-007` (Supabase Free vs. Pro / estratégia de pausa e região) e `D-017` (SQL migrations + driver transacional vs. Drizzle) permanece obrigatória antes da execução da Fase 3.

---

## Estado do projeto atualizado
- `docs/PROJECT-STATE.md`: **Fase 2 — Concluída**.

---

## Próxima fase proposta
- **Fase 3 — Base de dados, migrações, RLS e Storage** (`phases/PHASE-03-DATABASE-RLS-STORAGE.md`).
- **Pré-requisitos antes de iniciar a Fase 3:** revisão deste relatório, confirmação final das decisões `D-007` e `D-017`, e pedido explícito de análise/autorização para a Fase 3.
- **A próxima fase não está autorizada por este relatório.**
