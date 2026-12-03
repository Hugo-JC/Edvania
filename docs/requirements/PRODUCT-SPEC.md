# Especificação de Produto — Edvânia (Fase 0)

**Versão:** 0.1.0  
**Data:** 2026-12-02  
**Estado:** Especificação inicial produzida na Fase 0 (baseada em `MASTER-PLAN.md`, `DOMAIN-CONTRACTS.md` e `PHASE-00-INTRODUCTION.md`)

---

## 1. Visão e Contexto de Produto

Edvânia é uma plataforma SaaS multi-loja de assistência e gestão comercial concebida inicialmente para pequenos comerciantes em Angola (mercearias, lojas de cosméticos e comércio de bairro).

- **Idioma inicial:** Português (`pt-AO` / `pt`).
- **Moeda inicial:** Kwanza Angolano (`AOA` / `Kz`).
- **Fuso horário:** Timestamps persistidos obrigatoriamente em `UTC`; apresentação configurável por loja com referência inicial `Africa/Luanda`.
- **Resiliência operacional:** O produto deve tolerar catálogos incompletos, conectividade intermitente e processos manuais, garantindo correção e revisão humana antes de alterações comerciais críticas.
- **Princípio de autoridade:** A base de dados e as regras determinísticas do backend são a única fonte de verdade. A IA atua exclusivamente como camada interpretativa e de formulação assistida, sem privilégios diretos sobre dados ou operações.

---

## 2. Classificação dos Requisitos

Legenda rigorosa adotada nesta especificação:
- **Confirmado:** Exigido explicitamente no `MASTER-PLAN.md`, `SECURITY-BASELINE.md` ou `ACCEPTANCE-CRITERIA.md`.
- **Recomendado:** Direção arquitetural recomendada nos documentos base, sujeita a validação de implementação na fase respetiva.
- **Hipótese:** Suposição de produto/mercado que carece de evidência operacional ou validação externa.
- **Pendente:** Requisito em aberto que depende de decisão de negócio, fornecedor externo ou revisão jurídica.

---

## 3. Inventário de Requisitos Funcionais (RF)

