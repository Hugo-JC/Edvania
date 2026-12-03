-- 0006_catalog_inventory_enhancements.sql
-- Extensões aditivas para variantes de catálogo, limiares de stock e integridade de ledger (Fase 4)

ALTER TABLE public.product_variants
  ADD COLUMN IF NOT EXISTS label TEXT NOT NULL DEFAULT 'Padrão'
    CHECK (char_length(trim(label)) >= 1),
  ADD COLUMN IF NOT EXISTS barcode TEXT NULL,
  ADD COLUMN IF NOT EXISTS low_stock_threshold NUMERIC(14, 3) NULL
    CHECK (low_stock_threshold IS NULL OR low_stock_threshold >= 0);

CREATE UNIQUE INDEX IF NOT EXISTS uq_variants_store_barcode
  ON public.product_variants (store_id, barcode)
  WHERE barcode IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_variants_store_sku_lower
  ON public.product_variants (store_id, lower(sku))
  WHERE sku IS NOT NULL;

ALTER TABLE public.inventory_movements
  ADD COLUMN IF NOT EXISTS reference_movement_id UUID NULL
    REFERENCES public.inventory_movements(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_inv_movements_balance_math'
  ) THEN
    ALTER TABLE public.inventory_movements
      ADD CONSTRAINT chk_inv_movements_balance_math
      CHECK (new_balance = previous_balance + quantity_delta);
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_inv_movements_store_idempotency
  ON public.inventory_movements (store_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_inv_movements_reference_movement
  ON public.inventory_movements (store_id, reference_movement_id)
  WHERE reference_movement_id IS NOT NULL;
