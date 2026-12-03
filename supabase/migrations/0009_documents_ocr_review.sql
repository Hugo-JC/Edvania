-- 0009_documents_ocr_review.sql
-- Fase 7: Extensões para associação de encomenda, revisão humana D-014,
-- validação aritmética determinística e deteção de duplicados em OCR

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS related_order_id UUID NULL REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_by_user_id UUID NULL REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS review_note TEXT NULL,
  ADD COLUMN IF NOT EXISTS duplicate_of_document_id UUID NULL REFERENCES public.documents(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_documents_store_status_created
  ON public.documents (store_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_store_order
  ON public.documents (store_id, related_order_id)
  WHERE related_order_id IS NOT NULL;

ALTER TABLE public.document_extractions
  ADD COLUMN IF NOT EXISTS arithmetic_valid BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS arithmetic_warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS duplicate_signals JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS review_decision TEXT NULL,
  ADD COLUMN IF NOT EXISTS review_note TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_doc_extractions_store_created
  ON public.document_extractions (store_id, created_at DESC);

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
  d.created_at,
  d.related_order_id,
  d.reviewed_by_user_id,
  d.reviewed_at,
  d.review_note,
  d.duplicate_of_document_id,
  d.updated_at
FROM public.documents d;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.documents TO edvania_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_extractions TO edvania_app;
GRANT SELECT ON public.v_store_financial_documents TO edvania_app;
