# Dicionário de Dados — Edvânia (Fase 7)

**Data:** 2026-12-03  
**Base de dados alvo:** PostgreSQL 15+ / Supabase (`supabase/migrations/0001` a `0009`).

---

## 1. Tipos Enumerados (`0001_extensions_and_types.sql`)

| Tipo | Valores | Uso |
|---|---|---|
| `store_role` | `owner`, `manager`, `staff`, `viewer` | Papel do utilizador numa loja (`D-022`) |
| `membership_status` | `active`, `revoked` | Estado do vínculo à loja |
| `invitation_status` | `pending`, `accepted`, `revoked` | Estado de convites |
| `store_status` | `active`, `archived` | Estado operacional da loja |
| `product_status` | `active`, `draft`, `archived` | Ciclo de vida do produto |
| `inventory_movement_type` | `inbound`, `outbound`, `adjustment`, `correction`, `sale`, `reservation_release` | Ledger de movimentos de stock |
| `order_status` | `pending`, `approved`, `rejected`, `completed`, `cancelled` | Ciclo comercial da encomenda (`D-013`) |
| `payment_status` | `unpaid`, `pending_review`, `confirmed`, `refunded` | Estado de pagamento (`D-014`) |
| `conversation_channel` | `whatsapp`, `central_whatsapp`, `simulator` | Origem da conversa |
| `conversation_status` | `open`, `awaiting_confirmation`, `handoff`, `closed` | Estado da conversa |
| `message_direction` | `inbound`, `outbound` | Direção da mensagem |
| `document_status` | `uploaded`, `extracted`, `pending_review`, `approved`, `rejected` | Estado de revisão documental |
| `whatsapp_mode` | `cloud_api`, `coexistence`, `sandbox` | Modo de ligação Meta |
| `outbox_status` | `pending`, `processing`, `completed`, `failed` | Estado da fila transacional |

---

## 2. Tabelas por Domínio

### 2.1 Identity & Stores (`0002_identity_stores_audit.sql`)

