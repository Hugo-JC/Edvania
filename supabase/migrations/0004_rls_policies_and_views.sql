-- 0004_rls_policies_and_views.sql
-- Row Level Security (ENABLE + FORCE), papel restrito, grants revistos, funções auditadas e views security_invoker

-- 1. Criar papel de aplicação restrito (sem SUPERUSER nem BYPASSRLS)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'edvania_app') THEN
    CREATE ROLE edvania_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOREPLICATION;
  END IF;
END
$$;

-- 2. Revogar privilégios amplos de PUBLIC (e de anon/authenticated quando existirem no Supabase)
REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO edvania_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO edvania_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO edvania_app;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT USAGE ON SCHEMA public TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
  END IF;
END
$$;

-- 3. Funções auxiliares de contexto e autorização (auditadas)
-- Lê o identificador do utilizador autenticado definido pela sessão transacional do backend
-- ou pelo claim JWT quando executado via Supabase.
CREATE OR REPLACE FUNCTION public.app_current_user_id()
RETURNS UUID
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  raw_app_user TEXT;
  raw_jwt_sub TEXT;
  raw_claims TEXT;
BEGIN
  raw_app_user := NULLIF(current_setting('app.current_user_id', true), '');
  IF raw_app_user IS NOT NULL THEN
    RETURN raw_app_user::uuid;
  END IF;

  raw_jwt_sub := NULLIF(current_setting('request.jwt.claim.sub', true), '');
  IF raw_jwt_sub IS NOT NULL THEN
    RETURN raw_jwt_sub::uuid;
  END IF;

  raw_claims := NULLIF(current_setting('request.jwt.claims', true), '');
  IF raw_claims IS NOT NULL THEN
    RETURN NULLIF((raw_claims::jsonb ->> 'sub'), '')::uuid;
  END IF;

  RETURN NULL;
EXCEPTION
  WHEN invalid_text_representation THEN
    RETURN NULL;
END;
$$;

-- Justificativa SECURITY DEFINER: estritamente necessária em Postgres para consultar
-- public.store_memberships dentro das policies de RLS (incluindo a própria tabela
-- store_memberships) sem provocar recursão infinita de RLS.
-- Restrições: STABLE (somente leitura), search_path fixo, EXECUTE revogado de PUBLIC.
CREATE OR REPLACE FUNCTION public.app_user_has_store_role(
  target_store_id UUID,
  allowed_roles public.store_role[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.store_memberships sm
    JOIN public.stores s ON s.id = sm.store_id
    WHERE sm.store_id = target_store_id
      AND sm.user_id = public.app_current_user_id()
      AND sm.status = 'active'
      AND s.status = 'active'
      AND sm.role = ANY(allowed_roles)
  );
$$;

REVOKE ALL ON FUNCTION public.app_current_user_id() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_user_has_store_role(UUID, public.store_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_current_user_id() TO edvania_app;
GRANT EXECUTE ON FUNCTION public.app_user_has_store_role(UUID, public.store_role[]) TO edvania_app;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.app_current_user_id() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.app_user_has_store_role(UUID, public.store_role[]) TO authenticated;
  END IF;
END
$$;

-- 4. Ativar e FORÇAR RLS em todas as tabelas expostas no schema public
DO $$
DECLARE
  tbl TEXT;
  all_tables TEXT[] := ARRAY[
    'users', 'stores', 'sessions', 'password_resets', 'platform_admins',
    'store_memberships', 'store_invitations', 'audit_logs',
    'categories', 'products', 'product_variants',
    'inventory_movements', 'inventory_balances',
    'customers', 'orders', 'order_items',
    'conversations', 'messages', 'ai_usage_logs',
    'documents', 'document_extractions',
    'whatsapp_accounts', 'webhook_events', 'outbox_jobs', 'usage_quotas'
  ];
BEGIN
  FOREACH tbl IN ARRAY all_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', tbl);
  END LOOP;
END
$$;

-- 5. Policies por tabela e operação (SELECT, INSERT, UPDATE com USING + WITH CHECK, DELETE)

-- users: utilizador vê e edita apenas o seu próprio perfil
CREATE POLICY users_select_self ON public.users
  FOR SELECT USING (id = public.app_current_user_id());
CREATE POLICY users_update_self ON public.users
  FOR UPDATE
  USING (id = public.app_current_user_id())
  WITH CHECK (id = public.app_current_user_id());

-- sessions: apenas o próprio utilizador
CREATE POLICY sessions_select_self ON public.sessions
  FOR SELECT USING (user_id = public.app_current_user_id());
CREATE POLICY sessions_update_self ON public.sessions
  FOR UPDATE
  USING (user_id = public.app_current_user_id())
  WITH CHECK (user_id = public.app_current_user_id());
CREATE POLICY sessions_delete_self ON public.sessions
  FOR DELETE USING (user_id = public.app_current_user_id());

-- password_resets & platform_admins: bloqueados ao papel de loja/app por omissão
CREATE POLICY password_resets_deny_app ON public.password_resets
  FOR ALL USING (false) WITH CHECK (false);
CREATE POLICY platform_admins_select_self ON public.platform_admins
  FOR SELECT USING (user_id = public.app_current_user_id());

-- stores: leitura para membros ativos; criação para autenticados; edição para owner/manager
CREATE POLICY stores_select_member ON public.stores
  FOR SELECT USING (
    public.app_user_has_store_role(id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[])
  );
CREATE POLICY stores_insert_auth ON public.stores
  FOR INSERT WITH CHECK (public.app_current_user_id() IS NOT NULL);
CREATE POLICY stores_update_owner_manager ON public.stores
  FOR UPDATE
  USING (public.app_user_has_store_role(id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(id, ARRAY['owner', 'manager']::public.store_role[]));

-- store_memberships (D-022): leitura própria ou owner/manager; gestão apenas owner
CREATE POLICY memberships_select_self_or_lead ON public.store_memberships
  FOR SELECT USING (
    user_id = public.app_current_user_id()
    OR public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
  );
CREATE POLICY memberships_insert_owner ON public.store_memberships
  FOR INSERT WITH CHECK (
    public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[])
  );
CREATE POLICY memberships_update_owner ON public.store_memberships
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));
CREATE POLICY memberships_delete_owner ON public.store_memberships
  FOR DELETE USING (
    public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[])
  );