| ID | Domínio | Requisito | Classificação | Observações / Dependências |
|---|---|---|---|---|
| **RF-01** | Identity & Access | Autenticação de utilizadores e gestão de sessões no servidor | **Confirmado** | Sujeito a escolha final do provedor de Auth (`D-007`) |
| **RF-02** | Identity & Access | Um utilizador pode pertencer a várias lojas com papéis distintos por loja (`Owner`, `Manager`, `Staff`, `Viewer`) | **Confirmado** | Papéis propostos em `D-022`; matriz em `ROLE-PERMISSION-MATRIX.md` |
| **RF-03** | Identity & Access | Troca de contexto de loja ativa sem elevar permissões nem confiar em `store_id` do browser | **Confirmado** | Revalidação server-side obrigatória |
| **RF-04** | Identity & Access | Separação estrita entre administração global da plataforma e papéis de loja | **Confirmado** | Sem usar `user_metadata` editável |
| **RF-05** | Store Management | Criação e configuração de lojas (nome, moeda, fuso horário, dados comerciais básicos) | **Confirmado** | Inicialmente AOA e `Africa/Luanda` |
| **RF-06** | Catalog & Variants | Gestão de categorias, produtos, variantes, SKU/código, unidades explícitas e preço publicado | **Confirmado** | Deve tolerar campos opcionais incompletos |
| **RF-07** | Inventory Ledger | Registo de stock por movimentos imutáveis (entrada, saída, ajuste, correção) com saldo consistente | **Recomendado** | `D-012`; correções geram novos movimentos |
| **RF-08** | Inventory Ledger | Operações sensíveis de stock exigem resumo de impacto e confirmação humana | **Confirmado** | Previne alterações acidentais via chat/IA |
| **RF-09** | Inventory Ledger | Transações atómicas e controlo de concorrência para impedir stock negativo / overselling | **Confirmado** | Política final de reserva pendente (Questão 9) |
| **RF-10** | Customers | Gestão mínima de clientes por loja (isolados por tenant) | **Confirmado** | Minimização de dados pessoais |
| **RF-11** | Orders & Sales | Criação de encomendas com linhas, snapshot de preço e estado inicial `pending` | **Recomendado** | `D-013`; cliente não confirma encomenda sozinho |
| **RF-12** | Orders & Sales | Fluxo de aprovação/rejeição pelo comerciante e conclusão de venda com movimento de stock | **Confirmado** | Política de reserva de stock **Pendente** |
| **RF-13** | Conversations & Memory | Histórico de mensagens, estado ativo com expiração e perfil comercial em 3 camadas | **Confirmado** | Guardar IDs estáveis (`product_id`); política de retenção **Pendente** (`D-021`) |
| **RF-14** | Conversations & UI | Experiência de chat no dashboard e simulador usando ChatCN UI gratuito sobre shadcn/ui | **Confirmado** | `D-003`; validar pacote MIT vs. freemium na Fase 1 |
| **RF-15** | AI Provider Gateway | Classificação de intenção, resposta grounded em dados atuais, extração e resumo com Gemini inicial | **Confirmado** | `D-010`; fallback determinístico obrigatório |
| **RF-16** | AI & Policy Engine | Baixa confiança ou ambiguidade gera pergunta de clarificação ou handoff humano | **Confirmado** | Nunca inventar preço, stock ou confirmação |
| **RF-17** | Documents & OCR | Upload privado de faturas, recibos, notas de compra e comprovativos com revisão humana | **Confirmado** | `D-014`; fornecedor OCR **Pendente** (`D-019`) |
| **RF-18** | Documents & Payment | Imagem/OCR não confirma pagamento; deteção de duplicados é sinal de revisão | **Confirmado** | Integração financeira autorizada **Pendente** (`D-020`) |
| **RF-19** | Commercial History | Histórico comercial unificado (encomendas, vendas, movimentos, documentos, auditoria) | **Confirmado** | Rasto verificável por loja |
| **RF-20** | WhatsApp | Canal oficial Meta Cloud API por loja para atendimento a clientes | **Confirmado** | `D-009`; Tech Provider / Embedded Signup **Pendente** |
| **RF-21** | WhatsApp | Número central Edvânia para comerciantes consultarem/gerirem lojas autorizadas com autenticação | **Confirmado** | Exige verificação de identidade e papel por comando |
| **RF-22** | WhatsApp | Coexistência WhatsApp Business App + Cloud API para lojas elegíveis | **Pendente** | Condicionado a elegibilidade Meta e testes com números +244 |
| **RF-23** | Cost Controls | Medição de utilização (IA, WhatsApp, storage, OCR, infra, jobs) com quotas e alertas por loja | **Confirmado** | Sem cobrança/subscrição automática sem aprovação |
| **RF-24** | Reporting & Dashboard | Dashboard web integrado + simulador de conversas sem necessidade de WhatsApp real | **Confirmado** | Estados loading, empty, error, success, offline/degraded |

### Hipóteses de Produto a Validar em Fases Posteriores
- **H-01:** Pequenos comerciantes em Angola beneficiam de atendimento híbrido via Coexistence (telemóvel + dashboard) antes de migrarem totalmente para número dedicado Cloud API.
- **H-02:** O envio de faturas/comprovativos por foto é frequente o suficiente para justificar pipeline OCR + revisão humana na Fase 7.
- **H-03:** Modelos económicos leves (ex.: variantes Flash/Lite no Gemini) terão precisão suficiente para português angolano informal com fallback determinístico.

---

## 4. Inventário de Requisitos Não Funcionais (RNF)

| ID | Categoria | Requisito | Classificação | Gate / Métrica |
|---|---|---|---|---|
| **RNF-01** | Isolamento | Isolamento multi-tenant rigoroso (RLS + autorização server-side em todas as tabelas e ficheiros) | **Confirmado** | Testes negativos obrigatórios em Fases 2, 3 e 10 |
| **RNF-02** | Segurança | Zero segredos no frontend, prompts, logs ou Git | **Confirmado** | Auditoria de repo e bundle antes de cada fase |
| **RNF-03** | Consistência | Webhooks e operações críticas idempotentes e transacionais | **Confirmado** | Idempotency keys + testes de repetição/concorrência |
| **RNF-04** | Observabilidade | Logs estruturados sem dados sensíveis/PII excessivo e rasto de auditoria | **Confirmado** | Audit log imutável para ações críticas |
| **RNF-05** | Portabilidade | Projeto versionado em GitHub, executável e buildável fora do Google AI Studio | **Confirmado** | Verificação de build local/CI fora do AI Studio |
| **RNF-06** | Fiabilidade | Processamento assíncrono via transactional outbox + worker com retries e estado de falha | **Recomendado** | `D-006`; validar separação de processos |
| **RNF-07** | Recuperabilidade | Backups automatizados e restauro demonstrado em ambiente não produtivo antes de piloto real | **Confirmado** | Bloqueio explícito antes de produção (`R-11`) |
| **RNF-08** | Acessibilidade & UX | Navegação por teclado, leitores de ecrã básicos e layout responsivo | **Confirmado** | Verificação na Fase 9 |
| **RNF-09** | Conformidade Legal | Conformidade com Lei n.º 22/11 (LPDP Angola) e obrigações perante a APD | **Pendente** | Revisão jurídica e notificação APD antes do piloto real |
| **RNF-10** | Latência & Rede | Tolerância a ligações móveis instáveis em Angola; escolha de região cloud de menor latência | **Recomendado** | Avaliar impacto da ausência de região africana no Supabase |

