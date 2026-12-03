-- 0005_private_storage_policies.sql
-- Políticas SQL para Storage privado no Supabase (storage.buckets + storage.objects)
-- Aplicadas de forma condicional para manter portabilidade entre Postgres puro/PGlite e Supabase Storage.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES (
      'store-documents',
      'store-documents',
      false,
      10485760,
      ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
    )
    ON CONFLICT (id) DO UPDATE SET
      public = false,
      file_size_limit = 10485760,
      allowed_mime_types = ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS edvania_store_docs_select ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS edvania_store_docs_insert ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS edvania_store_docs_delete ON storage.objects';

    -- Leitura/download privado restrito a Owner e Manager da loja correspondente ao prefixo stores/<store_id>/...
    EXECUTE $policy$
      CREATE POLICY edvania_store_docs_select ON storage.objects
      FOR SELECT
      USING (
        bucket_id = 'store-documents'
        AND split_part(name, '/', 1) = 'stores'
        AND split_part(name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
        AND public.app_user_has_store_role(
          split_part(name, '/', 2)::uuid,
          ARRAY['owner', 'manager']::public.store_role[]
        )
      )
    $policy$;

    -- Upload privado permitido a Owner, Manager e Staff da loja respetiva (D-022)
    EXECUTE $policy$
      CREATE POLICY edvania_store_docs_insert ON storage.objects
      FOR INSERT
      WITH CHECK (
        bucket_id = 'store-documents'
        AND split_part(name, '/', 1) = 'stores'
        AND split_part(name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
        AND public.app_user_has_store_role(
          split_part(name, '/', 2)::uuid,
          ARRAY['owner', 'manager', 'staff']::public.store_role[]
        )
      )
    $policy$;

    -- Eliminação restrita ao Owner da loja
    EXECUTE $policy$
      CREATE POLICY edvania_store_docs_delete ON storage.objects
      FOR DELETE
      USING (
        bucket_id = 'store-documents'
        AND split_part(name, '/', 1) = 'stores'
        AND split_part(name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
        AND public.app_user_has_store_role(
          split_part(name, '/', 2)::uuid,
          ARRAY['owner']::public.store_role[]
        )
      )
    $policy$;
  END IF;
END
$$;
