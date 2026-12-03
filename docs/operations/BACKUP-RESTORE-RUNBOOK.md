# Runbook de Backup, Exportação e Restauro — Edvânia (Fase 3)

**Data:** 2026-12-02  
**Objetivo:** Garantir procedimento reproduzível de exportação/backup e ensaio de restauro em ambiente não produtivo antes de qualquer piloto real (`R-11`, `ACCEPTANCE-CRITERIA.md`).

---

## 1. Requisitos e Regras Obrigatórias
- **Supabase Free Tier:** Não inclui backups automáticos; apenas plano Pro (`$25/mês`) inclui backups diários da base de dados (sem incluir Storage). Por isso, o piloto real **não** pode correr no Free Tier sem estratégia de backup verificada.
- **Privacidade:** Backups de teste usam exclusivamente dados sintéticos. Backups de produção (futuro) devem ser cifrados em repouso e em trânsito, sem exposição pública nem envio para repositórios Git.
- **Cobertura:** O backup lógico da base de dados (`schema` + `migrations` + dados + políticas RLS) deve ser acompanhado de inventário/exportação separado do bucket privado de Storage (`store-documents`), uma vez que o `pg_dump` inclui metadados (`documents.storage_path`, `sha256_hash`) mas não os ficheiros binários.

---

## 2. Procedimento para PostgreSQL / Supabase Remoto (Produção / Staging)

### 2.1 Exportação (Backup Lógico Completo)
```bash
# Exporta schema, dados, constraints, funções e políticas RLS em formato custom comprimido
pg_dump \
  --format=custom \
  --no-owner \
  --no-acl \
  --file="backup-edvania-$(date -u +%Y%m%dT%H%M%SZ).dump" \
  "$DATABASE_URL"
```

Para exportar em SQL legível (útil para auditoria ou testes locais):
```bash
pg_dump \
  --format=plain \
  --no-owner \
  --no-acl \
  --file="backup-edvania-$(date -u +%Y%m%dT%H%M%SZ).sql" \
  "$DATABASE_URL"
```

### 2.2 Restauro num Ambiente Limpo Não Produtivo
1. Criar ou limpar a base de dados de destino de teste (nunca restaurar diretamente sobre produção sem snapshot prévio).
2. Executar o restauro:
```bash
pg_restore \
  --clean \
  --if-exists \
  --no-owner \
  --no-acl \
  --dbname="$TARGET_TEST_DATABASE_URL" \
  backup-edvania-YYYYMMDDTHHMMSSZ.dump
```
3. Verificar obrigatoriamente após o restauro:
   - Contagem de registos críticos (`stores`, `store_memberships`, `inventory_movements`, `orders`, `documents`, `audit_logs`);
   - `relrowsecurity = true` e `relforcerowsecurity = true` em todas as tabelas `public`;
   - Execução dos testes negativos RLS (Utilizador A não lê nem altera Loja B).

---

## 3. Procedimento Verificado em Ambiente Local / CI (`PGlite`, 0 €)
No workspace sem binário `pg_dump`/Docker instalado, o fluxo equivalente é validado automaticamente em `tests/integration/backup-restore.test.ts`:
1. Inicializar instância limpa A e aplicar todas as migrações SQL (`0001` a `0005`).
2. Semear dados sintéticos multi-loja (`Loja A`, `Loja B`, utilizadores e documentos).
3. Exportar snapshot lógico completo (dump determinístico do estado SQL + registos em `schema_migrations` e tabelas de domínio).
4. Destruir/substituir por uma instância B vazia, aplicar o schema base e restaurar o snapshot exportado.
5. Verificar integridade referencial, igualdade exata dos registos restaurados e manutenção integral das políticas RLS sob o papel restrito `edvania_app`.

---

## 4. Cadência Mínima Recomendada antes do Piloto (Fase 10)
- Ensaio completo de restauro documentado com tempo de recuperação (RTO) e ponto de recuperação (RPO) antes de ativar o primeiro comerciante real.
- Reconciliação periódica entre `documents.storage_path` no PostgreSQL e objetos no bucket privado `store-documents`.
