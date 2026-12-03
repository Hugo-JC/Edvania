import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { createPersistentAppContainer } from "../../src/server/container.ts";
import {
  createPGliteDatabase,
  type DatabaseHandle,
} from "../../src/server/db/client.ts";
import { applySeedSql, runMigrations } from "../../src/server/db/migrator.ts";
import { runWorkerTick } from "../../src/server/worker.ts";

describe("Conversas, Memória de Clientes, Quotas de IA, RLS e Worker em PostgreSQL/PGlite", () => {
  let db: DatabaseHandle;

  const USER_A_OWNER = "11111111-1111-4111-8111-111111111111";
  const USER_B_OWNER = "22222222-2222-4222-8222-222222222222";
  const USER_A_STAFF = "66666666-6666-4666-8666-666666666666";
  const STORE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const STORE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const CUST_A = "cccc1111-1111-4111-8111-111111111111";
  const CONV_A = "cccc2222-2222-4222-8222-222222222222";
  const CONV_B = "cccc3333-3333-4333-8333-333333333333";

  beforeAll(async () => {
    db = await createPGliteDatabase(":memory:");
    const migrationRes = await runMigrations(db);
    expect(migrationRes.applied.length).toBe(9);
    await applySeedSql(db);

    await db.query(
      `INSERT INTO public.users (id, email, display_name, password_hash)
       VALUES ($1, 'staff.conv.pg@edvania.test', 'Staff PG Conv', 'scrypt:00000000000000000000000000000000:00000000000000000000000000000000')`,
      [USER_A_STAFF],
    );
    await db.query(
      `INSERT INTO public.store_memberships (store_id, user_id, role, status)
       VALUES ($1, $2, 'staff', 'active')`,
      [STORE_A, USER_A_STAFF],
    );

    await db.query(
      `INSERT INTO public.customers (id, store_id, display_name)
       VALUES ($1, $2, 'Cliente Memória Alfa')`,
      [CUST_A, STORE_A],
    );

    await db.query(
      `INSERT INTO public.conversations (id, store_id, customer_id, channel, status)
       VALUES
         ($1, $2, $3, 'simulator', 'open'),
         ($4, $5, NULL, 'simulator', 'open')`,
      [CONV_A, STORE_A, CUST_A, CONV_B, STORE_B],
    );

    await db.query(
      `INSERT INTO public.usage_quotas (store_id, metric, period, soft_limit, hard_limit, current_usage)
       VALUES ($1, 'ai_requests_daily', '2026-12-03', 100, 150, 3)`,
      [STORE_A],
    );
    await db.query(
      `INSERT INTO public.ai_usage_logs (store_id, provider, model, task_type, latency_ms, tokens_in, tokens_out, estimated_cost_usd, outcome)
       VALUES ($1, 'mock', 'edvania-mock-v1', 'customer', 12, 40, 20, 0, 'catalog_query')`,
      [STORE_A],
    );
  });

  afterAll(async () => {
    await db.close();
  });

  it("aplica FORCE RLS em customer_memories, conversations, messages, usage_quotas e ai_usage_logs", async () => {
    const rlsCheck = await db.query<{
      relname: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relname IN ('conversations', 'messages', 'customer_memories', 'usage_quotas', 'ai_usage_logs')
       ORDER BY c.relname`,
    );
    expect(rlsCheck.rows).toHaveLength(5);
    for (const row of rlsCheck.rows) {
      expect(row.relrowsecurity).toBe(true);
      expect(row.relforcerowsecurity).toBe(true);
    }

    // Staff vê conversas e memória da Loja A, mas não vê usage_quotas nem ai_usage_logs (D-022)
    await db.withAppUser(USER_A_STAFF, async (tx) => {
      const convs = await tx.query<{ id: string }>(
        `SELECT id FROM public.conversations`,
      );
      expect(convs.rows.map((r) => r.id)).toEqual([CONV_A]);

      const quotas = await tx.query(`SELECT id FROM public.usage_quotas`);
      expect(quotas.rows).toEqual([]);

      const logs = await tx.query(`SELECT id FROM public.ai_usage_logs`);
      expect(logs.rows).toEqual([]);
    });

    // Staff não pode inserir/alterar quotas diretamente via SQL
    await expect(
      db.withAppUser(USER_A_STAFF, (tx) =>
        tx.query(
          `INSERT INTO public.usage_quotas (store_id, metric, period, soft_limit, hard_limit, current_usage)
           VALUES ($1, 'ai_requests_daily', '2026-12-04', 10, 20, 0)`,
          [STORE_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Owner A lê quotas e logs da Loja A, mas não cria memória ou mensagem na Loja B
    await db.withAppUser(USER_A_OWNER, async (tx) => {
      const quotas = await tx.query<{ store_id: string }>(
        `SELECT store_id FROM public.usage_quotas`,
      );
      expect(quotas.rows).toHaveLength(1);
      expect(quotas.rows[0].store_id).toBe(STORE_A);
    });

    await expect(
      db.withAppUser(USER_A_OWNER, (tx) =>
        tx.query(
          `INSERT INTO public.messages (store_id, conversation_id, direction, sender_type, content)
           VALUES ($1, $2, 'inbound', 'customer', 'Intrusão')`,
          [STORE_B, CONV_B],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      db.withAppUser(USER_B_OWNER, (tx) =>
        tx.query(
          `INSERT INTO public.customer_memories (store_id, customer_id, notes_summary)
           VALUES ($1, $2, 'Intrusão memória')`,
          [STORE_A, CUST_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("persiste conversas, expira contexto via worker sem apagar histórico e purga retenção vencida via PGlite", async () => {
    const tmpStorage = fs.mkdtempSync(
      path.join(os.tmpdir(), "edvania-conv-pg-"),
    );
    const env = parseServerEnv({
      NODE_ENV: "test",
      DB_DRIVER: "pglite",
      PGLITE_DATA_DIR: ":memory:",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: tmpStorage,
      AI_PROVIDER_MODE: "mock",
    });

    const container = await createPersistentAppContainer(env);
    try {
      const app = createApiApp(env, undefined, container);
      const owner = request.agent(app);

      const reg = await owner.post("/api/auth/register").send({
        email: "pg.conv.owner@edvania.test",
        displayName: "Owner PG Conv",
        password: "PgConvPassword123!",
      });
      expect(reg.status).toBe(201);
      const csrf = reg.body.csrfToken as string;

      const storeRes = await owner
        .post("/api/stores")
        .set("X-CSRF-Token", csrf)
        .send({ name: "Loja PG Conversas", timezone: "Africa/Luanda" });
      expect(storeRes.status).toBe(201);
      const storeId = storeRes.body.store.id as string;

      await owner
        .post(`/api/stores/${storeId}/catalog/products`)
        .set("X-CSRF-Token", csrf)
        .send({
          name: "Feijão Manteiga 5kg",
          status: "active",
          initialVariant: {
            label: "Saco 5kg",
            sku: "FEI-5",
            unit: "kg",
            priceAoa: 9500,
            isActive: true,
          },
        });

      const convRes = await owner
        .post(`/api/stores/${storeId}/conversations`)
        .set("X-CSRF-Token", csrf)
        .send({ channel: "simulator" });
      expect(convRes.status).toBe(201);
      const convId = convRes.body.conversation.id as string;

      const msgRes = await owner
        .post(`/api/stores/${storeId}/conversations/${convId}/messages`)
        .set("X-CSRF-Token", csrf)
        .send({
          content: "Quero encomendar 2 Feijão Manteiga 5kg",
          senderMode: "customer",
        });
      expect(msgRes.status).toBe(200);
      expect(msgRes.body.conversation.status).toBe("awaiting_confirmation");

      if (!container.db) {
        throw new Error("Instância PGlite esperada.");
      }

      // Forçar expiração do contexto na BD e executar worker
      await container.db.query(
        `UPDATE public.conversations
         SET context_expires_at = now() - interval '1 hour'
         WHERE id = $1`,
        [convId],
      );

      const tick = await runWorkerTick({
        conversationRepo: container.conversationRepo,
      });
      expect(tick.expiredContexts).toBe(1);

      const detailRes = await owner.get(
        `/api/stores/${storeId}/conversations/${convId}`,
      );
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.conversation.status).toBe("open");
      expect(detailRes.body.conversation.activeContext).toEqual({});
      expect(detailRes.body.conversation.pendingAction).toBeNull();
      expect(
        detailRes.body.conversation.messages.length,
      ).toBeGreaterThanOrEqual(3);

      // Purga de retenção expirada
      await container.db.query(
        `UPDATE public.conversations
         SET retention_expires_at = now() - interval '1 day'
         WHERE id = $1`,
        [convId],
      );
      const purgeRes = await owner
        .post(`/api/stores/${storeId}/conversations/retention/purge`)
        .set("X-CSRF-Token", csrf);
      expect(purgeRes.status).toBe(200);
      expect(purgeRes.body.purgedConversations).toBe(1);
    } finally {
      await container.close();
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    }
  });
});
