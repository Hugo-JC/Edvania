# Relatório de Fase — Fase 5: Clientes e Encomendas

**Data:** 2026-12-03  
**Estado:** `COMPLETED` (todos os critérios de aceitação da Fase 5 verificados)  
**Custo incorrido:** `0 €` (nenhuma nova dependência instalada; nenhum serviço externo ou billing ativado)

---

## 1. Resumo do Âmbito Executado

1. **Migração SQL Aditiva (`supabase/migrations/0007_customers_orders_enhancements.sql`):**
   - Índice único parcial `uq_customers_store_whatsapp` e índice de listagem `idx_customers_store_updated` em `public.customers`.
   - Adição em `public.orders` de `order_code`, `notes`, `decision_reason`, `completed_at`, `cancelled_at` e `idempotency_key` (`uq_orders_store_idempotency`).
   - Adição em `public.order_items` de `product_name_snapshot`, `variant_label_snapshot` e `unit_snapshot`.
2. **Contratos Partilhados e Política de Reserva (`D-013`):**
   - Alinhamento de `PAYMENT_STATUSES` em `src/shared/constants.ts` com o enum SQL (`unpaid`, `pending_review`, `confirmed`, `refunded`) e formalização de `ALLOWED_ORDER_TRANSITIONS`.
   - Schemas Zod em `src/shared/customers-orders-schemas.ts` (validação E.164, ID WhatsApp, rejeição de linhas repetidas da mesma variante, precisão por unidade e motivos obrigatórios em rejeição/cancelamento).
3. **Domínio de Clientes (`src/server/modules/customers/`, `pg-customer-repository.ts`):**
   - CRUD mínimo por loja via `db.withAppUser(actorUserId, ...)` sob papel `edvania_app`, pesquisa, proteção contra duplicação de telefone/WhatsApp e eliminação restrita a `Owner` (`D-022`), com auditoria (`customer.created`, `customer.updated`, `customer.deleted`).
4. **Domínio de Encomendas, Reservas Atómicas e Ledger (`src/server/modules/orders/`, `pg-order-repository.ts`):**
   - Criação (`orders:create` — `Owner`/`Manager`/`Staff`) nasce exclusivamente em `pending`, calcula `unit_price_snapshot_aoa` e `total_aoa` no servidor, suporta `idempotencyKey` e devolve avisos informativos de disponibilidade sem prender stock prematuramente.
   - Aprovação (`orders:approve` — `Owner`/`Manager`) executa `SELECT ... FOR UPDATE` sobre `orders` e `inventory_balances` ordenados por `variant_id`, validando disponibilidade e incrementando `quantity_reserved`.
   - Conclusão (`orders:complete` — `Owner`/`Manager`) decrementa `quantity_on_hand` e `quantity_reserved` na mesma transação atómica e grava movimento imutável `'sale'` em `inventory_movements` (`reference_type = 'order'`).
   - Cancelamento pós-aprovação (`orders:approve`) liberta exatamente `quantity_reserved`; transições inválidas falham com `409 INVALID_ORDER_TRANSITION`.
5. **Interface Web Operacional (`src/client/`):**
   - `CustomersPanel.tsx`, `OrdersPanel.tsx` e integração em `StoreWorkspace.tsx` (separadores `Clientes` e `Encomendas` visíveis e acionáveis conforme `D-022`, valores `tabular-nums` em `Kz`, fuso da loja e filtros por estado).

---

## 2. Verificação dos Critérios de Aceitação

| Critério da Fase 5 | Evidência Verificada | Estado |
|---|---|---|
| Cliente não confirma encomenda sozinho; encomendas nascem `pending` com snapshot | Criação força `status = 'pending'`, calcula `unit_price_snapshot_aoa` e `total_aoa` no servidor e preserva snapshot após alteração de preço no catálogo | **Aprovado** |
| Transições inválidas recusadas e matriz `D-022` aplicada | `Staff` bloqueado em `approve`/`reject`/`complete`/`cancel` (`403` na API e `0` linhas / rejeição por RLS em Postgres); `ALLOWED_ORDER_TRANSITIONS` bloqueia transições ilegais (`409`) | **Aprovado** |
| Zero *overselling* e dupla aprovação sob concorrência | Teste concorrente (`Promise.all`) em `PGlite` sobre saldo `10` com duas encomendas de `6` aprova exatamente 1 (`reserved = 6`) e rejeita a 2.ª (`409 INSUFFICIENT_AVAILABLE_STOCK`); dupla aprovação da mesma encomenda rejeitada (`409`) | **Aprovado** |
| Conclusão de venda e cancelamento atualizam ledger/reservas corretamente | `complete` debita `onHand` e `reserved` e insere movimento `'sale'` com matemática validada no ledger; `cancel` após `approved` liberta `quantity_reserved` | **Aprovado** |
| Isolamento multi-tenant de clientes e encomendas | Testes negativos Loja A vs. Loja B na API HTTP (`403`) e diretamente em PostgreSQL/PGlite sob `edvania_app` (`FORCE RLS`) | **Aprovado** |

---

## 3. Evidências de Comandos e Testes Executados

| Verificação | Resultado |
|---|---|
| `npm run format` | Passou (`88` ficheiros verificados) |
| `npm run typecheck` (`tsc --noEmit`) | Passou (`0` erros) |
| `npm run lint:code` (`biome lint`) | Passou (`88` ficheiros, `0` erros, `0` avisos) |
| `npm run test` (`vitest run`) | **15 ficheiros, 37/37 testes aprovados** (incluindo `customers-orders-validation.test.ts`, `customers-orders-api.test.ts`, `orders-rls-concurrency.test.ts` e `db-migrations-rls.test.ts`) |
| `npm run build` (`vite build`) | Passou (`dist/` gerado sem erros) |

---

## 4. Próxima Fase Possível

- **Próxima fase:** Fase 6 — Conversação, memória e IA (`docs/implementation/PHASE-ROADMAP.md`).
- **Estado de autorização:** **Não autorizada.** Requer análise prévia, definição da política de retenção/expiração de contexto (`D-021`) e autorização explícita antes de qualquer alteração.
