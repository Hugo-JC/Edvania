# Validação de Integrações, Custos e Requisitos Externos — Edvânia (Fase 0)

**Data de consulta à documentação oficial:** 2026-12-02 (22:37 PST / 2026-12-03 06:37 UTC)  
**Regra de rigor:** Factos documentados são separados explicitamente de recomendações e hipóteses. Nenhum serviço externo foi ativado ou testado com credenciais na Fase 0.

---

## 1. Matriz de Fontes Oficiais Consultadas

| Tecnologia / Entidade | URL Oficial Consultada | Data de Consulta | Factos Confirmados |
|---|---|---|---|
| **Google AI Studio Build Mode** | `https://ai.google.dev/gemini-api/docs/aistudio-build-mode` | 2026-12-02 | Constrói apps Web full-stack (React + servidor Node.js na porta 3000) com preview ao vivo e deploy opcional em Cloud Run. |
| **Gemini API Pricing & Privacy** | `https://ai.google.dev/gemini-api/docs/pricing` | 2026-12-02 | Modelo dual: Free Tier (com rate limits; dados podem ser usados pela Google para melhorar produtos) e Paid Tier (pay-as-you-go por milhão de tokens, context caching, batch 50% desconto, e garantia de privacidade de que os dados não são usados para melhorar produtos Google). |
| **Google Cloud Run** | `https://cloud.google.com/run/pricing` e `https://cloud.google.com/free` | 2026-12-02 | Oferece camada *Always Free* mensal, mas **exige conta de faturação Google Cloud com cartão/método de pagamento válido** para verificação de identidade mesmo dentro dos limites gratuitos. |
| **Supabase Billing & Free Plan** | `https://supabase.com/docs/guides/platform/billing-on-supabase` | 2026-12-02 | **Free Plan ($0/mês):** não exige cartão; até 2 projetos ativos; 500 MB DB; 1 GB Storage; 50.000 MAUs; **pausa automática após 7 dias de inatividade de queries Postgres**; **sem backups automáticos** (apenas dump manual). **Pro Plan ($25/mês):** exige cartão; remove pausa; inclui backups diários retidos por 7 dias (apenas DB, não Storage) e 8 GB DB / 100 GB Storage. |
| **Supabase Regions** | `https://supabase.com/docs/guides/platform/regions` | 2026-12-02 | Suporta Américas, Europa (`eu-west-1` Irlanda, `eu-west-2` Londres, `eu-west-3` Paris, `eu-central-1` Frankfurt, etc.) e Ásia-Pacífico. **Não oferece região gerida em África** (ex.: Cape Town `af-south-1`). |
| **Supabase Storage & RLS** | `https://supabase.com/docs/guides/storage` e `https://supabase.com/docs/guides/database/postgres/row-level-security` | 2026-12-02 | Buckets são privados por omissão; Free Plan limita tamanho global máximo por ficheiro a 50 MB; `createSignedUrl()` verifica RLS na geração e devolve bearer token temporário (contornando cache CDN e consumindo egress). RLS Postgres aplica filtros por operação (`SELECT`, `INSERT`, `UPDATE`, `DELETE`) diretamente no motor da base de dados. |
| **Meta WhatsApp Cloud API & Embedded Signup** | `https://developers.facebook.com/docs/whatsapp/cloud-api` e `https://developers.facebook.com/docs/whatsapp/embedded-signup` | 2026-12-02 | Preço por mensagem entregue por país e categoria (`Marketing`, `Utility`, `Authentication`, `Service`), com janelas gratuitas via entry points (ex.: Click-to-WhatsApp ads) e descontos de volume. Embedded Signup permite onboarding para Tech Providers (`config_id`, `solutionID`). **Coexistence** (Business App >= 2.24.17 + Cloud API no mesmo número) usa `featureType: 'whatsapp_business_app_onboarding'`, tem throughput limitado (~20 msg/s), exige telemóvel ativo na sincronização inicial; mensagens manuais na app continuam gratuitas e mensagens via Cloud API são tarifadas. |
| **shadcn/ui + Tailwind v4 + React 19** | `https://ui.shadcn.com/docs/tailwind-v4` e `https://react.dev/blog` | 2026-12-02 | React 19 estável desde dez/2024 (19.3 em set/2026) dispensa `forwardRef`. shadcn/ui suporta Tailwind v4 (`@theme`) e React 19; `toast` depreciado em favor de `sonner`. |
| **ChatCN UI** | `https://github.com/leonickson1/chatcn` e `https://chatcn.dev/` | 2026-12-02 | Existem dois projetos distintos: `leonickson1/chatcn` (MIT open source) e `chatcn.dev` (freemium/source-available com tier gratuito para uso em projetos finais, tier Pro ~$99 e restrição de redistribuição como kit). |
| **Node.js 22 LTS** | `https://nodejs.org/en/about/previous-releases` | 2026-12-02 | Node.js 22 (*Jod*) está em Maintenance LTS com suporte de segurança até **30 de abril de 2027**. |
| **APD Angola (LPDP)** | `https://apd.ao/` | 2026-12-02 | Tratamento de dados pessoais regulado pela **Lei n.º 22/11, de 17 de Junho**. A APD disponibiliza Balcão Online para legalização/notificações de tratamento de dados e registo de EPD/DPO. |

