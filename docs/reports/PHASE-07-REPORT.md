# Relatório de Fase — Fase 7: Documentos, OCR e Histórico Comercial

**Data:** 2026-12-03  
**Estado:** `COMPLETED` (todos os critérios de aceitação da Fase 7 verificados)  
**Custo incorrido:** `0 €` (nenhuma nova dependência instalada; nenhum serviço OCR pago ou externo ativado)

---

## 1. Resumo do Âmbito Executado

1. **Migração SQL Aditiva (`supabase/migrations/0009_documents_ocr_review.sql`):**
   - Extensão de `public.documents` com `related_order_id`, `reviewed_by_user_id`, `reviewed_at`, `review_note`, `duplicate_of_document_id` e índices operacionais.
   - Extensão de `public.document_extractions` com `arithmetic_valid`, `arithmetic_warnings`, `duplicate_signals`, `review_decision`, `review_note`.
   - Atualização de `public.v_store_financial_documents` mantendo `WITH (security_invoker = true)` e bloqueio `D-022` para `Staff`/`Viewer`.
2. **Contratos Partilhados e Enum Documental (`src/shared/`):**
   - Alinhamento de `DOCUMENT_STATUSES` em `src/shared/constants.ts` com o enum PostgreSQL (`uploaded`, `extracted`, `pending_review`, `approved`, `rejected`) e adição de `DOCUMENT_TYPES` (`invoice`, `receipt`, `purchase_note`, `payment_proof`, `other`).
   - Schemas Zod em `src/shared/documents-schemas.ts` para envio documental, extração OCR, revisão humana (`note` obrigatório na rejeição) e filtros do histórico comercial.
3. **Pipeline OCR Determinístico, Validação e Revisão `D-014` (`src/server/modules/documents/`, `src/server/modules/storage/`):**
   - `MockOCRProvider` (`0 €`, 100% local e determinístico) implementado atrás da interface `OCRProvider` (`D-019`).
   - `sanitizeOcrText` remove caracteres de controlo, tags HTML e instruções de *prompt injection* (`TM-09`).
   - `validateExtractionArithmetic` verifica coerência entre linhas, subtotal, IVA e total (`0.02 AOA` tolerância), encaminhando divergências para `pending_review`.
   - `detectExtractionDuplicates` deteta ficheiros idênticos (mesmo SHA-256 na loja) e referências/totais repetidos.
   - `DocumentWorkflowService.reviewDocument` aplica `D-014` estritamente: nunca altera saldos de inventário nem define `orders.payment_status = 'confirmed'`, limitando-se a transicionar uma encomenda `unpaid` associada a `payment_proof` aprovado para `pending_review`.
4. **Histórico Comercial Unificado (`RF-19`) e Persistência RLS (`src/server/db/repositories/`):**
   - Endpoint `GET /api/stores/:storeId/commercial-history` agrega encomendas, movimentos de inventário, documentos/extrações (exclusivo a `Owner`/`Manager`) e eventos de auditoria (exclusivo a `Owner`/`Manager`).
   - `PgDocumentRepository` e `PgDocumentExtractionRepository` executam todas as operações sob `db.withAppUser(actorUserId, ...)` com `FORCE RLS`.
   - `customer_memories` incluída em `SNAPSHOT_TABLES_IN_ORDER` (`src/server/db/migrator.ts`).
5. **Interface Web na Loja (`src/client/features/documents/DocumentsPanel.tsx`, `StoreWorkspace.tsx`):**
   - Separador `Documentos & Histórico`: `Staff` vê apenas o envio isolado (`documents:upload`); `Owner`/`Manager` acedem ao arquivo privado, descarga por URL assinado (60s), extração OCR, alertas aritméticos/duplicados, formulário de revisão humana e histórico comercial filtrável.

---

## 2. Verificação dos Critérios de Aceitação

| Critério da Fase 7 | Evidência Verificada | Estado |
|---|---|---|
| Upload privado validado e isolamento `D-022` para `Staff` | `Staff` envia documentos (`201`), mas recebe `403` em `GET /documents`, `GET /documents/:id`, `POST /extract`, `POST /review`, `POST /signed-url` e filtro `type=document` do histórico; sob RLS direto em `PGlite`, `SELECT` em `documents` e `document_extractions` devolve `0` linhas | **Aprovado** |
| Extração OCR estruturada (`MockOCRProvider`, `0 €`) e sanitização | `MockOCRProvider` extrai emitente, NIF, referência, itens e totais validados por Zod; `sanitizeOcrText` remove payloads `<script>` e instruções de *prompt injection* | **Aprovado** |
| Validação aritmética e deteção de duplicados | Divergências entre linhas/subtotal/IVA/total e duplicados SHA-256 ou `(referenceNumber, totalAoa)` marcam automaticamente `status = 'pending_review'` e geram alertas + evento de auditoria | **Aprovado** |
| Revisão humana obrigatória (`D-014`) sem efeito automático em stock/pagamento | Testes unitários e de integração confirmam que aprovar fatura ou comprovativo mantém `quantity_on_hand` inalterado e nunca define `paymentStatus = 'confirmed'` (apenas `unpaid → pending_review` em `payment_proof` ligado a encomenda) | **Aprovado** |
| Histórico comercial unificado (`RF-19`) com filtro por papel | `Owner`/`Manager` consultam `order`, `inventory`, `document` e `audit`; `Staff` consulta `order` e `inventory` sem exposição de `document` | **Aprovado** |
| Isolamento multi-tenant e persistência em `PGlite`/PostgreSQL | Loja B bloqueada na API (`403`/`404`) e em SQL direto sob `edvania_app` (`FORCE RLS`) | **Aprovado** |

---

## 3. Evidências de Comandos e Testes Executados

| Verificação | Resultado |
|---|---|
| `npm run format` | Passou (`117` ficheiros verificados) |
| `npm run typecheck` (`tsc --noEmit`) | Passou (`0` erros) |
| `npm run lint:code` (`biome lint`) | Passou (`117` ficheiros, `0` erros, `0` avisos) |
| `npm run test` (`vitest run`) | **21 ficheiros, 49/49 testes aprovados** (incluindo `documents-ocr.test.ts`, `documents-api.test.ts`, `documents-rls.test.ts` e `db-migrations-rls.test.ts` com `9` migrações) |
| `npm run build` (`vite build`) | Passou (`dist/` gerado sem erros; verificado `CLEAN_DIST` sem exposição de segredos) |

---

## 4. Próxima Fase Possível

- **Próxima fase:** Fase 8 — WhatsApp (`docs/implementation/PHASE-ROADMAP.md`).
- **Estado de autorização:** **Não autorizada.** Requer diagnóstico, verificação dos requisitos Meta/Coexistence/sandbox (`D-009`) e autorização explícita antes de qualquer implementação.
