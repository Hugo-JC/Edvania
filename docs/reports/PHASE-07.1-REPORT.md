# Relatório de Fase 7.1 — Revisão e reforço

**Data:** 2026-12-03

**Estado:** melhorias pontuais implementadas e verificadas localmente; revisão de produção e integrações externas pendentes.

**Âmbito:** revisão das fases 0–7, persistência local, segurança do restauro e acessibilidade do acesso. A Fase 8 não foi iniciada.

## Diagnóstico e alterações

1. **Persistência local:** `PGLITE_DATA_DIR` ausente ou vazio resultava numa base PGlite em memória, embora o driver fosse chamado de persistente. O padrão passa a ser `.data/pglite`; `:memory:` continua disponível quando explicitamente configurado. Um teste cria dados sintéticos num diretório temporário, fecha e reabre a base e verifica a sua preservação. Não se migraram nem se apagaram dados existentes: dados previamente mantidos só em memória não são recuperáveis depois do respetivo processo terminar.
2. **Restauro defensivo:** `restoreDatabaseSnapshot` rejeita versões inválidas, tabelas em falta ou desconhecidas, linhas malformadas e nomes de colunas que não existam no schema de destino. Recusa qualquer destino com registos nas tabelas de domínio, em vez de os apagar. As inserções continuam numa transação. Os testes cobrem snapshot incompleto, coluna maliciosa, destino não vazio e restauro numa base vazia.
3. **Conexões:** falhas na aplicação das migrações fecham a ligação criada antes de propagar o erro. Nenhum projeto Supabase remoto foi ligado e nenhuma migração foi executada num serviço remoto.
4. **Acesso:** os componentes shadcn/ui existentes foram preservados; o grupo de modos usa `fieldset`/`legend`, os botões informam o estado pressionado e os campos oferecem `autocomplete` apropriado. Foram verificadas as alternâncias de acesso no navegador. A anterior marcação `tablist` não implementava o comportamento acessível de separadores.
5. **Preview:** correções anteriores desta branch anexam o WebSocket do Vite ao servidor HTTP e reiniciam o servidor de desenvolvimento quando o código de backend muda.

## Evidências executadas

| Verificação | Resultado |
|---|---|
| Suíte inicial | 21 ficheiros, 49 testes aprovados |
| Regressão de dados e ambiente | 3 ficheiros, 10 testes aprovados |
| Suíte completa após alterações | 21 ficheiros, 50 testes aprovados |
| TypeScript, Biome lint e formatação | Aprovados |
| Build Vite | Aprovado; permanece aviso existente de `__dirname` na configuração Vite |
| `bun install --frozen-lockfile --dry-run` | Aprovado |
| Navegador, viewport 346×441 | Formulário de acesso e alternância para criação de conta verificados; sem erros de navegador observados |

Os testes de PGlite são locais e sintéticos; não substituem testes contra PostgreSQL/Supabase geridos, auditoria de segurança, recuperação operacional ou testes exaustivos de todos os fluxos. A documentação oficial dos componentes foi consultada; o comando da CLI shadcn não ficou disponível neste ambiente, por isso não foram instalados nem substituídos componentes.

## Limitações e riscos ainda abertos

- **Persistência de produção:** `.data/pglite` depende do disco do ambiente e não garante durabilidade em ambientes efémeros ou distribuídos. Antes do piloto, ligar PostgreSQL/Supabase aprovado, testar migrações/RLS/conectividade e definir backups e restauro reais. Nenhuma dessas verificações foi efetuada nesta fase.
- **Snapshot local:** é uma ferramenta auxiliar para testes com bases migradas e vazias, não um backup completo de produção. Não inclui schema, `schema_migrations` ou objetos do Storage; a exportação não garante snapshot consistente durante escritas concorrentes. Referências entre linhas da mesma tabela podem impedir a restauração dependendo da ordem. É necessária validação adicional antes de confiar neste mecanismo para recuperação.
- **Worker:** o entrypoint standalone chama `runWorkerTick()` sem fornecer o repositório de conversas; portanto, a expiração periódica documentada nas fases anteriores não está operacional nesse processo. A correção exige testar o ciclo de vida, permissões e ligação do worker, especialmente porque PGlite local não deve ser partilhado por processos concorrentes sem validação. O fluxo de expiração individual existente não foi alterado.
- **Segurança operacional:** o rate limiting é em memória por processo, não distribuído; reset/convites não têm envio real configurado. Permanecem pendentes testes de segurança independentes, revisão jurídica, monitoração e políticas de recuperação.
- **Frontend:** apenas o formulário de acesso recebeu ajustes pontuais; não foi feita uma reformulação integral da experiência nem uma auditoria completa de acessibilidade.

## Próximo passo

Corrigir e testar o worker e a consistência do backup numa subfase 7.2; preparar e validar o ambiente PostgreSQL/Supabase em staging sem dados reais. A Fase 8 continua não autorizada.
