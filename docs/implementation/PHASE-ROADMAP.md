# Roadmap Detalhado de Fases — Edvânia (Fase 0)

**Data:** 2026-12-02  
**Sequência base:** Fases 0 a 10 conforme `MASTER-PLAN.md` e `phases/PHASE-01` a `PHASE-10`.  
**Regra:** Nenhuma fase pode ser iniciada sem relatório da fase anterior, critérios de aceitação verificados e autorização explícita do utilizador.

---

## 1. Resumo das Fases e Gates de Entrada/Saída

| Fase | Objetivo | Gate de Entrada | Principais Entregáveis | Gate de Saída / Critério Crítico |
|---|---|---|---|---|
| **0 — Introdução e Diagnóstico** | Especificar produto, arquitetura, ameaças, papéis, integrações e roadmap sem alterar código | Pacote de planeamento + inspeção real do workspace | `docs/requirements/*`, `docs/architecture/*`, `docs/security/*`, `docs/integrations/*`, `docs/implementation/*`, `docs/PROJECT-STATE.md`, `docs/DECISION-LOG.md`, `docs/RISK-REGISTER.md`, `docs/CHANGELOG.md`, `docs/reports/PHASE-00-REPORT.md` | Nenhuma alteração de código/dependências; todos requisitos classificados; pedido da Fase 1 preparado |
| **1 — Fundação Técnica** | Estruturar monólito modular portátil, configs/env, qualidade (lint/typecheck/tests/CI) e UI base | Aprovação explícita da Fase 0 concluída; decisão sobre `typescript 7.0.2`, lockfile e `leonickson1/chatcn` (MIT) vs. shadcn | Estrutura `src/client`, `src/server`, `src/shared`; validação env Zod; ESLint/Prettier/Vitest; Playwright base; `.github/workflows/ci.yml` sem deploy; decisão ORM (`D-017`) | Build, typecheck e CI verdes fora do AI Studio; frontend e backend arrancam em dev; zero segredos |
| **2 — Identidade e Multi-tenancy** | Autenticação, memberships, papéis e contexto ativo de loja | Matriz de permissões (`docs/security/ROLE-PERMISSION-MATRIX.md`) aprovada pelo utilizador | Modelo de sessão, `store_memberships`, troca segura de loja ativa, guardas server-side, gestão de membros (conforme matriz) | Testes negativos cross-tenant A vs. B passam; remoção de membership bloqueia acesso imediatamente |
| **3 — Base de Dados, RLS e Storage** | Schema versionado, migrações reproduzíveis, RLS completa e Storage privado | Decisão final Supabase vs. Postgres alternativo (`D-007`) e ORM/migrations (`D-017`) | ERD, dicionário de dados, migrations SQL, policies `SELECT/INSERT/UPDATE(USING+WITH CHECK)/DELETE`, bucket privado, guião backup/restauro | Zero tabelas expostas sem RLS; Storage isola Loja A de Loja B; restauro de teste demonstrado |
| **4 — Lojas, Catálogo e Inventário** | Gestão operacional de loja, catálogo, variantes e Inventory Ledger imutável | Schema/RLS e domínio Contracts fechados | CRUD lojas/categorias/produtos/variantes/unidades, `inventory_movements` + `inventory_balances`, confirmação humana, UI catálogo/stock | Transações concorrentes não geram stock negativo; correções não apagam histórico; sem permissão não altera stock |
| **5 — Clientes, Encomendas e Vendas** | Fluxo comercial completo sem WhatsApp real | Política final de reserva de stock aprovada (Questão 9) | Clientes por loja, encomendas `pending` com snapshot de preço, aprovação/rejeição humana, conclusão de venda, histórico básico | Cliente não confirma encomenda sozinho; transições inválidas recusadas; zero overselling sob concorrência |
| **6 — Conversação, Memória e IA** | Motor conversacional, memória 3 camadas e AI Provider Gateway | Política de retenção/expiração de contexto definida (`D-021`) e budgets de tokens | Normalização, `ConversationEngine`, `AIProviderGateway` (`MockAIProvider` + `GeminiProvider`), schemas de tools, fallback determinístico, quotas | IA sem SQL livre nem segredos; prompt injection bloqueado; ambiguidade pede clarificação; fallback offline funciona |
| **7 — Documentos e Histórico Comercial** | Upload privado, OCR/extração assistida e revisão humana | Estratégia/fornecedor OCR avaliado (`D-019`) usando `MockOCRProvider` inicial | Upload validado (MIME/magic bytes), pipeline extração, validação aritmética, sinalização de duplicados, UI revisão, histórico unificado | Documento não altera stock antes de aprovação; OCR não confirma pagamento; acesso a ficheiros isolado por loja |
| **8 — WhatsApp e Onboarding** | Integração oficial Meta Cloud API em ambiente de desenvolvimento/teste | Fases 2–7 aprovadas; conta Meta de teste, verificação Tech Provider/Embedded Signup, tarifário Angola (+244) revisto | Verificação webhook + HMAC, deduplicação idempotente, mapping número→loja, envio/receção teste, fluxo número central autenticado | Webhook inválido rejeitado; evento duplicado idempotente; zero tokens no cliente/logs; zero mensagens a clientes reais |
| **9 — Dashboard e Experiência Integrada** | Consolidação UX do dashboard e simulador completo com ChatCN UI gratuito | Componentes de domínio prontos; seleção final ChatCN MIT | Dashboard multi-loja, gestão membros/notificações, simulador cliente + comerciante com ChatCN UI, estados loading/empty/error/offline, acessibilidade | Fluxos E2E prioritários aprovados no Playwright sem WhatsApp real; ações sem permissão não são executáveis |
| **10 — Testes Integrados e Piloto Controlado** | Validação end-to-end de segurança, recuperação, custos e prontidão para piloto | Todas as fases anteriores aprovadas; ensaio de backup/restauro | Suite completa isolamento/abuso/webhooks/concorrência/indisponibilidade/quotas, revisão ASVS/LPDP-APD, runbook de incidentes | Todos os 10 cenários mínimos passam; gate jurídico/Meta/billing/suporte aprovado antes de qualquer piloto real |

---

## 2. Observações sobre Ordem e Paralelismo Permitido

- Conforme `PROJECT-STATE.md`, o **desenvolvimento visual/UI do dashboard e simulador** pode usar dados sintéticos locais antes de ligar WhatsApp real, mas **não pode saltar critérios de segurança e isolamento de dados** antes de integrar canais ou dados reais.
- Nenhuma integração paga ou com cartão (Supabase Pro, Gemini Paid Tier, Cloud Run, Meta produção, OCR pago) será ativada até autorização explícita nas respetivas fases.
