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

describe("Inventário Ledger, RLS e Concorrência em PostgreSQL/PGlite", () => {
  let db: DatabaseHandle;

  const USER_A_OWNER = "11111111-1111-4111-8111-111111111111";
  const USER_A_STAFF = "44444444-4444-4444-8444-444444444444";
  const STORE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const STORE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const PRODUCT_A = "cccc1111-1111-4111-8111-111111111111";
  const VARIANT_A = "cccc2222-2222-4222-8222-222222222222";

  beforeAll(async () => {
    db = await createPGliteDatabase(":memory:");
    await runMigrations(db);
    await applySeedSql(db);

    await db.query(
      `INSERT INTO public.users (id, email, display_name, password_hash)
       VALUES ($1, 'staff.inv@edvania.test', 'Staff Inventário', 'scrypt:00000000000000000000000000000000:00000000000000000000000000000000')`,
      [USER_A_STAFF],
    );
    await db.query(
      `INSERT INTO public.store_memberships (store_id, user_id, role, status)
       VALUES ($1, $2, 'staff', 'active')`,
      [STORE_A, USER_A_STAFF],
    );
    await db.query(
      `INSERT INTO public.products (id, store_id, name, status)
       VALUES ($1, $2, 'Óleo Alimentar 1L', 'active')`,
      [PRODUCT_A, STORE_A],
    );
    await db.query(
      `INSERT INTO public.product_variants (id, store_id, product_id, label, sku, unit, price_aoa)
       VALUES ($1, $2, $3, 'Garrafa 1L', 'OLEO-1L', 'garrafa', 1800.00)`,
      [VARIANT_A, STORE_A, PRODUCT_A],
    );
  });

  afterAll(async () => {
    await db.close();
  });

  it("impõe integridade matemática do ledger e bloqueia mutações diretas não autorizadas via RLS", async () => {
    // Tentativa de violar chk_inv_movements_balance_math (new_balance != previous + delta) falha na BD
    await expect(
      db.withAppUser(USER_A_OWNER, (tx) =>
        tx.query(
          `INSERT INTO public.inventory_movements (
             store_id, variant_id, movement_type, quantity_delta, previous_balance, new_balance, reason, operator_user_id
           )
           VALUES ($1, $2, 'inbound', 5, 0, 99, 'Adulteração matemática', $3)`,
          [STORE_A, VARIANT_A, USER_A_OWNER],
        ),
      ),
    ).rejects.toThrow(/chk_inv_movements_balance_math/i);

    // Staff não pode inserir adjustment na BD mesmo diretamente (RLS D-022)
    await expect(
      db.withAppUser(USER_A_STAFF, (tx) =>
        tx.query(
          `INSERT INTO public.inventory_movements (
             store_id, variant_id, movement_type, quantity_delta, previous_balance, new_balance, reason, operator_user_id
           )
           VALUES ($1, $2, 'adjustment', 5, 0, 5, 'Ajuste direto', $3)`,
          [STORE_A, VARIANT_A, USER_A_STAFF],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    // Owner insere movimento válido e tenta UPDATE/DELETE: bloqueados por RLS append-only
    const movId = crypto.randomUUID();
    await db.withAppUser(USER_A_OWNER, async (tx) => {
      await tx.query(
        `INSERT INTO public.inventory_movements (
           id, store_id, variant_id, movement_type, quantity_delta, previous_balance, new_balance, reason, operator_user_id
         )
         VALUES ($1, $2, $3, 'inbound', 5, 0, 5, 'Entrada inicial', $4)`,
        [movId, STORE_A, VARIANT_A, USER_A_OWNER],
      );

      const upd = await tx.query(
        `UPDATE public.inventory_movements SET quantity_delta = 50 WHERE id = $1 RETURNING id`,
        [movId],
      );
      expect(upd.rows).toEqual([]);

      const del = await tx.query(
        `DELETE FROM public.inventory_movements WHERE id = $1 RETURNING id`,
        [movId],
      );
      expect(del.rows).toEqual([]);
    });

    // Staff não consegue criar produto na Loja A nem na Loja B
    await expect(
      db.withAppUser(USER_A_STAFF, (tx) =>
        tx.query(
          `INSERT INTO public.products (store_id, name) VALUES ($1, 'Não autorizado')`,
          [STORE_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);

    await expect(
      db.withAppUser(USER_A_OWNER, (tx) =>
        tx.query(
          `INSERT INTO public.products (store_id, name) VALUES ($1, 'Cross-tenant')`,
          [STORE_B],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("impede stock negativo e violação de reserva sob concorrência real via API + PGlite", async () => {
    const tmpStorage = fs.mkdtempSync(
      path.join(os.tmpdir(), "edvania-inv-concurrency-"),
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
      const agent = request.agent(app);

      const reg = await agent.post("/api/auth/register").send({
        email: "conc.owner@edvania.test",
        displayName: "Owner Concorrência",
        password: "ConcPassword123!",
      });
      expect(reg.status).toBe(201);
      const csrf = reg.body.csrfToken as string;

      const storeRes = await agent
        .post("/api/stores")
        .set("X-CSRF-Token", csrf)
        .send({ name: "Loja Concorrência (Teste)", timezone: "Africa/Luanda" });
      expect(storeRes.status).toBe(201);
      const storeId = storeRes.body.store.id as string;

      const prodRes = await agent
        .post(`/api/stores/${storeId}/catalog/products`)
        .set("X-CSRF-Token", csrf)
        .send({
          name: "Farinha de Milho (Teste)",
          status: "active",
          initialVariant: {
            label: "Saco 10kg",
            sku: "FAR-10",
            unit: "saco",
            priceAoa: 9500,
            isActive: true,
          },
        });
      expect(prodRes.status).toBe(201);
      const variantId = prodRes.body.initialVariant.id as string;

      // Entrada inicial de 10 sacos
      const initRes = await agent
        .post(`/api/stores/${storeId}/inventory/movements`)
        .set("X-CSRF-Token", csrf)
        .send({
          variantId,
          movementType: "inbound",
          quantityDelta: 10,
          reason: "Stock inicial de teste",
          confirmed: true,
        });
      expect(initRes.status).toBe(201);

      // 5 pedidos concorrentes a retirar 3 sacos cada (total pedido = 15 > 10)
      const concurrentResults = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          agent
            .post(`/api/stores/${storeId}/inventory/movements`)
            .set("X-CSRF-Token", csrf)
            .send({
              variantId,
              movementType: "outbound",
              quantityDelta: -3,
              reason: `Saída concorrente #${idx + 1}`,
              confirmed: true,
            }),
        ),
      );

      const succeeded = concurrentResults.filter((r) => r.status === 201);
      const failed = concurrentResults.filter((r) => r.status === 409);
      expect(succeeded).toHaveLength(3);
      expect(failed).toHaveLength(2);
      for (const errRes of failed) {
        expect(errRes.body.error.code).toBe("INSUFFICIENT_STOCK");
      }

      const balRes = await agent.get(`/api/stores/${storeId}/inventory`);
      expect(balRes.status).toBe(200);
      expect(balRes.body.balances[0].quantityOnHand).toBe(1);

      // Simular reserva de 1 saco (equivalente à Fase 5) e verificar que não permite saída que viole reserva
      expect(container.db).not.toBeNull();
      await container.db?.query(
        `UPDATE public.inventory_balances
         SET quantity_reserved = 1
         WHERE store_id = $1 AND variant_id = $2`,
        [storeId, variantId],
      );

      const violateReserved = await agent
        .post(`/api/stores/${storeId}/inventory/movements`)
        .set("X-CSRF-Token", csrf)
        .send({
          variantId,
          movementType: "outbound",
          quantityDelta: -1,
          reason: "Tentativa sobre stock reservado",
          confirmed: true,
        });
      expect(violateReserved.status).toBe(409);
      expect(violateReserved.body.error.code).toBe(
        "INSUFFICIENT_AVAILABLE_STOCK",
      );
    } finally {
      await container.close();
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    }
  });
});
