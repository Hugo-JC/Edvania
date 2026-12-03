# Guia de Desenvolvimento — Edvânia

## 1. Pré-requisitos
- **Node.js:** `22.x` LTS (verificado em `v22.23.5`)
- **npm:** `10.x`

## 2. Configuração Inicial (Fora do Google AI Studio)
1. Instalar dependências de forma reproduzível (`bun.lock`):
   ```bash
   bun install --frozen-lockfile
   ```
2. Copiar `.env.example` para `.env` (nunca fazer commit de `.env`):
   ```bash
   cp .env.example .env
   ```
   Na Fase 1, nenhuma chave externa real (`GEMINI_API_KEY`, Supabase, Meta) é necessária para desenvolvimento, testes ou build.

## 3. Comandos Disponíveis

| Comando | Descrição |
|---|---|
| `npm run dev` | Arranca o servidor unificado Express + Vite (`server.ts`) com reinício automático do backend na porta `3000` |
| `npm run dev:api` | Arranca apenas o processo da API HTTP (`src/server/api.ts`) |
| `npm run dev:worker` | Arranca apenas o processo do worker (`src/server/worker.ts`) |
| `npm run build` | Compila o frontend Vite para `dist/` |
| `npm run start` | Executa a aplicação em modo de produção (`NODE_ENV=production`) servindo `dist/` e `/api/*` |
| `npm run typecheck` | Executa verificação estática TypeScript (`tsc --noEmit`) |
| `npm run lint` | Alias de `tsc --noEmit` para verificação rápida de tipos |
| `npm run lint:code` | Executa regras de lint via Biome |
| `npm run format` | Formata o código via Biome |
| `npm run format:check` | Valida formatação via Biome sem alterar ficheiros |
| `npm test` | Executa a suite de testes Vitest |

## 4. Estrutura Modular

- `server.ts` — Entrypoint unificado de desenvolvimento (Express + Vite middlewares) e servidor integrado de produção.
- `src/server/` — Código server-side modular:
  - `config/env.ts` — Validação estrita de variáveis de ambiente com Zod.
  - `app.ts` — Aplicação Express (`/api/health`, segurança de headers, handler de erro sanitizado).
  - `api.ts` — Entrypoint HTTP standalone para deployment separado.
  - `worker.ts` — Entrypoint de worker em segundo plano separado.
- `src/client/` — Componentes, estilos e utilitários do frontend React (`shadcn/ui` + Tailwind CSS v4).
- `src/shared/` — Constantes e tipos partilhados entre cliente e servidor (`AOA`, `Africa/Luanda`, papéis).
- `tests/` — Testes unitários e de integração HTTP.
- `docs/` — Especificação, arquitetura, segurança, governança e relatórios por fase.

## 5. Persistência local e limitações

- O driver PGlite usa `.data/pglite` quando `PGLITE_DATA_DIR` não está definido; usar `:memory:` apenas para testes descartáveis.
- Disco local pode ser efémero e não equivale a uma base gerida ou backup. Para produção, validar PostgreSQL/Supabase, RLS, Storage privado e recuperação em staging antes de usar dados reais.
- Não iniciar API e worker separadamente sobre o mesmo diretório PGlite sem testar suporte de acesso concorrente; o worker standalone ainda não está ligado ao repositório de conversas.
- O snapshot auxiliar só restaura para uma base de domínio vazia e tem as limitações descritas no runbook e no relatório 7.1.

## 6. Convenções de Segurança e Portabilidade
- Nunca expor segredos em variáveis `VITE_*` ou código cliente.
- Nunca commitar ficheiros `.env` ou credenciais reais.
- Todos os timestamps internos devem usar UTC; apresentação configurada por loja (`Africa/Luanda` por omissão).
- Valores monetários iniciais expressos em `AOA` (`Kz`).
