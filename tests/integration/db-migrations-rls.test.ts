import crypto from "node:crypto";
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

describe("Migrações PostgreSQL, RLS rigorosa e isolamento multi-tenant", () => {
  let db: DatabaseHandle;

  const USER_A_OWNER = "11111111-1111-4111-8111-111111111111";
  const USER_B_OWNER = "22222222-2222-4222-8222-222222222222";
  const USER_A_MANAGER = "33333333-3333-4333-8333-333333333333";
  const USER_A_STAFF = "44444444-4444-4444-8444-444444444444";

  const STORE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const STORE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const PRODUCT_A = "aaaa1111-1111-4111-8111-111111111111";
  const PRODUCT_B = "bbbb2222-2222-4222-8222-222222222222";
  const VARIANT_A = "aaaa3333-3333-4333-8333-333333333333";
  const ORDER_A = "aaaa4444-4444-4444-8444-444444444444";
  const DOC_A = "aaaa5555-5555-4555-8555-555555555555";
  const DOC_B = "bbbb6666-6666-4666-8666-666666666666";

  beforeAll(async () => {
    db = await createPGliteDatabase(":memory:");
    const first = await runMigrations(db);
    expect(first.applied.length).toBe(9);

    const second = await runMigrations(db);
    expect(second.applied).toEqual([]);
    expect(second.skipped.length).toBe(9);

    await applySeedSql(db);

    await db.query(
      `INSERT INTO public.users (id, email, display_name, password_hash)
       VALUES
         ($1, 'manager.alfa@edvania.test', 'Gerente Alfa', 'scrypt:00000000000000000000000000000000:00000000000000000000000000000000'),
         ($2, 'staff.alfa@edvania.test', 'Operador Alfa', 'scrypt:00000000000000000000000000000000:00000000000000000000000000000000')`,
      [USER_A_MANAGER, USER_A_STAFF],
    );

    await db.query(
      `INSERT INTO public.store_memberships (store_id, user_id, role, status)
       VALUES
         ($1, $2, 'manager', 'active'),
         ($1, $3, 'staff', 'active')`,
      [STORE_A, USER_A_MANAGER, USER_A_STAFF],
    );

    await db.query(
      `INSERT INTO public.products (id, store_id, name, status)
       VALUES ($1, $2, 'Arroz 25kg', 'active'), ($3, $4, 'Sabonete Beta', 'active')`,
      [PRODUCT_A, STORE_A, PRODUCT_B, STORE_B],
    );

    await db.query(
      `INSERT INTO public.product_variants (id, store_id, product_id, sku, unit, price_aoa)
       VALUES ($1, $2, $3, 'ARR-25', 'saco', 24500.00)`,
      [VARIANT_A, STORE_A, PRODUCT_A],
    );

    await db.query(
      `INSERT INTO public.orders (id, store_id, status, payment_status, total_aoa, created_by_user_id)
       VALUES ($1, $2, 'pending', 'unpaid', 24500.00, $3)`,
      [ORDER_A, STORE_A, USER_A_STAFF],
    );

    await db.query(
      `INSERT INTO public.documents (
         id, store_id, storage_bucket, storage_path, original_filename,
         mime_type, size_bytes, sha256_hash, doc_type, status, uploaded_by_user_id
       )
       VALUES
         ($1, $2, 'store-documents', $3, 'fatura-a.pdf', 'application/pdf', 1024, $4, 'invoice', 'uploaded', $5),
         ($6, $7, 'store-documents', $8, 'fatura-b.pdf', 'application/pdf', 2048, $4, 'invoice', 'uploaded', $9)`,
      [
        DOC_A,
        STORE_A,
        `stores/${STORE_A}/documents/${DOC_A}.pdf`,
        "a".repeat(64),
        USER_A_OWNER,
        DOC_B,
        STORE_B,
        `stores/${STORE_B}/documents/${DOC_B}.pdf`,
        USER_B_OWNER,
      ],
    );
  });

  afterAll(async () => {
    await db.close();
  });

  it("ativa e força RLS em todas as tabelas de domínio, configura role sem BYPASSRLS e views security_invoker", async () => {
    const tablesResult = await db.query<{
      tablename: string;
      relrowsecurity: boolean;
      relforcerowsecurity: boolean;
    }>(
      `SELECT c.relname AS tablename,
              c.relrowsecurity,
              c.relforcerowsecurity
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'r'
         AND c.relname <> 'schema_migrations'
       ORDER BY c.relname`,
    );

    expect(tablesResult.rows.length).toBeGreaterThanOrEqual(25);
    for (const row of tablesResult.rows) {
      expect(row.relrowsecurity, `${row.tablename} sem RLS`).toBe(true);
      expect(row.relforcerowsecurity, `${row.tablename} sem FORCE RLS`).toBe(
        true,
      );
    }

    const roleResult = await db.query<{
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(
      `SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'edvania_app'`,
    );
    expect(roleResult.rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
    });

    const viewsResult = await db.query<{
      relname: string;
      reloptions: string[] | null;
    }>(
      `SELECT c.relname, c.reloptions
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relkind = 'v'
       ORDER BY c.relname`,
    );
    expect(viewsResult.rows.length).toBe(2);
    for (const view of viewsResult.rows) {
      expect(view.reloptions).toContain("security_invoker=true");
    }
  });

  it("bloqueia SELECT, INSERT, UPDATE (USING + WITH CHECK) e DELETE cross-tenant sob papel restrito", async () => {
    // Utilizador A só vê Loja A e produtos da Loja A
    await db.withAppUser(USER_A_OWNER, async (tx) => {
      const stores = await tx.query<{ store_id: string }>(
        `SELECT store_id FROM public.v_user_active_stores`,
      );
      expect(stores.rows.map((r) => r.store_id)).toEqual([STORE_A]);

      const products = await tx.query<{ id: string; store_id: string }>(
        `SELECT id, store_id FROM public.products`,
      );
      expect(products.rows.map((r) => r.id)).toEqual([PRODUCT_A]);
    });

    // Tentativa de INSERT forjando store_id da Loja B falha por WITH CHECK
    await expect(
      db.withAppUser(USER_A_OWNER, (tx) =>
        tx.query(
          `INSERT INTO public.products (id, store_id, name) VALUES ($1, $2, 'Intrusão')`,
          [crypto.randomUUID(), STORE_B],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Tentativa de UPDATE de um produto da Loja B não afeta nenhuma linha
    await db.withAppUser(USER_A_OWNER, async (tx) => {
      const updateB = await tx.query<{ id: string }>(
        `UPDATE public.products SET name = 'Alterado' WHERE id = $1 RETURNING id`,
        [PRODUCT_B],
      );
      expect(updateB.rows).toEqual([]);
    });

    // Tentativa de mover produto da Loja A para Loja B falha no WITH CHECK do UPDATE
    await expect(
      db.withAppUser(USER_A_OWNER, (tx) =>
        tx.query(`UPDATE public.products SET store_id = $1 WHERE id = $2`, [
          STORE_B,
          PRODUCT_A,
        ]),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Tentativa de DELETE em produto da Loja B não remove nada
    await db.withAppUser(USER_A_OWNER, async (tx) => {
      const deleteB = await tx.query<{ id: string }>(
        `DELETE FROM public.products WHERE id = $1 RETURNING id`,
        [PRODUCT_B],
      );
      expect(deleteB.rows).toEqual([]);
    });

    // Produto da Loja B permanece intacto
    const checkB = await db.query<{ name: string }>(
      `SELECT name FROM public.products WHERE id = $1`,
      [PRODUCT_B],
    );
    expect(checkB.rows[0]?.name).toBe("Sabonete Beta");
  });

  it("aplica a matriz D-022 diretamente nas policies RLS (Staff, Manager, Owner e ledger imutável)", async () => {
    // Staff: pode criar encomenda pending e inserir documento, mas não aprova encomenda nem lê documentos financeiros
    await db.withAppUser(USER_A_STAFF, async (tx) => {
      const docs = await tx.query(
        `SELECT id FROM public.v_store_financial_documents WHERE store_id = $1`,
        [STORE_A],
      );
      expect(docs.rows).toEqual([]);

      const approveAttempt = await tx.query(
        `UPDATE public.orders SET status = 'approved' WHERE id = $1 RETURNING id`,
        [ORDER_A],
      );
      expect(approveAttempt.rows).toEqual([]);
    });

    // Staff não pode gerir memberships
    await expect(
      db.withAppUser(USER_A_STAFF, (tx) =>
        tx.query(
          `INSERT INTO public.store_memberships (store_id, user_id, role, status)
           VALUES ($1, $2, 'owner', 'active')`,
          [STORE_A, USER_B_OWNER],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Manager: lê documentos financeiros e aprova encomenda
    await db.withAppUser(USER_A_MANAGER, async (tx) => {
      const docs = await tx.query<{ id: string }>(
        `SELECT id FROM public.v_store_financial_documents WHERE store_id = $1`,
        [STORE_A],
      );
      expect(docs.rows.map((r) => r.id)).toEqual([DOC_A]);

      const approved = await tx.query<{ status: string }>(
        `UPDATE public.orders SET status = 'approved', approved_by_user_id = $2 WHERE id = $1 RETURNING status`,
        [ORDER_A, USER_A_MANAGER],
      );
      expect(approved.rows[0]?.status).toBe("approved");
    });

    // Manager não pode gerir memberships (D-022: apenas Owner)
    await expect(
      db.withAppUser(USER_A_MANAGER, (tx) =>
        tx.query(
          `INSERT INTO public.store_memberships (store_id, user_id, role, status)
           VALUES ($1, $2, 'viewer', 'active')`,
          [STORE_A, USER_B_OWNER],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Audit log é imutável mesmo para Owner
    await db.withAppUser(USER_A_OWNER, async (tx) => {
      await tx.query(
        `INSERT INTO public.audit_logs (store_id, actor_user_id, action, target_type, target_id)
         VALUES ($1, $2, 'store.updated', 'store', $3)`,
        [STORE_A, USER_A_OWNER, STORE_A],
      );

      const auditUpdate = await tx.query(
        `UPDATE public.audit_logs SET action = 'tampered' WHERE store_id = $1 RETURNING id`,
        [STORE_A],
      );
      expect(auditUpdate.rows).toEqual([]);

      const auditDelete = await tx.query(
        `DELETE FROM public.audit_logs WHERE store_id = $1 RETURNING id`,
        [STORE_A],
      );
      expect(auditDelete.rows).toEqual([]);
    });
  });

  it("mantém dados PGlite após fechar e reabrir a base local", async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "edvania-reopen-"));
    const dataDir = path.join(tempDir, "db");
    let reopened: DatabaseHandle | undefined;

    try {
      const initial = await createPGliteDatabase(dataDir);
      try {
        await runMigrations(initial);
        await initial.query(
          `INSERT INTO public.users (id, email, display_name, password_hash)
           VALUES ($1, $2, $3, $4)`,
          [
            crypto.randomUUID(),
            "persistencia@edvania.test",
            "Persistência",
            "scrypt:00000000000000000000000000000000:00000000000000000000000000000000",
          ],
        );
      } finally {
        await initial.close();
      }

      reopened = await createPGliteDatabase(dataDir);
      await runMigrations(reopened);
      const result = await reopened.query<{ email: string }>(
        "SELECT email FROM public.users WHERE email = $1",
        ["persistencia@edvania.test"],
      );
      expect(result.rows).toEqual([{ email: "persistencia@edvania.test" }]);
    } finally {
      await reopened?.close();
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  }, 20_000);

  it("persiste autenticação, lojas e isolamento via API HTTP ligada ao PGlite", async () => {
    const tmpStorage = fs.mkdtempSync(
      path.join(os.tmpdir(), "edvania-http-pg-"),
    );
    const env = parseServerEnv({
      NODE_ENV: "test",
      DB_DRIVER: "pglite",
      PGLITE_DATA_DIR: ":memory:",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: tmpStorage,
    });

    const container = await createPersistentAppContainer(env);
    try {
      const app = createApiApp(env, undefined, container);
      const agentA = request.agent(app);

      const reg = await agentA.post("/api/auth/register").send({
        email: "pg.alfa@edvania.test",
        displayName: "Comerciante PG",
        password: "PgSecurePassword123!",
      });
      expect(reg.status).toBe(201);
      const csrf = reg.body.csrfToken as string;

      const storeRes = await agentA
        .post("/api/stores")
        .set("X-CSRF-Token", csrf)
        .send({ name: "Loja PG Alfa", timezone: "Africa/Luanda" });
      expect(storeRes.status).toBe(201);

      const meRes = await agentA.get("/api/auth/me");
      expect(meRes.status).toBe(200);
      expect(meRes.body.stores).toHaveLength(1);
      expect(meRes.body.stores[0].name).toBe("Loja PG Alfa");
    } finally {
      await container.close();
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    }
  });
});
