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

describe("Clientes, Encomendas, RLS e Concorrência em PostgreSQL/PGlite", () => {
  let db: DatabaseHandle;

  const USER_A_OWNER = "11111111-1111-4111-8111-111111111111";
  const USER_A_STAFF = "55555555-5555-4555-8555-555555555555";
  const STORE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const STORE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const ORDER_A = "dddd1111-1111-4111-8111-111111111111";

  beforeAll(async () => {
    db = await createPGliteDatabase(":memory:");
    await runMigrations(db);
    await applySeedSql(db);

    await db.query(
      `INSERT INTO public.users (id, email, display_name, password_hash)
       VALUES ($1, 'staff.orders.pg@edvania.test', 'Staff PG Encomendas', 'scrypt:00000000000000000000000000000000:00000000000000000000000000000000')`,
      [USER_A_STAFF],
    );
    await db.query(
      `INSERT INTO public.store_memberships (store_id, user_id, role, status)
       VALUES ($1, $2, 'staff', 'active')`,
      [STORE_A, USER_A_STAFF],
    );
  });

  afterAll(async () => {
    await db.close();
  });

  it("aplica RLS D-022 e isolamento multi-tenant diretamente na BD para clientes e encomendas", async () => {
    // Staff pode criar encomenda pending na Loja A
    await db.withAppUser(USER_A_STAFF, async (tx) => {
      await tx.query(
        `INSERT INTO public.orders (id, store_id, order_code, status, payment_status, total_aoa, created_by_user_id)
         VALUES ($1, $2, 'ENC-RLS01', 'pending', 'unpaid', 3500.00, $3)`,
        [ORDER_A, STORE_A, USER_A_STAFF],
      );

      // Staff NÃO pode aprovar encomenda diretamente via UPDATE SQL (RLS orders_update exige owner/manager)
      const approveAttempt = await tx.query(
        `UPDATE public.orders SET status = 'approved' WHERE id = $1 RETURNING id`,
        [ORDER_A],
      );
      expect(approveAttempt.rows).toEqual([]);
    });

    // Staff NÃO pode inserir encomenda já aprovada diretamente na BD
    await expect(
      db.withAppUser(USER_A_STAFF, (tx) =>
        tx.query(
          `INSERT INTO public.orders (store_id, order_code, status, payment_status, total_aoa, created_by_user_id)
           VALUES ($1, 'ENC-BYPASS', 'approved', 'unpaid', 1000.00, $2)`,
          [STORE_A, USER_A_STAFF],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Owner da Loja A não consegue criar cliente na Loja B
    await expect(
      db.withAppUser(USER_A_OWNER, (tx) =>
        tx.query(
          `INSERT INTO public.customers (store_id, display_name)
           VALUES ($1, 'Cliente Cross-Tenant')`,
          [STORE_B],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("impede overselling e dupla aprovação concorrente via API + PostgreSQL/PGlite", async () => {
    const tmpStorage = fs.mkdtempSync(
      path.join(os.tmpdir(), "edvania-orders-concurrency-"),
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
      const owner = request.agent(app);

      const reg = await owner.post("/api/auth/register").send({
        email: "conc.orders@edvania.test",
        displayName: "Owner Encomendas PG",
        password: "ConcOrdersPassword123!",
      });
      expect(reg.status).toBe(201);
      const csrf = reg.body.csrfToken as string;

      const storeRes = await owner
        .post("/api/stores")
        .set("X-CSRF-Token", csrf)
        .send({
          name: "Loja Concorrência Encomendas",
          timezone: "Africa/Luanda",
        });
      expect(storeRes.status).toBe(201);
      const storeId = storeRes.body.store.id as string;

      const prodRes = await owner
        .post(`/api/stores/${storeId}/catalog/products`)
        .set("X-CSRF-Token", csrf)
        .send({
          name: "Farinha de Trigo 25kg",
          status: "active",
          initialVariant: {
            label: "Saco 25kg",
            sku: "FAR-25",
            unit: "saco",
            priceAoa: 18500,
            isActive: true,
          },
        });
      expect(prodRes.status).toBe(201);
      const variantId = prodRes.body.initialVariant.id as string;

      // Entrada de 10 sacos
      const inboundRes = await owner
        .post(`/api/stores/${storeId}/inventory/movements`)
        .set("X-CSRF-Token", csrf)
        .send({
          variantId,
          movementType: "inbound",
          quantityDelta: 10,
          reason: "Lote inicial",
          confirmed: true,
        });
      expect(inboundRes.status).toBe(201);

      // Criar duas encomendas pending de 6 sacos cada (6 + 6 = 12 > 10)
      const o1Res = await owner
        .post(`/api/stores/${storeId}/orders`)
        .set("X-CSRF-Token", csrf)
        .send({ items: [{ variantId, quantity: 6 }] });
      const o2Res = await owner
        .post(`/api/stores/${storeId}/orders`)
        .set("X-CSRF-Token", csrf)
        .send({ items: [{ variantId, quantity: 6 }] });
      expect(o1Res.status).toBe(201);
      expect(o2Res.status).toBe(201);

      const order1Id = o1Res.body.order.id as string;
      const order2Id = o2Res.body.order.id as string;

      // Aprovar ambas concorrentemente: apenas 1 pode aprovar e reservar 6; a outra falha com 409
      const approvePair = await Promise.all([
        owner
          .post(`/api/stores/${storeId}/orders/${order1Id}/approve`)
          .set("X-CSRF-Token", csrf),
        owner
          .post(`/api/stores/${storeId}/orders/${order2Id}/approve`)
          .set("X-CSRF-Token", csrf),
      ]);

      const statuses = approvePair.map((r) => r.status).sort();
      expect(statuses).toEqual([200, 409]);

      const balMid = await owner.get(`/api/stores/${storeId}/inventory`);
      expect(balMid.body.balances[0].quantityOnHand).toBe(10);
      expect(balMid.body.balances[0].quantityReserved).toBe(6);
      expect(balMid.body.balances[0].availableQuantity).toBe(4);

      const approvedOrderId =
        approvePair[0].status === 200 ? order1Id : order2Id;

      // Dupla aprovação concorrente da MESMA encomenda: segunda falha (já está approved)
      const doubleApprove = await Promise.all([
        owner
          .post(`/api/stores/${storeId}/orders/${approvedOrderId}/approve`)
          .set("X-CSRF-Token", csrf),
        owner
          .post(`/api/stores/${storeId}/orders/${approvedOrderId}/approve`)
          .set("X-CSRF-Token", csrf),
      ]);
      expect(doubleApprove.every((r) => r.status === 409)).toBe(true);

      // Concluir venda da encomenda aprovada -> onHand=4, reserved=0, movimento 'sale' gravado
      const completeRes = await owner
        .post(`/api/stores/${storeId}/orders/${approvedOrderId}/complete`)
        .set("X-CSRF-Token", csrf);
      expect(completeRes.status).toBe(200);
      expect(completeRes.body.order.status).toBe("completed");

      const balEnd = await owner.get(`/api/stores/${storeId}/inventory`);
      expect(balEnd.body.balances[0].quantityOnHand).toBe(4);
      expect(balEnd.body.balances[0].quantityReserved).toBe(0);
      expect(balEnd.body.balances[0].availableQuantity).toBe(4);

      const movs = await owner.get(
        `/api/stores/${storeId}/inventory/movements`,
      );
      const saleMov = movs.body.movements.find(
        (m: { movementType: string }) => m.movementType === "sale",
      );
      expect(saleMov).toBeDefined();
      expect(saleMov.previousBalance).toBe(10);
      expect(saleMov.quantityDelta).toBe(-6);
      expect(saleMov.newBalance).toBe(4);
    } finally {
      await container.close();
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    }
  });
});
