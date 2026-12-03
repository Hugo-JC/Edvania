# Decisão de Acesso a Dados e ORM (`D-017`) — Edvânia (Fase 1)

**Data:** 2026-12-02  
**Estado:** Proposta técnica da Fase 1 (pronta para adoção na Fase 3, sem ligação ou cliente DB instalado na Fase 1)

---

## 1. Critérios de Avaliação
O acesso a dados no Edvânia tem requisitos específicos que tornam abstrações pesadas contraproducentes:
1. **RLS em profundidade (`D-008`):** Policies específicas por operação (`SELECT`, `INSERT`, `UPDATE` com `USING` + `WITH CHECK`, `DELETE`), views com `security_invoker`, e controlo rigoroso de funções e `GRANT`.
2. **Transações atómicas e locking (`R-07`):** Inventory Ledger imutável, controlo de concorrência (`SELECT ... FOR UPDATE` ou updates condicionais), e Transactional Outbox (`R-15`).
3. **Sem magia opaca nem fuga de tenant:** Cada query deve tornar explícita a transação, o contexto de tenant/autorização e o esquema validado.
4. **Compatibilidade com TypeScript 7.0.2 / Node 22 LTS.**

---

## 2. Comparação de Opções

| Opção | Vantagens | Desvantagens / Riscos | Adequação ao Edvânia |
|---|---|---|---|
| **A. SQL Migrations versionadas (Supabase CLI / SQL puro) + driver `postgres` (`postgres.js`) + Zod + Supabase SDK apenas para Auth/Storage** | Controlo total sobre RLS, triggers, constraints, `FOR UPDATE`, CTEs de ledger e outbox; zero lock-in de ORM; zero atrito com TS 7.0.2; SQL transparente e auditável | Queries escritas manualmente (exige disciplina de repositórios tipados e testes de integração) | **Alta (Recomendada)** |
| **B. Drizzle ORM + SQL Migrations** | Tipagem TS ergonómica para CRUDs comuns; leve; gera SQL próximo do nativo | RLS e queries complexas de locking/outbox continuam a exigir SQL manual; adiciona dependência e camada de geração de schema | **Média-Alta (Alternativa válida)** |
| **C. Supabase JS SDK para todas as queries de negócio** | Rápido para protótipos simples | Não suporta transações multi-tabela ACID nativas no cliente JS sem criar RPCs `SECURITY DEFINER` (que o `SECURITY-BASELINE.md` recomenda evitar); fraco para ledger e outbox | **Baixa para lógica transacional (Usar apenas como adaptador Auth/Storage)** |
| **D. Prisma ORM** | DX conhecida | Runtime pesado, fraco suporte nativo a RLS multi-tenant/Postgres policies sem workarounds, histórico de cold starts e abstração distante do modelo Supabase RLS | **Baixa (Desaconselhada)** |

---

## 3. Decisão Recomendada para `D-017`
Adotar a **Opção A**:
- **Schema e RLS:** SQL migrations versionadas (`supabase/migrations/`) como única fonte de verdade.
- **Lógica transacional de domínio (Backend API + Worker):** Driver SQL leve (`postgres` / `pg`) com queries parametrizadas, transações explícitas e validação Zod na fronteira dos repositórios/serviços.
- **Auth e Storage:** Adaptador fino sobre `@supabase/supabase-js` restrito a autenticação/validação de JWT e URLs assinadas de Storage privado.

Esta abordagem evita abstração sem benefício, preserva portabilidade caso se mude de Supabase para PostgreSQL puro no futuro e garante segurança auditável para o Inventory Ledger e RLS na Fase 3.