---

## 2. Mapa de Custos Potenciais, Cartão e Bloqueios por Serviço

| Serviço | Uso Previsto | Custo Inicial (Desenvolvimento) | Custo Comercial / Piloto | Exige Cartão? | Estado / Ação Necessária |
|---|---|---|---|---|---|
| **GitHub** | Repositório e CI (GitHub Actions público/free limits) | $0 (Free) | $0–$4+/user se privado/avançado | Não (Free) | **Pronto** (repositório de planeamento já existe) |
| **Supabase** | Postgres, Auth, Storage, RLS | $0 (Free Tier, dados sintéticos, pausa após 7d) | Mínimo **$25/mês** (Pro) para evitar pausa e ter backups diários | Não no Free; **Sim** no Pro | **Pendente** validar região (`eu-west-1`/`eu-west-2`/`eu-central-1`) e estratégia de backup |
| **Gemini API** | AI Provider Gateway (Fase 6+) | $0 (Free Tier apenas com dados sintéticos) | Pay-as-you-go Paid Tier por tokens | Não no Free; **Sim** no Paid Tier | **Obrigatório Paid Tier** antes de qualquer dado real de loja/cliente por privacidade |
| **Meta WhatsApp Cloud API** | Atendimento loja + número central (Fase 8+) | $0 em sandbox/números de teste Meta dentro de limites | Tarifado por mensagem entregue (Marketing/Utility/Auth/Service) | **Sim** (método de pagamento na Meta Business para tráfego pago) | **Pendente** revisão Meta, Tech Provider / Embedded Signup, tarifário Angola (+244) e Coexistence |
| **Hosting API + Worker** | Express API + Worker outbox (produção fora do AI Studio) | $0 local | Variável (Cloud Run, Fly, Render, Railway, VPS) | Cloud Run **exige cartão** mesmo no *Always Free* | **Pendente** comparação de hosting sem cartão / região / custos (`D-018`) |
| **OCR / Document AI** | Extração de faturas/comprovativos (Fase 7) | $0 (`MockOCRProvider`) | Por página/pedido | Depende do fornecedor | **Pendente** escolha de fornecedor e DPA (`D-019`) |
| **Confirmação Financeira / Pagamentos** | Verificação autorizada de pagamento | Não implementar inicialmente | Depende da integração local em Angola | — | **Pendente** estudo de viabilidade (`D-020`) |

---

## 3. Recomendações e Pendências Externas Obrigatórias

### Recomendações
1. **Desenvolvimento e Fases 1–7 sem custos:** Usar ambiente local/AI Studio + `MockAIProvider` / Gemini Free apenas com **dados 100% sintéticos**, `MockOCRProvider` inicialmente e simulador de WhatsApp no dashboard antes de ligar Meta real.
2. **Gate de privacidade antes do Piloto:** Exigir migração para Gemini Paid Tier (ou provider com contrato sem treino de dados) + Supabase Pro (ou Postgres gerido com backup/restauro verificado) antes de receber qualquer dado real de comerciante ou cliente.
3. **Escolha de ChatCN:** Usar `leonickson1/chatcn` (licença MIT) ou primitivos oficiais `shadcn/ui` MIT para evitar bloqueios de licença ou dependência de componentes pagos (`chatcn.dev` Pro).

### Hipóteses e Validações Externas Pendentes
- **P-01 (Meta):** Confirmar requisitos atuais para aprovação como Tech Provider, fluxos Embedded Signup e elegibilidade de números angolanos (`+244`) para Coexistence.
- **P-02 (Meta Tarifário):** Consultar tabela exata vigente de tarifas WhatsApp para destinatários `+244` (Angola) na conta Meta Business antes da Fase 8.
- **P-03 (APD Angola):** Obter revisão jurídica sobre notificação de tratamento de dados na APD (`Lei n.º 22/11`), eventual transferência internacional para servidores na UE (Supabase/Cloud) e termos de privacidade para comerciantes e clientes finais.
- **P-04 (Latência Angola → UE):** Medir latência real a partir de Angola para `eu-west-1` / `eu-west-2` / `eu-central-1` antes de fechar escolha final de região.