-- store_invitations (D-022): owner gere convites; manager vê convites da loja
CREATE POLICY invitations_select_lead ON public.store_invitations
  FOR SELECT USING (
    public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
  );
CREATE POLICY invitations_insert_owner ON public.store_invitations
  FOR INSERT WITH CHECK (
    public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[])
  );
CREATE POLICY invitations_update_owner ON public.store_invitations
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

-- audit_logs: append-only; leitura apenas owner/manager
CREATE POLICY audit_select_lead ON public.audit_logs
  FOR SELECT USING (
    store_id IS NOT NULL
    AND public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
  );
CREATE POLICY audit_insert_actor ON public.audit_logs
  FOR INSERT WITH CHECK (
    actor_user_id = public.app_current_user_id()
    AND (
      store_id IS NULL
      OR public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[])
    )
  );
CREATE POLICY audit_no_update ON public.audit_logs FOR UPDATE USING (false) WITH CHECK (false);
CREATE POLICY audit_no_delete ON public.audit_logs FOR DELETE USING (false);

-- categories, products, product_variants: todos leem; owner/manager escrevem
CREATE POLICY categories_select ON public.categories
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY categories_insert ON public.categories
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY categories_update ON public.categories
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY categories_delete ON public.categories
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));

CREATE POLICY products_select ON public.products
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY products_insert ON public.products
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY products_update ON public.products
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY products_delete ON public.products
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));

CREATE POLICY variants_select ON public.product_variants
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY variants_insert ON public.product_variants
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY variants_update ON public.product_variants
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY variants_delete ON public.product_variants
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));

-- inventory_movements (append-only) e inventory_balances
CREATE POLICY inv_movements_select ON public.inventory_movements
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY inv_movements_insert ON public.inventory_movements
  FOR INSERT WITH CHECK (
    operator_user_id = public.app_current_user_id()
    AND (
      (movement_type IN ('inbound', 'outbound', 'sale') AND public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]))
      OR public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
    )
  );
CREATE POLICY inv_movements_no_update ON public.inventory_movements FOR UPDATE USING (false) WITH CHECK (false);
CREATE POLICY inv_movements_no_delete ON public.inventory_movements FOR DELETE USING (false);

CREATE POLICY inv_balances_select ON public.inventory_balances
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY inv_balances_insert ON public.inventory_balances
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY inv_balances_update ON public.inventory_balances
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY inv_balances_delete ON public.inventory_balances
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

-- customers
CREATE POLICY customers_select ON public.customers
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY customers_insert ON public.customers
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY customers_update ON public.customers
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY customers_delete ON public.customers
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

