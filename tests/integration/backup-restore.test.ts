import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPGliteDatabase } from "../../src/server/db/client.ts";
import {
  exportDatabaseSnapshot,
  restoreDatabaseSnapshot,
  runMigrations,
} from "../../src/server/db/migrator.ts";

describe("Backup e restauro em ambiente não produtivo", () => {
  it("exporta snapshot completo com dados sintéticos, restaura em base limpa e preserva policies RLS", async () => {
    const sourceDb = await createPGliteDatabase(":memory:");
    const targetDb = await createPGliteDatabase(":memory:");

    try {
      await runMigrations(sourceDb);

      const userA = "11111111-1111-4111-8111-111111111111";
      const userB = "22222222-2222-4222-8222-222222222222";
      const storeA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const storeB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
      const productA = crypto.randomUUID();
      const docA = crypto.randomUUID();

      await sourceDb.query(
        `INSERT INTO public.users (id, email, display_name, password_hash)
         VALUES
           ($1, 'backup.a@edvania.test', 'Backup A', 'scrypt:00000000000000000000000000000000:00000000000000000000000000000000'),
           ($2, 'backup.b@edvania.test', 'Backup B', 'scrypt:00000000000000000000000000000000:00000000000000000000000000000000')`,
        [userA, userB],
      );

      await sourceDb.query(
        `INSERT INTO public.stores (id, name, currency, timezone, status)
         VALUES
           ($1, 'Loja Backup A', 'AOA', 'Africa/Luanda', 'active'),
           ($2, 'Loja Backup B', 'AOA', 'Africa/Luanda', 'active')`,
        [storeA, storeB],
      );

      await sourceDb.query(
        `INSERT INTO public.store_memberships (store_id, user_id, role, status)
         VALUES ($1, $2, 'owner', 'active'), ($3, $4, 'owner', 'active')`,
        [storeA, userA, storeB, userB],
      );

      await sourceDb.query(
        `INSERT INTO public.products (id, store_id, name, status)
         VALUES ($1, $2, 'Óleo Vegetal 1L', 'active')`,
        [productA, storeA],
      );

      await sourceDb.query(
        `INSERT INTO public.documents (
           id, store_id, storage_bucket, storage_path, original_filename,
           mime_type, size_bytes, sha256_hash, doc_type, status, uploaded_by_user_id
         )
         VALUES ($1, $2, 'store-documents', $3, 'nota.pdf', 'application/pdf', 512, $4, 'invoice', 'uploaded', $5)`,
        [
          docA,
          storeA,
          `stores/${storeA}/documents/${docA}.pdf`,
          "f".repeat(64),
          userA,
        ],
      );

      const snapshot = await exportDatabaseSnapshot(sourceDb);
      const serialized = JSON.stringify(snapshot);
      const parsedSnapshot = JSON.parse(serialized);

      // Restaurar noutra instância limpa com schema migrado
      await runMigrations(targetDb);

      const incompleteSnapshot = structuredClone(parsedSnapshot);
      delete incompleteSnapshot.tables.orders;
      await expect(
        restoreDatabaseSnapshot(targetDb, incompleteSnapshot),
      ).rejects.toThrow(/incompleto/);

      const invalidColumnSnapshot = structuredClone(parsedSnapshot);
      invalidColumnSnapshot.tables.users[0][
        'id"; DROP TABLE public.users; --'
      ] = "invalid";
      await expect(
        restoreDatabaseSnapshot(targetDb, invalidColumnSnapshot),
      ).rejects.toThrow(/Colunas inválidas/);
      expect(
        (await targetDb.query("SELECT id FROM public.users")).rows,
      ).toEqual([]);

      await restoreDatabaseSnapshot(targetDb, parsedSnapshot);
      await expect(
        restoreDatabaseSnapshot(targetDb, parsedSnapshot),
      ).rejects.toThrow(/não está vazia/);

      const restoredStores = await targetDb.query<{ id: string; name: string }>(
        `SELECT id, name FROM public.stores ORDER BY name ASC`,
      );
      expect(restoredStores.rows).toEqual([
        { id: storeA, name: "Loja Backup A" },
        { id: storeB, name: "Loja Backup B" },
      ]);

      const restoredProducts = await targetDb.query<{ id: string }>(
        `SELECT id FROM public.products`,
      );
      expect(restoredProducts.rows).toEqual([{ id: productA }]);

      const restoredDocs = await targetDb.query<{ id: string }>(
        `SELECT id FROM public.documents`,
      );
      expect(restoredDocs.rows).toEqual([{ id: docA }]);

      // Confirma que RLS continua ativa após restauro: Utilizador B não vê produtos nem documentos da Loja A
      await targetDb.withAppUser(userB, async (tx) => {
        const productsSeenByB = await tx.query(
          `SELECT id FROM public.products`,
        );
        expect(productsSeenByB.rows).toEqual([]);

        const docsSeenByB = await tx.query(`SELECT id FROM public.documents`);
        expect(docsSeenByB.rows).toEqual([]);
      });
    } finally {
      await sourceDb.close();
      await targetDb.close();
    }
  }, 20_000);
});
