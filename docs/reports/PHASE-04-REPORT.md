# Relatório de Fase — Fase 4: Lojas, Catálogo e Inventário

**Data:** 2026-12-03  
**Estado:** `COMPLETED` (todos os critérios de aceitação da Fase 4 verificados)  
**Custo incorrido:** `0 €` (nenhuma nova dependência instalada; nenhum serviço externo ou billing ativado)

---

## 1. Resumo do Âmbito Executado

1. **Migração SQL Aditiva (`supabase/migrations/0006_catalog_inventory_enhancements.sql`):**
   - Extensão de `public.product_variants` com `label`, `barcode` (índice único parcial por loja) e `low_stock_threshold`.
   - Extensão de `public.inventory_movements` com `reference_movement_id`, `idempotency_key` (índice único parcial por loja) e restrição SQL `CHECK (new_balance = previous_balance + quantity_delta)`.
2. **Perfil e Configurações Comerciais da Loja (`stores`):**
   - `StoreSettings` tipado e validado com Zod (`src/shared/catalog-inventory-schemas.ts`), validando fuso horário IANA, morada/contacto operacional, limiar padrão de stock baixo, limiar de entrada sensível e confirmação obrigatória para saídas.
   - Persistência em `stores.settings` (`PgStoreRepository` e `InMemoryStoreRepository`), exposta na sessão autenticada e atualizável apenas por `Owner`/`Manager` (`store:update`) com auditoria (`store.settings_updated`).
3. **Domínio de Catálogo (`src/server/modules/catalog/` e `pg-catalog-repository.ts`):**
   - Gestão de categorias, produtos, múltiplas variantes, SKU/código único por loja, unidade explícita (`PRODUCT_UNITS`: unidades discretas inteiras vs. contínuas até 3 decimais), preço em `AOA` (`Kz`) e estados de disponibilidade (`active`, `draft`, `archived`, `isActive`).
   - Criação automática da linha inicial em `inventory_balances` na mesma transação da criação da variante, com execução via `db.withAppUser(actorUserId, ...)` sob papel `edvania_app` (`FORCE RLS`).
4. **Inventory Ledger Imutável, Confirmação Humana e Concorrência (`src/server/modules/inventory/` e `pg-inventory-repository.ts`):**
   - Movimentos imutáveis registando `previous_balance`, `quantity_delta`, `new_balance`, motivo obrigatório, operador e referência compensatória (`reference_movement_id`) sem nunca editar ou apagar histórico.
   - Transações atómicas com `SELECT ... FOR UPDATE` sobre `inventory_balances`, impedindo saldo negativo (`INSUFFICIENT_STOCK`) e proteção de unidades reservadas (`INSUFFICIENT_AVAILABLE_STOCK`).
   - Suporte a `idempotencyKey` e deteção de alteração concorrente (`STALE_BALANCE_CONFLICT`).
   - Fluxo de pré-visualização (`POST /api/stores/:storeId/inventory/movements/preview`) e bloqueio `409 CONFIRMATION_REQUIRED` quando o movimento é sensível (`adjustment`, `correction`, `outbound` conforme política, ou `inbound >= sensitiveInboundThreshold`) sem confirmação explícita (`confirmed: true`).
5. **Interface Web Operacional (`src/client/`):**
   - Navegação por secções em `StoreWorkspace.tsx` integrando `StoreSettingsPanel.tsx`, `CatalogPanel.tsx` e `InventoryPanel.tsx`, com `tabular-nums`, formatação no fuso da loja, filtros/pesquisa, estados `loading`/`empty`/`error`/`success` e painel de confirmação humana antes da gravação de movimentos sensíveis.

---

## 2. Verificação dos Critérios de Aceitação

| Critério da Fase 4 | Evidência Verificada | Estado |
|---|---|---|
| Movimento guarda anterior, alteração e resultado | `inventory_movements` (`previous_balance`, `quantity_delta`, `new_balance`) validado por `chk_inv_movements_balance_math` em `0006` e verificado em testes HTTP e PostgreSQL/PGlite | **Aprovado** |
| Correções não apagam histórico | `correction` exige `referenceMovementId` e cria novo movimento compensatório; RLS bloqueia `UPDATE`/`DELETE` em `inventory_movements` mesmo para `Owner` | **Aprovado** |
| Operação concorrente não cria saldo inválido | `SELECT ... FOR UPDATE` em `PgInventoryRepository` e mutex em `InMemoryInventoryRepository`; teste concorrente (`Promise.all` de 5 saídas de `-3` sobre saldo `10`) aprova exatamente 3 e rejeita 2 com `409 INSUFFICIENT_STOCK`; violação de `quantity_reserved` bloqueada | **Aprovado** |
| Utilizador sem permissão não altera stock | `Viewer` bloqueado (`403`); `Staff` bloqueado em `catalog:write` (`403`) e em `adjustment`/`correction` (`403` HTTP e RLS); utilizador de outra loja bloqueado (`403` e RLS) | **Aprovado** |
| Testes de unidade, variantes e quantidades aprovados | Unidades discretas (`un`, `saco`, etc.) rejeitam decimais (`400`), contínuas aceitam até 3 decimais, preços `AOA` validados até 2 decimais e SKU/barcode duplicados bloqueados (`409`) | **Aprovado** |

---

## 3. Evidências de Comandos e Testes Executados

| Verificação | Resultado |
|---|---|
| `npm run format` | Passou (`72` ficheiros verificados) |
| `npm run typecheck` (`tsc --noEmit`) | Passou (`0` erros) |
| `npm run lint:code` (`biome lint`) | Passou (`72` ficheiros, `0` erros) |
| `npm run test` (`vitest run`) | **12 ficheiros, 31/31 testes aprovados** (incluindo `catalog-inventory-validation.test.ts`, `catalog-inventory-api.test.ts`, `inventory-ledger-rls-concurrency.test.ts` e `db-migrations-rls.test.ts`) |
| `npm run build` (`vite build`) | Passou (`dist/` gerado sem erros) |

---

## 4. Próxima Fase Possível

- **Próxima fase:** Fase 5 — Clientes e encomendas (`phases/PHASE-05-CUSTOMERS-ORDERS.md`).
- **Estado de autorização:** **Não autorizada.** Requer análise prévia, definição da política final de reserva de stock e autorização explícita antes de qualquer alteração.
