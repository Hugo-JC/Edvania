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

## 3. Ensaio Local / CI (`PGlite`, 0 €)
O teste `tests/integration/backup-restore.test.ts` aplica as migrações atuais numa origem sintética e num destino vazio, exporta registos das tabelas de domínio e verifica uma seleção de registos e isolamento RLS após o restauro. A partir da Fase 7.1 o restauro recusa destinos não vazios, tabelas em falta ou desconhecidas e colunas inválidas; não apaga registos existentes.

**Limitações importantes:** o snapshot auxiliar não inclui schema, `schema_migrations` ou ficheiros do Storage e não garante consistência perante escritas concorrentes. Referências entre linhas da mesma tabela podem falhar consoante a ordem de inserção. O teste local não demonstra que um backup completo de produção possa ser restaurado. Para produção, utilizar procedimentos próprios de PostgreSQL/Supabase e Storage, ensaiados em staging, com backup prévio, permissões e políticas verificadas.

---

## 4. Cadência Mínima Recomendada antes do Piloto (Fase 10)
- Ensaio completo de restauro documentado com tempo de recuperação (RTO) e ponto de recuperação (RPO) antes de ativar o primeiro comerciante real.
- Reconciliação periódica entre `documents.storage_path` no PostgreSQL e objetos no bucket privado `store-documents`.
