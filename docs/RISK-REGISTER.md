# Registo de Riscos — Edvânia

**Última atualização:** 2026-12-02 (Fase 1)

| ID | Risco | Impacto | Mitigação / Gate |
|---|---|---|---|
| R-01 | Fuga de dados entre lojas | Crítico | RLS em todas tabelas expostas, autorização server-side, testes negativos A vs. B |
| R-02 | Segredos expostos no frontend/Git | Crítico | Secret manager / env apenas server-side (sem `VITE_`), scanning no CI, revisão de bundle |
| R-03 | IA inventa stock/preço/estado | Alto | Dados grounded no backend, validação pós-geração e templates fallback determinísticos |
| R-04 | Prompt injection por mensagens/documentos | Alto | Tratar conteúdo como dado não confiável; ferramentas estreitas com validação Zod e confirmação humana |
| R-05 | Webhook repetido duplica stock/encomenda | Alto | Idempotency keys (`external_event_id` único) e transações ACID |
| R-06 | Documento falso aceite como pagamento | Crítico | Nunca inferir pagamento de imagem/OCR; exigir revisão humana ou fonte financeira autorizada |
| R-07 | Stock negativo/overselling | Alto | Ledger imutável, transações com locking, testes de concorrência e política de reservas |
| R-08 | Tokens WhatsApp comprometidos | Crítico | Armazenamento seguro server-side, rotação, revogação e sem logs de tokens |
| R-09 | Requisitos Meta impedem onboarding / Coexistence | Alto | Validar Tech Provider, Embedded Signup e elegibilidade `+244` antes de prometer ao mercado |
| R-10 | Custos de IA/WhatsApp/storage inesperados | Alto | Quotas por loja, soft/hard limits, alertas e fallback sem custo |
| R-11 | Falta de backup/restauro | Crítico | Free Tier Supabase não tem backups automáticos; runbook e restauro lógico testados na Fase 3 (`BACKUP-RESTORE-RUNBOOK.md`); exigir Pro + ensaio antes do piloto |
| R-12 | Serviço gratuito pausa ou muda limites | Médio/Alto | Supabase Free pausa aos 7 dias sem queries Postgres; não usar free tier para SLA comercial |
| R-13 | Dados pessoais tratados sem base/aviso adequado | Alto | Minimização, política de retenção, revisão jurídica Lei n.º 22/11 e legalização junto da APD (`apd.ao`) |
| R-14 | Upload malicioso ou ficheiro excessivo | Baixo (Mitigado na Fase 3) | Bucket privado `store-documents`, validação MIME + extensão + *magic bytes*, limite 10 MB, nome gerado pelo servidor, path confinement, RLS e URL assinada curta |
| R-15 | Worker falha e perde jobs | Alto | Outbox transacional em Postgres, retries, DLQ/estado `failed` observável |
| R-16 | Dependência excessiva do AI Studio | Médio | Git, scripts padrão fora do AI Studio (`api.ts`, `worker.ts`, `ci.yml`), build fora do AI Studio |
| R-17 | Migração danifica dados | Crítico | Migrations versionadas, backup prévio, staging e plano de rollback |
| R-18 | Falta de suporte operacional | Alto | Logs estruturados, alertas, incident runbook e handoff humano |
| R-19 | Dados reais enviados no Gemini Free Tier (treino/melhoria Google) | Crítico | Proibir dados reais no Free Tier; exigir Paid Tier/DPA antes de piloto (`INTEGRATION-VALIDATION.md`) |
| R-20 | Latência elevada Angola → região Europa no Supabase | Médio | Sem região africana gerida na Supabase; medir latência e otimizar payloads/cache antes do piloto |
| R-21 | Incompatibilidade de pacotes com `typescript 7.0.2` ou licença `chatcn.dev` | Baixo (Mitigado na Fase 1) | Adotado `@biomejs/biome` + `vitest` + `zod` (compatibilidade verificada com TS 7.0.2); `leonickson1/chatcn` (MIT) reservado para UI de chat |
| R-22 | Worker standalone não recebe repositório de conversas | Alto | Ligar e testar ciclo de vida, permissões e expiração em staging; a rotina individual não substitui processamento periódico comprovado. |
| R-23 | Snapshot auxiliar incompleto ou inconsistente perante escrita concorrente | Crítico | Não usar como backup de produção; testar backup PostgreSQL e Storage e restauro real em staging; o restauro local agora recusa destinos não vazios. |
| R-24 | Armazenamento local efémero e rate limiting por processo | Alto | Validar DB gerida, armazenamento durável e limitação distribuída antes de produção; `.data/pglite` não assegura persistência num deployment efémero. |
