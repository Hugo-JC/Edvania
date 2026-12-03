# Modelo de Ameaças (Threat Model) — Edvânia (Fase 0)

**Data:** 2026-12-02  
**Referências:** `SECURITY-BASELINE.md`, `RISK-REGISTER.md`, OWASP Top 10, OWASP ASVS (a rever antes de piloto).

---

## 1. Superfície de Ataque e Ativos Críticos

### Ativos Críticos
1. **Dados multi-tenant por loja:** catálogos, preços, clientes, encomendas, movimentos de stock e histórico comercial.
2. **Segredos e tokens:** `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, tokens WhatsApp Cloud API por conta/número, `META_APP_SECRET`, chaves de assinatura.
3. **Documentos privados:** faturas, recibos, notas de compra e comprovativos enviados por comerciantes/clientes.
4. **Integridade financeira e de stock:** saldos do Inventory Ledger, estado de encomendas e estado `payment_status`.
5. **Canais de entrada não confiáveis:** mensagens WhatsApp de clientes, comandos recebidos no número central, ficheiros carregados e respostas externas de IA/OCR.

---

## 2. Análise de Ameaças e Controlos Obrigatórios

| ID | Categoria (STRIDE) | Ameaça | Risco Relacionado | Mitigação Obrigatória | Gate de Verificação |
|---|---|---|---|---|---|
| **TM-01** | Elevation of Privilege / Info Disclosure | **Fuga cross-tenant (IDOR / bypass de loja):** utilizador envia `store_id` manipulado no payload/query ou consulta dados da Loja B | `R-01` (Crítico) | Validar sessão + `store_memberships` ativa no servidor em cada pedido; RLS ativa em todas as tabelas expostas (`SELECT`, `INSERT`, `UPDATE` com `USING` e `WITH CHECK`, `DELETE`); nunca usar `user_metadata` editável | Testes negativos automatizados A vs. B (API + RLS) nas Fases 2, 3 e 10 |
| **TM-02** | Information Disclosure | **Bypass de RLS por Views ou `SECURITY DEFINER`:** view ou função exposta via PostgREST ignora RLS | `R-01` (Crítico) | Preferir `security_invoker = true` em views; proibir `SECURITY DEFINER` salvo necessidade justificada com `search_path` fixo e `REVOKE ALL` / `GRANT` explícito | Auditoria SQL e testes com role `anon` e `authenticated` na Fase 3 |
| **TM-03** | Information Disclosure | **Exposição de segredos no frontend, prompts ou Git:** `service_role`, tokens WhatsApp ou `GEMINI_API_KEY` no bundle Vite ou logs | `R-02`, `R-08` (Crítico) | Segredos apenas no servidor (`process.env`), nunca com prefixo `VITE_`; secret scanning no CI; `.env*` no `.gitignore`; logs estruturados com redacção de tokens | Verificação de build bundle (`dist/`) e secret scan em todas as fases |
| **TM-04** | Tampering / Elevation | **Prompt Injection via mensagem de cliente ou documento:** texto malicioso tenta instruir a IA a alterar stock, vazar dados de outra loja ou aprovar encomenda | `R-03`, `R-04` (Alto) | Tratar todo o conteúdo de cliente e texto OCR como dado não confiável (delimitado); IA sem acesso SQL nem credenciais; tools retornam apenas propostas tipadas validadas por Zod; backend revalida identidade, papel, loja e exige confirmação humana | Suite de testes adversariais de prompt injection na Fase 6 e Fase 10 |
| **TM-05** | Repudiation / Tampering | **Alucinação da IA sobre preço, stock ou confirmação:** modelo inventa disponibilidade ou promete encomenda confirmada | `R-03` (Alto) | Respostas grounded apenas em queries determinísticas de backend; validação pós-geração contra snapshot atual; baixa confiança → pergunta de clarificação ou handoff humano; fallback determinístico | Testes unitários/integração do Conversation Engine na Fase 6 |
| **TM-06** | Tampering / Spoofing | **Comprovativo falso ou adulterado aceite como pagamento:** utilizador envia PDF/imagem editada e o sistema marca encomenda como paga ou liberta stock | `R-06` (Crítico) | Regra rígida: OCR/imagem apenas extrai campos com nível de confiança e sinaliza duplicados; **nunca** muda `payment_status` para `confirmed`; revisão humana obrigatória ou fonte financeira autorizada | Testes na Fase 7 provando que upload/OCR não altera stock nem `payment_status` |
| **TM-07** | Spoofing / Tampering | **Webhook falsificado ou repetido (Replay/Duplicação):** atacante forja webhook Meta ou Meta reenvia mesmo evento causando stock/encomenda duplicada | `R-05` (Alto) | Validar assinatura HMAC (`X-Hub-Signature-256`) com `META_APP_SECRET` antes de processar; persistir `external_event_id` com unique constraint (idempotency key) e transações ACID | Testes de assinatura inválida (HTTP 401/403) e replay duplicado na Fase 8 e 10 |
| **TM-08** | Tampering | **Condição de corrida e overselling no inventário:** dois pedidos concorrentes debitam o mesmo saldo de stock | `R-07` (Alto) | Ledger imutável com `SELECT ... FOR UPDATE` ou atualização condicional atómica em transação PostgreSQL; correções geram novos movimentos; política de reserva explícita | Testes de concorrência paralela na Fase 4 e Fase 5 |
| **TM-09** | Tampering / DoS | **Upload malicioso, path traversal ou ficheiro excessivo:** envio de executável disfarçado, SVG com script ou ficheiro gigante | `R-14` (Alto) | Bucket privado; nome de objeto UUID gerado pelo servidor; validar extensão, MIME e assinatura binária (magic bytes); limitar tamanho e rate limit; servir apenas por URL assinada de curta duração após verificar membership | Testes de upload inválido e tentativa de acesso cross-store na Fase 3 e 7 |
| **TM-10** | Spoofing / Elevation | **Abuso do Número Central da Edvânia:** alguém usa número de telefone spoofado ou partilhado para executar comandos de comerciante | `R-01`, `R-08` (Crítico) | Número central não concede acesso implícito; exigir vinculação verificada de identidade + verificação de membership ativa + confirmação explícita para operações de impacto | Testes de utilizador não associado / sem papel suficiente na Fase 8 |
| **TM-11** | Denial of Service / Cost | **Abuso de quotas de IA, WhatsApp ou OCR (Wallet Draining):** spam de mensagens dispara custos descontrolados | `R-10` (Alto) | Rate limiting por IP/utilizador/número; medição por loja com soft/hard limits e fallback determinístico; alertas antes de bloqueio rígido | Testes de quota excedida e fallback na Fase 6 e 10 |
| **TM-12** | Denial of Service / Data Loss | **Perda de jobs no worker ou pausa/corrupção sem backup:** falha de processo perde envio/processamento ou Free Tier pausa sem backup | `R-11`, `R-12`, `R-15` (Crítico/Alto) | Transactional outbox em Postgres com retries, backoff e `dead_letter`/estado `failed` visível; ensaio obrigatório de backup e restauro antes de piloto real | Teste de falha de worker na Fase 6/8 e ensaio de restauro na Fase 3/10 |

---

## 3. Controlos Transversais de Segurança (Gates por Fase)

- **Antes da Fase 2:** Matriz de papéis e permissões aprovada (`D-022`).
- **Na Fase 3:** Nenhuma tabela no schema exposto sem RLS; nenhuma policy `UPDATE` sem `USING` e `WITH CHECK`; bucket de Storage privado testado entre Loja A e Loja B.
- **Na Fase 6:** Nenhum prompt recebe segredos, PII desnecessário ou acesso SQL; `MockAIProvider` usado em testes automatizados; política de privacidade do provider revista antes de qualquer dado real.
- **Na Fase 8:** Segredos WhatsApp cifrados/isolados no servidor; verificação de assinatura HMAC obrigatória; ambiente sandbox/teste separado de números reais.
- **Antes do Piloto (Fase 10):** Revisão OWASP ASVS aplicável, revisão legal/APD Angola (`R-13`), plano de incidentes e revogação de tokens (`R-18`), e restauro de backup demonstrado (`R-11`).