-- orders & order_items (D-022: staff cria pending; apenas owner/manager aprovam ou alteram estado)
CREATE POLICY orders_select ON public.orders
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY orders_insert ON public.orders
  FOR INSERT WITH CHECK (
    public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[])
    AND (
      status = 'pending'
      OR public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
    )
  );
CREATE POLICY orders_update ON public.orders
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY orders_delete ON public.orders
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

CREATE POLICY order_items_select ON public.order_items
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY order_items_insert ON public.order_items
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY order_items_update ON public.order_items
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY order_items_delete ON public.order_items
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));

-- conversations, messages, ai_usage_logs
CREATE POLICY conversations_select ON public.conversations
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY conversations_insert ON public.conversations
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY conversations_update ON public.conversations
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY conversations_delete ON public.conversations
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

CREATE POLICY messages_select ON public.messages
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff', 'viewer']::public.store_role[]));
CREATE POLICY messages_insert ON public.messages
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY messages_no_update ON public.messages FOR UPDATE USING (false) WITH CHECK (false);
CREATE POLICY messages_delete ON public.messages
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

CREATE POLICY ai_usage_select ON public.ai_usage_logs
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY ai_usage_insert ON public.ai_usage_logs
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));

-- documents & document_extractions (D-022: staff apenas faz INSERT/upload; leitura financeira apenas owner/manager)
CREATE POLICY documents_select_lead ON public.documents
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY documents_insert_upload ON public.documents
  FOR INSERT WITH CHECK (
    uploaded_by_user_id = public.app_current_user_id()
    AND public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[])
  );
CREATE POLICY documents_update_lead ON public.documents
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY documents_delete_owner ON public.documents
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

CREATE POLICY doc_extractions_select_lead ON public.document_extractions
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY doc_extractions_insert_lead ON public.document_extractions
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));
CREATE POLICY doc_extractions_update_lead ON public.document_extractions
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));

-- whatsapp_accounts, webhook_events, outbox_jobs, usage_quotas
CREATE POLICY whatsapp_select ON public.whatsapp_accounts
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[]));
CREATE POLICY whatsapp_manage_owner ON public.whatsapp_accounts
  FOR INSERT WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));
CREATE POLICY whatsapp_update_owner ON public.whatsapp_accounts
  FOR UPDATE
  USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]))
  WITH CHECK (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));
CREATE POLICY whatsapp_delete_owner ON public.whatsapp_accounts
  FOR DELETE USING (public.app_user_has_store_role(store_id, ARRAY['owner']::public.store_role[]));

CREATE POLICY webhook_events_select_lead ON public.webhook_events
  FOR SELECT USING (
    store_id IS NOT NULL
    AND public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
  );

CREATE POLICY outbox_jobs_select_lead ON public.outbox_jobs
  FOR SELECT USING (
    store_id IS NOT NULL
    AND public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[])
  );
CREATE POLICY outbox_jobs_insert_member ON public.outbox_jobs
  FOR INSERT WITH CHECK (
    store_id IS NOT NULL
    AND public.app_user_has_store_role(store_id, ARRAY['owner', 'manager', 'staff']::public.store_role[])
  );

CREATE POLICY usage_quotas_select_lead ON public.usage_quotas
  FOR SELECT USING (public.app_user_has_store_role(store_id, ARRAY['owner', 'manager']::public.store_role[]));

-- 6. Views seguras com security_invoker = true (PostgreSQL 15+)
CREATE OR REPLACE VIEW public.v_user_active_stores
WITH (security_invoker = true) AS
SELECT
  s.id AS store_id,
  s.name AS store_name,
  s.currency,
  s.timezone,
  s.status AS store_status,
  sm.user_id,
  sm.role,
  sm.created_at AS joined_at
FROM public.stores s
JOIN public.store_memberships sm ON sm.store_id = s.id
WHERE s.status = 'active'
  AND sm.status = 'active'
  AND sm.user_id = public.app_current_user_id();

CREATE OR REPLACE VIEW public.v_store_financial_documents
WITH (security_invoker = true) AS
SELECT
  d.id,
  d.store_id,
  d.original_filename,
  d.mime_type,
  d.size_bytes,
  d.doc_type,
  d.status,
  d.uploaded_by_user_id,
  d.created_at
FROM public.documents d;

GRANT SELECT ON public.v_user_active_stores TO edvania_app;
GRANT SELECT ON public.v_store_financial_documents TO edvania_app;
