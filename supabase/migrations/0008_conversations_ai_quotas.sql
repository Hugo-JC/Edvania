-- 0008_conversations_ai_quotas.sql
-- Fase 6: Conversação, memória em 3 camadas, retenção D-021, quotas e AI usage

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS merchant_user_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS memory_summary TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pending_action JSONB NULL,
  ADD COLUMN IF NOT EXISTS handoff_reason TEXT NULL,
  ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS retention_expires_at TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_context_expiry
  ON public.conversations (store_id, context_expires_at)
  WHERE context_expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_conversations_retention_expiry
  ON public.conversations (store_id, retention_expires_at)
  WHERE retention_expires_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.customer_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
  customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  preferences_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  frequent_variant_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes_summary TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_customer_memories_store_customer UNIQUE (store_id, customer_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_memories_store
  ON public.customer_memories (store_id, updated_at DESC);

ALTER TABLE public.customer_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_memories FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS customer_memories_select ON public.customer_memories;
CREATE POLICY customer_memories_select ON public.customer_memories
  FOR SELECT USING (
    public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[])
  );

DROP POLICY IF EXISTS customer_memories_insert ON public.customer_memories;
CREATE POLICY customer_memories_insert ON public.customer_memories
  FOR INSERT WITH CHECK (
    public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[])
  );

DROP POLICY IF EXISTS customer_memories_update ON public.customer_memories;
CREATE POLICY customer_memories_update ON public.customer_memories
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));

DROP POLICY IF EXISTS customer_memories_delete ON public.customer_memories;
CREATE POLICY customer_memories_delete ON public.customer_memories
  FOR DELETE USING (
    public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_memories TO edvania_app;

-- Completar políticas de escrita em usage_quotas para Owner/Manager (D-022)
DROP POLICY IF EXISTS usage_quotas_insert_lead ON public.usage_quotas;
CREATE POLICY usage_quotas_insert_lead ON public.usage_quotas
  FOR INSERT WITH CHECK (
    public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
  );

DROP POLICY IF EXISTS usage_quotas_update_lead ON public.usage_quotas;
CREATE POLICY usage_quotas_update_lead ON public.usage_quotas
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));

GRANT INSERT, UPDATE ON public.usage_quotas TO edvania_app;
GRANT UPDATE (status, attempts, last_error, run_after, updated_at) ON public.outbox_jobs TO edvania_app;
