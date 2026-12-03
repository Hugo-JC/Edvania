# Relatório de Fase — Fase 6: Conversação, Memória e IA

**Data:** 2026-12-03  
**Estado:** `COMPLETED` (todos os critérios de aceitação da Fase 6 verificados)  
**Custo incorrido:** `0 €` (nenhuma nova dependência instalada; nenhum serviço externo pago ou billing ativado)

---

## 1. Resumo do Âmbito Executado

1. **Migração SQL Aditiva (`supabase/migrations/0008_conversations_ai_quotas.sql`):**
   - Extensão de `public.conversations` com `merchant_user_id`, `memory_summary`, `pending_action`, `handoff_reason`, `last_message_at`, `retention_expires_at` e índices de expiração.
   - Criação de `public.customer_memories` com `ENABLE + FORCE ROW LEVEL SECURITY` e policies alinhadas com `D-022`.
   - Adição das policies `usage_quotas_insert_lead` e `usage_quotas_update_lead` (`Owner`/`Manager`) em `public.usage_quotas`.
2. **Política Base `D-021` e Contratos Partilhados (`src/shared/`):**
   - Definição em `StoreSettings` de `conversationContextTtlHours = 24` (`1–168h`) e `messageRetentionDays = 90` (`7–730d`), configuráveis por `Owner`/`Manager` em `StoreSettingsPanel.tsx`.
   - Schemas Zod em `src/shared/conversations-ai-schemas.ts` para criação de conversas, envio de turnos, consultas centrais read-only, confirmação humana de propostas, handoff, quotas e saída estruturada da IA.
3. **AI Provider Gateway, Quotas e Fallback (`src/server/modules/ai/`):**
   - Normalização de mensagens inbound (`normalizeInboundMessage`) e barreira determinística contra *prompt injection*, pedidos de segredos e SQL arbitrário (`detectPromptInjection`).
   - `MockAIProvider` ativo por omissão nos testes e quando `GEMINI_API_KEY` não está configurada; `GeminiProvider` server-side opcional (`gemini-4-hydrogen` com timeout, schema JSON estrito e delimitação de texto não confiável `<untrusted_user_message>`).
   - Higienização de *grounding* (`sanitizeDecisionGrounding`) garantindo que variantes e encomendas propostas existem exclusivamente na loja ativa.
   - Metering e quotas por loja (`ai_requests_daily`, `ai_tokens_monthly`) em `PgAiUsageRepository` com bloqueio `FOR UPDATE`, aviso em `softLimit` e ativação automática de `buildDeterministicFallbackDecision` em `hardLimit`, modo offline ou falha do provider.
4. **Motor Conversacional, Memória em 3 Camadas e Worker (`src/server/modules/conversations/`, `src/server/worker.ts`):**
   - Camada 1 (`messages`), Camada 2 (`active_context` + `pending_action` com expiração `24h`), Camada 3 (`customer_memories` com variantes frequentes e resumo operacional).
   - Propostas (`create_pending_order`, `inventory_movement`, `order_decision`) nunca executam alterações automaticamente: exigem confirmação explícita (`awaiting_confirmation`) e revalidação `D-022` no servidor (`Staff` cria encomendas `pending`, nunca aprova/rejeita nem movimenta sem permissão; `Viewer` apenas leitura).
   - `runWorkerTick({ conversationRepo })` limpa contextos ativos expirados mantendo preservado o histórico de mensagens.
5. **Interface Web na Loja (`src/client/features/conversations/ConversationsPanel.tsx`, `StoreWorkspace.tsx`, `StoreSettingsPanel.tsx`):**
   - Separador `Conversas & IA` com criação de sessões (simulador de cliente e número central), simulação offline, aprovação/cancelamento de propostas pendentes, handoff humano, consulta rápida read-only e painel de quotas/registos de IA para `Owner`/`Manager`.

---

## 2. Verificação dos Critérios de Aceitação

| Critério da Fase 6 | Evidência Verificada | Estado |
|---|---|---|
| Guardrails contra *prompt injection* e zero SQL livre da IA (`D-011`, `TM-04`) | `detectPromptInjection` bloqueia instruções de sistema/SQL/segredos antes de chamar qualquer provider externo e regista `ai.prompt_injection_blocked`; testes unitários comprovam `0` chamadas ao provider | **Aprovado** |
| Grounding em catálogo/stock/encomendas da loja e clarificação em ambiguidade | Respostas consultam preços/stock reais em AOA e variantes da loja; pedidos ambíguos (`Óleo Vegetal` com 2 variantes) pedem clarificação; IDs inventados por provider são descartados pelo gateway | **Aprovado** |
| Ações comerciais exigem confirmação humana e matriz `D-022` | Encomendas propostas nascem apenas após `confirmPendingAction(true)` e sempre em `pending` (`D-013`); `Staff` bloqueado em `order_decision` e `/ai-usage`; `Viewer` bloqueado em escrita (`403`) | **Aprovado** |
| Memória em 3 camadas, expiração `D-021` e retenção | `customer_memories` guarda variantes frequentes; expiração do contexto (`24h` ou `runWorkerTick`) limpa `active_context`/`pending_action` preservando `messages`; `retention/purge` apaga apenas registos vencidos | **Aprovado** |
| Quotas por loja e fallback determinístico automático | Aviso em `softLimit`, bloqueio em `hardLimit` com `0` chamadas externas e fallback determinístico também testado em falha do provider e `simulateOffline` | **Aprovado** |
| Isolamento multi-tenant e `FORCE RLS` na BD | Testes negativos Loja A vs. Loja B na API (`403`) e em `PGlite` sob `edvania_app` (`FORCE RLS` em `customer_memories`, `conversations`, `messages`, `usage_quotas`, `ai_usage_logs`) | **Aprovado** |

---

## 3. Evidências de Comandos e Testes Executados

| Verificação | Resultado |
|---|---|
| `npm run format` | Passou (`106` ficheiros verificados) |
| `npm run typecheck` (`tsc --noEmit`) | Passou (`0` erros) |
| `npm run lint:code` (`biome lint`) | Passou (`106` ficheiros, `0` erros, `0` avisos) |
| `npm run test` (`vitest run`) | **18 ficheiros, 43/43 testes aprovados** (incluindo `conversations-ai.test.ts`, `conversations-api.test.ts`, `conversations-rls.test.ts` e `db-migrations-rls.test.ts` com `8` migrações) |
| `npm run build` (`vite build`) | Passou (`dist/` gerado sem erros; verificado que não expõe `GEMINI_API_KEY` nem `SUPABASE_SERVICE_ROLE_KEY`) |

---

## 4. Próxima Fase Possível

- **Próxima fase:** Fase 7 — Documentos, OCR e revisão assistida (`docs/implementation/PHASE-ROADMAP.md`).
- **Estado de autorização:** **Não autorizada.** Requer análise prévia, alinhamento da estratégia `MockOCRProvider` / `D-019` e autorização explícita antes de qualquer alteração.
