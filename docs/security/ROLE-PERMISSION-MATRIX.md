# Matriz de Papéis e Permissões — Edvânia (Aprovada na Fase 2)

**Estado:** Aprovada em 2026-12-02 (`D-022` resolvida pelo responsável do produto na Fase 2).  
**Regra fundamental:** A autorização é sempre verificada no servidor através de `(user_id, store_id)` em `store_memberships` ativa + futura RLS no PostgreSQL (Fase 3). `user_metadata` editável pelo utilizador ou `store_id` enviado pelo cliente **nunca** é usado isoladamente para autorização.

---

## 1. Separação entre Administração Global e Papéis de Loja

| Contexto | Papel | Âmbito | Restrições Estritas |
|---|---|---|---|
| **Plataforma (Global)** | `Platform Admin` | Suporte operacional, gestão de incidentes, quotas globais, bloqueio de loja por abuso, auditoria técnica | **Separado** da tabela `store_memberships` (`platform_admins`). Não acede silenciosamente a conteúdo privado de lojas sem rasto de auditoria explícito. Não pode existir via papel de loja. |
| **Loja (Tenant)** | `Owner`, `Manager`, `Staff`, `Viewer` | Dados e operações estritamente dentro de uma `store_id` específica | Um utilizador pode ser `Owner` na Loja A e `Viewer` ou sem acesso na Loja B. Mudar a loja ativa na UI nunca eleva permissões. |

---

## 2. Matriz de Permissões por Papel de Loja

Legenda:
- **Sim** = Permitido diretamente dentro da loja ativa.
- **Propor / Com Conf.** = Pode iniciar/propor ação ou requer confirmação explícita / revisão.
- **Leitura** = Apenas consulta, sem mutação.
- **Não** = Negado no backend e na RLS (e não exposto como executável na UI).

| Domínio / Ação | `Owner` | `Manager` | `Staff` | `Viewer` | Notas de Segurança / Negócio |
|---|---|---|---|---|---|
| **Stores — Ver dados e config. da loja** | Sim | Sim | Sim | Sim | Dados básicos da loja |
| **Stores — Editar perfil, fuso, definições comerciais** | Sim | Sim (parcial) | Não | Não | `Manager` não pode encerrar/apagar loja nem transferir propriedade |
| **Stores — Criar nova loja / Arquivar loja** | Sim (Owner da conta) | Não | Não | Não | Criação pode exigir política de plano/quota |
| **Identity — Ver membros da loja** | Sim | Sim | Não | Não | Minimizar exposição de emails/telefones a `Staff`/`Viewer` |
| **Identity — Convidar / alterar papel / remover membros** | Sim | Não | Não | Não | Confirmado (`D-022`): apenas `Owner` gere membros |
| **Identity — Alterar ou remover `Owner`** | Sim (com guarda último Owner) | Não | Não | Não | Impedir loja ficar sem `Owner` ativo |
| **Catalog — Ver categorias, produtos, variantes, preços** | Sim | Sim | Sim | Sim | — |
| **Catalog — Criar/editar produtos, variantes e preços** | Sim | Sim | Não | Não | Evitar alteração não autorizada de preços por `Staff` |
| **Catalog — Arquivar/desativar produtos** | Sim | Sim | Não | Não | — |
| **Inventory — Consultar saldos e ledger de movimentos** | Sim | Sim | Sim | Sim | Histórico imutável |
| **Inventory — Registar entrada/saída operacional de stock** | Sim (Com Conf.) | Sim (Com Conf.) | Sim (Com Conf.)* | Não | *Movimento sensível exige confirmação explícita e limite/motivo |
| **Inventory — Correção/ajuste manual de inventário** | Sim (Com Conf.) | Sim (Com Conf.) | Não | Não | Correções geram movimento compensatório auditado |
| **Customers — Ver lista e histórico mínimo de clientes** | Sim | Sim | Sim | Leitura | Minimização de PII |
| **Customers — Criar/editar ficha de cliente** | Sim | Sim | Sim | Não | — |
| **Customers — Exportar / eliminar dados de cliente** | Sim | Não | Não | Não | Conformidade LPDP / APD |
| **Orders — Ver encomendas e vendas** | Sim | Sim | Sim | Sim | — |
| **Orders — Criar encomenda em estado `pending`** | Sim | Sim | Sim | Não | Nunca nasce confirmada sem aprovação |
| **Orders — Aprovar / rejeitar encomenda** | Sim | Sim | Não | Não | Confirmado (`D-022`): apenas `Owner`/`Manager` aprovam encomendas |
| **Orders — Concluir venda / cancelar encomenda aprovada** | Sim | Sim | Não | Não | Gera movimento transacional e auditoria |
| **Conversations & AI — Ver conversas da loja / simulador** | Sim | Sim | Sim | Sim (leitura) | Sem envio real no simulador |
| **Conversations & AI — Responder manualmente / assumir handoff** | Sim | Sim | Sim | Não | — |
| **Conversations & AI — Comandos via Número Central Edvânia** | Sim (Com Conf.) | Sim (Com Conf.) | Limitado (consulta + entrada c/ conf.) | Apenas consulta | Cada comando revalida `(user_id, store_id, role)` |
| **Documents — Ver documentos financeiros e extrações da loja** | Sim | Sim | Não | Não | Confirmado (`D-022`): `Staff` apenas faz upload; leitura restrita a `Owner`/`Manager` |
| **Documents — Fazer upload de documento privado** | Sim | Sim | Sim | Não | Validação MIME/assinatura e bucket privado |
| **Documents — Aprovar/rejeitar extração para registo comercial** | Sim | Sim | Não | Não | Nunca altera stock/pagamento antes de revisão humana |
| **Documents — Confirmar pagamento (apenas fonte autorizada/reconciliação)** | Sim | Sim (se autorizado) | Não | Não | Nunca por imagem/OCR isolado (`D-014`) |
| **WhatsApp — Ver estado de ligação e número da loja** | Sim | Sim | Leitura | Não | Tokens nunca expostos no cliente |
| **WhatsApp — Ligar, desligar ou rotacionar credenciais/Embedded Signup** | Sim | Não | Não | Não | Operação crítica de integração (`R-08`) |
| **Usage & Quotas — Ver consumo de IA/WhatsApp/Storage** | Sim | Sim | Não | Não | — |
| **Audit Logs — Consultar registo de auditoria da loja** | Sim | Sim (leitura) | Não | Não | Logs imutáveis (`INSERT` apenas pelo servidor) |

---

## 3. Decisões Confirmadas na Fase 2 (`D-022`)
1. **`Staff` aprova encomendas?** **Não** — apenas `Owner` e `Manager` (`orders:approve`).
2. **`Staff` vê documentos financeiros?** **Não** — `Staff` tem apenas permissão de upload (`documents:upload`); leitura financeira (`documents:read_financial`) restrita a `Owner` e `Manager`.
3. **`Manager` gere membros?** **Não** — apenas `Owner` pode convidar, alterar papéis e remover membros (`members:manage`, `members:manage_owner`). `Manager` tem apenas leitura de membros (`members:read`).

Implementado em `src/shared/permissions.ts` e aplicado no backend por `src/server/modules/identity/middleware.ts` e `src/server/modules/stores/service.ts`.
