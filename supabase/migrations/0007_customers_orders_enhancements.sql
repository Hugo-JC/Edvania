-- 0007_customers_orders_enhancements.sql
-- Extensões aditivas para clientes, código de encomenda, idempotência e snapshot de itens (Fase 5)

CREATE UNIQUE INDEX IF NOT EXISTS uq_customers_store_whatsapp
  ON public.customers (store_id, whatsapp_id)
  WHERE whatsapp_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_customers_store_updated
  ON public.customers (store_id, updated_at DESC);

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS order_code TEXT NULL,
  ADD COLUMN IF NOT EXISTS notes TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS decision_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_store_order_code
  ON public.orders (store_id, order_code)
  WHERE order_code IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_orders_store_idempotency
  ON public.orders (store_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS product_name_snapshot TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS variant_label_snapshot TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS unit_snapshot TEXT NOT NULL DEFAULT 'un';