---

## 5. Entidades e Relações Preliminares

Agrupamento preliminar alinhado com os limites definidos em `architecture/DOMAIN-CONTRACTS.md` (a detalhar com tipos, chaves e índices na Fase 3):

1. **Identity & Access:**
   - `users` (perfil mínimo interno associado ao provedor de auth)
   - `store_memberships` (`user_id`, `store_id`, `role`, `status`, timestamps)
   - `platform_admins` (separado de `store_memberships`)
   - `store_invitations` (se aprovado na matriz de papéis)
2. **Stores:**
   - `stores` (`id`, `name`, `slug`, `currency` default `AOA`, `timezone` default `Africa/Luanda`, `status`, `settings`)
3. **Catalog & Inventory:**
   - `categories` (`store_id`, `name`)
   - `products` (`store_id`, `category_id`, `name`, `description`, `status`)
   - `product_variants` (`store_id`, `product_id`, `sku`, `unit`, `price_aoa`, `is_active`)
   - `inventory_movements` (ledger imutável: `store_id`, `variant_id`, `type`, `quantity_delta`, `previous_balance`, `new_balance`, `reason`, `reference_type`, `reference_id`, `operator_user_id`, `created_at`)
   - `inventory_balances` (projeção consistente mantida transacionalmente por `store_id` + `variant_id`)
4. **Customers & Orders:**
   - `customers` (`store_id`, `display_name`, `phone_e164`, `whatsapp_id`, dados mínimos)
   - `orders` (`store_id`, `customer_id`, `status`, `payment_status`, `total_aoa`, `approved_by`, `approved_at`)
   - `order_items` (`store_id`, `order_id`, `variant_id`, `quantity`, `unit_price_snapshot_aoa`, `subtotal_aoa`)
5. **Conversations, Memory & AI:**
   - `conversations` (`store_id`, `customer_id`, `channel`, `status`, `active_context_json`, `context_expires_at`)
   - `messages` (`store_id`, `conversation_id`, `direction`, `sender_type`, `content`, `provider_message_id`, `created_at`)
   - `ai_usage_logs` (`store_id`, `provider`, `model`, `task_type`, `latency_ms`, `tokens_in`, `tokens_out`, `estimated_cost`, `outcome`)
6. **Documents:**
   - `documents` (`store_id`, `storage_path`, `mime_type`, `size_bytes`, `sha256_hash`, `doc_type`, `status`, `uploaded_by`)
   - `document_extractions` (`store_id`, `document_id`, `provider`, `extracted_json`, `confidence_json`, `reviewed_by`, `reviewed_at`)
7. **WhatsApp & Outbox / Audit:**
   - `whatsapp_accounts` (`store_id`, `waba_id`, `phone_number_id`, `display_phone`, `mode`, `status`, segredos apenas server-side/env/secret manager)
   - `webhook_events` (`provider`, `external_event_id`, `signature_valid`, `status`, `received_at`)
   - `outbox_jobs` (`id`, `store_id`, `topic`, `payload`, `idempotency_key`, `attempts`, `status`, `last_error`, `run_after`)
   - `audit_logs` (`store_id`, `actor_user_id`, `action`, `target_type`, `target_id`, `metadata_sanitized`, `created_at`)
   - `usage_quotas` (`store_id`, `metric`, `soft_limit`, `hard_limit`, `current_usage`, `period`)

**Invariantes preliminares de domínio:**
- Todas as entidades de negócio possuem `store_id` obrigatório e não nulo.
- Nenhum domínio altera tabelas privadas de outro domínio diretamente; operações cruzadas passam por serviços de aplicação e transações atómicas.
- `payment_status = 'confirmed'` nunca pode ser definido apenas por `document_extractions`.
