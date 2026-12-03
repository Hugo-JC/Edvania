# Diagrama Entidade-Relação (ERD) — Edvânia (Fase 4)

**Data:** 2026-12-03  
**Alinhamento:** `MASTER-PLAN.md`, `architecture/DOMAIN-CONTRACTS.md`, `architecture/SECURITY-BASELINE.md`, `docs/requirements/PRODUCT-SPEC.md`, `docs/security/ROLE-PERMISSION-MATRIX.md` (`D-022`).

---

## 1. Princípios Estruturais do Modelo de Dados
1. **Isolamento Multi-Tenant Obrigatório:** Todas as tabelas de negócio possuem `store_id UUID NOT NULL REFERENCES stores(id)` com índice composto iniciando em `store_id` e Row Level Security (`ENABLE` + `FORCE ROW LEVEL SECURITY`).
2. **Separação de Administração Global:** `platform_admins` é estritamente separada de `store_memberships`. Nenhum papel de loja concede acesso global.
3. **Datas e Moeda:** Todos os timestamps são persistidos em `TIMESTAMPTZ` (UTC); valores monetários em Kwanza Angolano (`AOA`) usam `NUMERIC(14, 2)` (sem ponto flutuante binário) e quantidades usam `NUMERIC(14, 3)`.
4. **Imutabilidade de Ledger e Auditoria:** `inventory_movements` e `audit_logs` são *append-only* (correções de stock geram movimentos compensatórios ligados por `reference_movement_id` e validados por `CHECK (new_balance = previous_balance + quantity_delta)`; auditoria não permite `UPDATE`/`DELETE` por papéis de aplicação).
5. **Views e Funções Seguras:** Views expostas usam `WITH (security_invoker = true)` (PostgreSQL 15+); funções auxiliares de autorização evitam `SECURITY DEFINER` sempre que possível e, quando usadas estritamente pelo sistema de RLS para quebrar recursão, têm `search_path` fixo (`pg_catalog, public`) e `EXECUTE` revogado de `PUBLIC`/`anon`.

---

## 2. Diagrama ERD (Mermaid)

```mermaid
erDiagram
    users ||--o{ sessions : "has"
    users ||--o{ password_resets : "requests"
    users ||--o| platform_admins : "may_be"
    users ||--o{ store_memberships : "belongs_to"
    stores ||--o{ store_memberships : "has"
    stores ||--o{ store_invitations : "issues"
    users ||--o{ store_invitations : "invites"

    stores ||--o{ categories : "owns"
    stores ||--o{ products : "owns"
    categories ||--o{ products : "groups"
    stores ||--o{ product_variants : "owns"
    products ||--o{ product_variants : "has"
    stores ||--o{ inventory_movements : "records"
    product_variants ||--o{ inventory_movements : "moves"
    stores ||--o{ inventory_balances : "tracks"
    product_variants ||--|| inventory_balances : "current_stock"

    stores ||--o{ customers : "owns"
    stores ||--o{ orders : "owns"
    customers ||--o{ orders : "places"
    stores ||--o{ order_items : "owns"
    orders ||--o{ order_items : "contains"
    product_variants ||--o{ order_items : "referenced_in"

    stores ||--o{ conversations : "owns"
    customers ||--o{ conversations : "participates"
    stores ||--o{ messages : "owns"
    conversations ||--o{ messages : "contains"
    stores ||--o{ ai_usage_logs : "meters"

    stores ||--o{ documents : "owns"
    stores ||--o{ document_extractions : "owns"
    documents ||--o{ document_extractions : "produces"

    stores ||--o{ whatsapp_accounts : "connects"
    stores ||--o{ webhook_events : "receives"
    stores ||--o{ outbox_jobs : "queues"
    stores ||--o{ audit_logs : "audits"
    stores ||--o{ usage_quotas : "enforces"
```

---

## 3. Fronteiras Entre Domínios (`DOMAIN-CONTRACTS.md`)
- **Identity & Access (`users`, `sessions`, `password_resets`, `platform_admins`, `store_memberships`, `store_invitations`):** Autenticação, sessões e autorização por `(user_id, store_id)`.
- **Stores (`stores`):** Entidade raiz de tenant (`currency`, `timezone`, `status`, `settings`).
- **Catalog (`categories`, `products`, `product_variants`):** Definição comercial sem alterar diretamente saldos de inventário.
- **Inventory (`inventory_movements`, `inventory_balances`):** Saldo mantido apenas via serviço transacional de inventário com locking.
- **Customers & Orders (`customers`, `orders`, `order_items`):** Estado comercial e snapshot de preço (`unit_price_snapshot_aoa`), sem confirmar encomenda diretamente pelo cliente.
- **Conversations & AI (`conversations`, `messages`, `ai_usage_logs`):** Contexto com expiração (`context_expires_at`), sem acesso SQL livre.
- **Documents (`documents`, `document_extractions`):** Metadados de ficheiros no bucket privado (`storage_path`) e revisões humanas.
- **WhatsApp, Outbox, Audit & Quotas (`whatsapp_accounts`, `webhook_events`, `outbox_jobs`, `audit_logs`, `usage_quotas`):** Idempotência (`external_event_id`, `idempotency_key`), rasto imutável e limites de utilização.