| Tabela | Chave Primária | Colunas Principais & Constraints | Índices Chave |
|---|---|---|---|
| `users` | `id UUID` | `email TEXT UNIQUE NOT NULL` (normalizado lowercase), `display_name TEXT NOT NULL`, `password_hash TEXT NOT NULL`, `created_at`, `updated_at` (`TIMESTAMPTZ`) | `UNIQUE (LOWER(email))` |
| `sessions` | `id TEXT` | `user_id UUID REFERENCES users(id) ON DELETE CASCADE`, `csrf_token TEXT NOT NULL`, `active_store_id UUID REFERENCES stores(id) ON DELETE SET NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `created_at` | `idx_sessions_user_id`, `idx_sessions_expires_at` |
| `password_resets` | `id UUID` | `user_id UUID REFERENCES users(id) ON DELETE CASCADE`, `token_hash TEXT UNIQUE NOT NULL`, `expires_at TIMESTAMPTZ NOT NULL`, `used_at TIMESTAMPTZ NULL`, `created_at` | `idx_password_resets_user_id` |
| `platform_admins` | `user_id UUID` | `user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE`, `created_at TIMESTAMPTZ NOT NULL` | PK |
| `stores` | `id UUID` | `name TEXT NOT NULL`, `currency CHAR(3) NOT NULL DEFAULT 'AOA'`, `timezone TEXT NOT NULL DEFAULT 'Africa/Luanda'`, `status store_status NOT NULL DEFAULT 'active'`, `settings JSONB NOT NULL DEFAULT '{}'`, `created_at`, `updated_at` | `idx_stores_status` |
| `store_memberships` | `id UUID` | `store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE`, `user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE`, `role store_role NOT NULL`, `status membership_status NOT NULL DEFAULT 'active'`, `UNIQUE (store_id, user_id)` | `idx_memberships_user_active (user_id, status)`, `idx_memberships_store_active (store_id, status)` |
| `store_invitations` | `id UUID` | `store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE`, `email TEXT NOT NULL`, `role store_role NOT NULL`, `token_hash TEXT UNIQUE NOT NULL`, `invited_by_user_id UUID NOT NULL REFERENCES users(id)`, `status invitation_status NOT NULL DEFAULT 'pending'`, `expires_at TIMESTAMPTZ NOT NULL`, `created_at` | `idx_invitations_store_status`, `idx_invitations_email_status (LOWER(email), status)` |
| `audit_logs` | `id UUID` | `store_id UUID NULL REFERENCES stores(id) ON DELETE SET NULL`, `actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL`, `action TEXT NOT NULL`, `target_type TEXT NOT NULL`, `target_id TEXT NULL`, `metadata JSONB NOT NULL DEFAULT '{}'`, `created_at TIMESTAMPTZ NOT NULL` | `idx_audit_store_created (store_id, created_at DESC)` |

### 2.2 Catalog, Inventory, Customers & Orders (`0003`, `0006` e `0007`)

| Tabela | Colunas Principais & Constraints | Índices & Invariantes |
|---|---|---|
| `categories` | `id UUID PK`, `store_id UUID NOT NULL`, `name TEXT NOT NULL`, `UNIQUE (store_id, name)` | `idx_categories_store (store_id)` |
| `products` | `id UUID PK`, `store_id UUID NOT NULL`, `category_id UUID NULL`, `name TEXT NOT NULL`, `description TEXT NOT NULL DEFAULT ''`, `status product_status NOT NULL DEFAULT 'active'` | `idx_products_store_status (store_id, status)` |
| `product_variants` | `id UUID PK`, `store_id UUID NOT NULL`, `product_id UUID NOT NULL`, `label TEXT NOT NULL DEFAULT 'Padrão'`, `sku TEXT NULL`, `barcode TEXT NULL`, `unit TEXT NOT NULL DEFAULT 'un'`, `price_aoa NUMERIC(14,2) NOT NULL CHECK (price_aoa >= 0)`, `low_stock_threshold NUMERIC(14,3) NULL CHECK (>= 0)`, `is_active BOOLEAN NOT NULL DEFAULT true`, `UNIQUE (store_id, sku)` | `idx_variants_store_product`, `uq_variants_store_barcode (WHERE barcode IS NOT NULL)`, `idx_variants_store_sku_lower` |
| `inventory_movements` | `id UUID PK`, `store_id UUID NOT NULL`, `variant_id UUID NOT NULL`, `movement_type inventory_movement_type NOT NULL`, `quantity_delta NUMERIC(14,3) NOT NULL CHECK (quantity_delta <> 0)`, `previous_balance NUMERIC(14,3) NOT NULL CHECK (previous_balance >= 0)`, `new_balance NUMERIC(14,3) NOT NULL CHECK (new_balance >= 0)`, `CHECK (new_balance = previous_balance + quantity_delta)`, `reason TEXT NOT NULL`, `reference_type TEXT NULL`, `reference_id UUID NULL`, `reference_movement_id UUID NULL`, `idempotency_key TEXT NULL`, `operator_user_id UUID NOT NULL`, `created_at TIMESTAMPTZ NOT NULL` | Imutável (append-only); `idx_inv_movements_store_variant`, `uq_inv_movements_store_idempotency`, `idx_inv_movements_reference_movement` |
| `inventory_balances` | `id UUID PK`, `store_id UUID NOT NULL`, `variant_id UUID NOT NULL`, `quantity_on_hand NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0)`, `quantity_reserved NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0 AND quantity_reserved <= quantity_on_hand)`, `updated_at TIMESTAMPTZ NOT NULL`, `UNIQUE (store_id, variant_id)` | Garante saldo não negativo no motor Postgres (`FOR UPDATE`) |
| `customers` | `id UUID PK`, `store_id UUID NOT NULL`, `display_name TEXT NOT NULL`, `phone_e164 TEXT NULL`, `whatsapp_id TEXT NULL`, `notes TEXT NOT NULL DEFAULT ''`, `UNIQUE (store_id, phone_e164)` | `idx_customers_store_name (store_id, display_name)`, `uq_customers_store_whatsapp (WHERE whatsapp_id IS NOT NULL)`, `idx_customers_store_updated` |
| `orders` | `id UUID PK`, `store_id UUID NOT NULL`, `customer_id UUID NULL`, `order_code TEXT NULL`, `status order_status NOT NULL DEFAULT 'pending'`, `payment_status payment_status NOT NULL DEFAULT 'unpaid'`, `total_aoa NUMERIC(14,2) NOT NULL CHECK (total_aoa >= 0)`, `notes TEXT NOT NULL DEFAULT ''`, `decision_reason TEXT NULL`, `approved_by_user_id UUID NULL`, `approved_at TIMESTAMPTZ NULL`, `created_by_user_id UUID NULL`, `completed_at TIMESTAMPTZ NULL`, `cancelled_at TIMESTAMPTZ NULL`, `idempotency_key TEXT NULL`, `created_at`, `updated_at` | `idx_orders_store_status (store_id, status, created_at DESC)`, `uq_orders_store_order_code`, `uq_orders_store_idempotency` |
| `order_items` | `id UUID PK`, `store_id UUID NOT NULL`, `order_id UUID NOT NULL`, `variant_id UUID NOT NULL`, `quantity NUMERIC(14,3) NOT NULL CHECK (quantity > 0)`, `unit_price_snapshot_aoa NUMERIC(14,2) NOT NULL CHECK (unit_price_snapshot_aoa >= 0)`, `subtotal_aoa NUMERIC(14,2) NOT NULL CHECK (subtotal_aoa >= 0)`, `product_name_snapshot TEXT NOT NULL DEFAULT ''`, `variant_label_snapshot TEXT NOT NULL DEFAULT ''`, `unit_snapshot TEXT NOT NULL DEFAULT 'un'` | `idx_order_items_store_order (store_id, order_id)` |

### 2.3 Conversations, AI, Documents, WhatsApp, Outbox & Quotas (`0003`, `0008` e `0009`)

| Tabela | Colunas Principais & Constraints | Índices & Invariantes |
|---|---|---|
| `conversations` | `id UUID PK`, `store_id UUID NOT NULL`, `customer_id UUID NULL`, `merchant_user_id UUID NULL`, `channel conversation_channel NOT NULL`, `status conversation_status NOT NULL DEFAULT 'open'`, `active_context JSONB NOT NULL DEFAULT '{}'`, `context_expires_at TIMESTAMPTZ NULL`, `memory_summary TEXT NOT NULL DEFAULT ''`, `pending_action JSONB NULL`, `handoff_reason TEXT NULL`, `last_message_at TIMESTAMPTZ NOT NULL DEFAULT now()`, `retention_expires_at TIMESTAMPTZ NULL`, `created_at`, `updated_at` | `idx_conversations_store_status (store_id, status, updated_at DESC)`, `idx_conversations_context_expiry`, `idx_conversations_retention_expiry` |
| `messages` | `id UUID PK`, `store_id UUID NOT NULL`, `conversation_id UUID NOT NULL`, `direction message_direction NOT NULL`, `sender_type TEXT NOT NULL`, `content TEXT NOT NULL`, `provider_message_id TEXT NULL`, `created_at TIMESTAMPTZ NOT NULL` | `idx_messages_store_conv (store_id, conversation_id, created_at)` |
| `customer_memories` | `id UUID PK`, `store_id UUID NOT NULL`, `customer_id UUID NOT NULL`, `preferences_json JSONB NOT NULL DEFAULT '{}'`, `frequent_variant_ids JSONB NOT NULL DEFAULT '[]'`, `notes_summary TEXT NOT NULL DEFAULT ''`, `created_at`, `updated_at`, `UNIQUE (store_id, customer_id)` | Memória operacional leve por cliente (`0008`); `ENABLE + FORCE RLS` com leitura/escrita restrita a membros ativos (`D-022`) e eliminação para `Owner`/`Manager`; `idx_customer_memories_store` |
| `ai_usage_logs` | `id UUID PK`, `store_id UUID NOT NULL`, `provider TEXT NOT NULL`, `model TEXT NOT NULL`, `task_type TEXT NOT NULL`, `latency_ms INTEGER NOT NULL CHECK (latency_ms >= 0)`, `tokens_in INTEGER NOT NULL CHECK (tokens_in >= 0)`, `tokens_out INTEGER NOT NULL CHECK (tokens_out >= 0)`, `estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0`, `outcome TEXT NOT NULL`, `created_at` | `idx_ai_usage_store_created (store_id, created_at DESC)`; leitura RLS restrita a `Owner`/`Manager` (`D-022`) |
| `documents` | `id UUID PK`, `store_id UUID NOT NULL`, `storage_bucket TEXT NOT NULL DEFAULT 'store-documents'`, `storage_path TEXT UNIQUE NOT NULL`, `original_filename TEXT NOT NULL`, `mime_type TEXT NOT NULL`, `size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760)`, `sha256_hash TEXT NOT NULL`, `doc_type TEXT NOT NULL`, `status document_status NOT NULL DEFAULT 'uploaded'`, `uploaded_by_user_id UUID NOT NULL`, `related_order_id UUID NULL REFERENCES orders(id)`, `reviewed_by_user_id UUID NULL REFERENCES users(id)`, `reviewed_at TIMESTAMPTZ NULL`, `review_note TEXT NULL`, `duplicate_of_document_id UUID NULL REFERENCES documents(id)`, `created_at`, `updated_at` | `CHECK (storage_path LIKE ('stores/' || store_id::text || '/%'))`; `idx_documents_store_hash`, `idx_documents_store_status_created`, `idx_documents_store_order`; RLS `D-022` (`Staff` só `INSERT`) |
| `document_extractions` | `id UUID PK`, `store_id UUID NOT NULL`, `document_id UUID NOT NULL`, `provider TEXT NOT NULL`, `extracted_json JSONB NOT NULL`, `confidence_json JSONB NOT NULL DEFAULT '{}'`, `arithmetic_valid BOOLEAN NOT NULL DEFAULT true`, `arithmetic_warnings JSONB NOT NULL DEFAULT '[]'`, `duplicate_signals JSONB NOT NULL DEFAULT '[]'`, `reviewed_by_user_id UUID NULL`, `reviewed_at TIMESTAMPTZ NULL`, `review_decision TEXT NULL`, `review_note TEXT NULL`, `created_at` | `idx_doc_extractions_store_doc (store_id, document_id)`, `idx_doc_extractions_store_created`; leitura/escrita RLS restrita a `Owner`/`Manager` (`D-022`) |
| `whatsapp_accounts` | `id UUID PK`, `store_id UUID NOT NULL`, `waba_id TEXT NOT NULL`, `phone_number_id TEXT UNIQUE NOT NULL`, `display_phone TEXT NOT NULL`, `mode whatsapp_mode NOT NULL`, `status TEXT NOT NULL`, `created_at`, `updated_at` | Sem segredos/tokens em claro na tabela exposta |
| `webhook_events` | `id UUID PK`, `store_id UUID NULL`, `provider TEXT NOT NULL`, `external_event_id TEXT NOT NULL`, `signature_valid BOOLEAN NOT NULL`, `payload JSONB NOT NULL`, `status TEXT NOT NULL`, `received_at TIMESTAMPTZ NOT NULL`, `UNIQUE (provider, external_event_id)` | Garante idempotência de webhooks (`R-05`) |
| `outbox_jobs` | `id UUID PK`, `store_id UUID NULL`, `topic TEXT NOT NULL`, `payload JSONB NOT NULL`, `idempotency_key TEXT NOT NULL`, `attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)`, `status outbox_status NOT NULL DEFAULT 'pending'`, `last_error TEXT NULL`, `run_after TIMESTAMPTZ NOT NULL DEFAULT now()`, `created_at`, `UNIQUE (topic, idempotency_key)` | `idx_outbox_pending (status, run_after)` |
| `usage_quotas` | `id UUID PK`, `store_id UUID NOT NULL`, `metric TEXT NOT NULL`, `period TEXT NOT NULL`, `soft_limit NUMERIC(14,2) NOT NULL CHECK (soft_limit >= 0)`, `hard_limit NUMERIC(14,2) NOT NULL CHECK (hard_limit >= soft_limit)`, `current_usage NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (current_usage >= 0)`, `UNIQUE (store_id, metric, period)` | Controlo de consumo (`R-10`); leitura e gestão RLS (`usage_quotas_insert_lead`, `usage_quotas_update_lead`) restritas a `Owner`/`Manager` (`D-022`) |

---

## 3. Views Seguras (`0004` e `0009`)
- `v_user_active_stores`: expõe apenas lojas ativas em que o utilizador autenticado possui membership `active`, criada com `WITH (security_invoker = true)` para que as policies RLS de `stores` e `store_memberships` sejam sempre avaliadas com os privilégios do invocador.
- `v_store_financial_documents`: atualizada na migração `0009` mantendo `WITH (security_invoker = true)`, expondo metadados financeiros, associação a encomenda e revisão humana de `documents`, bloqueando automaticamente `Staff` e `Viewer` pela RLS da tabela `documents` (`D-022`).
