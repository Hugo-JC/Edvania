import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseHandle } from "./client.ts";

export interface MigrationRecord {
  version: string;
  checksum: string;
  appliedAt: string;
}

export interface DatabaseSnapshot {
  version: 1;
  exportedAt: string;
  tables: Record<string, Record<string, unknown>[]>;
}

const SNAPSHOT_TABLES_IN_ORDER = [
  "users",
  "stores",
  "sessions",
  "password_resets",
  "platform_admins",
  "store_memberships",
  "store_invitations",
  "audit_logs",
  "categories",
  "products",
  "product_variants",
  "inventory_movements",
  "inventory_balances",
  "customers",
  "customer_memories",
  "orders",
  "order_items",
  "conversations",
  "messages",
  "ai_usage_logs",
  "documents",
  "document_extractions",
  "whatsapp_accounts",
  "webhook_events",
  "outbox_jobs",
  "usage_quotas",
] as const;

export function getDefaultMigrationsDir(): string {
  return path.resolve(process.cwd(), "supabase", "migrations");
}

export function getDefaultSeedPath(): string {
  return path.resolve(process.cwd(), "supabase", "seed.sql");
}

export async function runMigrations(
  db: DatabaseHandle,
  migrationsDir: string = getDefaultMigrationsDir(),
): Promise<{ applied: string[]; skipped: string[] }> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS public.schema_migrations (
      version TEXT PRIMARY KEY,
      checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  const existingResult = await db.query<{ version: string; checksum: string }>(
    "SELECT version, checksum FROM public.schema_migrations ORDER BY version ASC",
  );
  const existingMap = new Map(
    existingResult.rows.map((row) => [row.version, row.checksum]),
  );

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const fullPath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(fullPath, "utf8");
    const checksum = crypto.createHash("sha256").update(sql).digest("hex");

    const previousChecksum = existingMap.get(file);
    if (previousChecksum !== undefined) {
      if (previousChecksum !== checksum) {
        throw new Error(
          `Migration checksum mismatch for ${file}: expected ${previousChecksum}, got ${checksum}`,
        );
      }
      skipped.push(file);
      continue;
    }

    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query(
        "INSERT INTO public.schema_migrations (version, checksum) VALUES ($1, $2)",
        [file, checksum],
      );
    });
    applied.push(file);
  }

  return { applied, skipped };
}

export async function applySeedSql(
  db: DatabaseHandle,
  seedFilePath: string = getDefaultSeedPath(),
): Promise<void> {
  const sql = fs.readFileSync(seedFilePath, "utf8");
  await db.transaction(async (tx) => {
    await tx.exec(sql);
  });
}

export async function exportDatabaseSnapshot(
  db: DatabaseHandle,
): Promise<DatabaseSnapshot> {
  const tables: Record<string, Record<string, unknown>[]> = {};

  for (const table of SNAPSHOT_TABLES_IN_ORDER) {
    const result = await db.query(`SELECT * FROM public.${table}`);
    tables[table] = result.rows.map((row) => ({ ...row }));
  }

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    tables,
  };
}

export async function restoreDatabaseSnapshot(
  targetDb: DatabaseHandle,
  snapshot: DatabaseSnapshot,
): Promise<void> {
  if (
    snapshot?.version !== 1 ||
    !snapshot.tables ||
    typeof snapshot.tables !== "object" ||
    Array.isArray(snapshot.tables)
  ) {
    throw new Error("Snapshot inválido ou versão não suportada.");
  }

  const expectedTables = new Set<string>(SNAPSHOT_TABLES_IN_ORDER);
  if (
    Object.keys(snapshot.tables).some((table) => !expectedTables.has(table)) ||
    SNAPSHOT_TABLES_IN_ORDER.some(
      (table) =>
        !Object.hasOwn(snapshot.tables, table) ||
        !Array.isArray(snapshot.tables[table]),
    )
  ) {
    throw new Error("Snapshot incompleto ou com tabelas desconhecidas.");
  }

  await targetDb.transaction(async (tx) => {
    for (const table of SNAPSHOT_TABLES_IN_ORDER) {
      const existing = await tx.query(`SELECT 1 FROM public.${table} LIMIT 1`);
      if (existing.rows.length > 0) {
        throw new Error(`Restauro recusado: a tabela ${table} não está vazia.`);
      }
    }

    const columnResult = await tx.query<{
      table_name: string;
      column_name: string;
    }>(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const columnsByTable = new Map<string, Set<string>>();
    for (const column of columnResult.rows) {
      const allowed =
        columnsByTable.get(column.table_name) ?? new Set<string>();
      allowed.add(column.column_name);
      columnsByTable.set(column.table_name, allowed);
    }

    for (const table of SNAPSHOT_TABLES_IN_ORDER) {
      const rows = snapshot.tables[table];
      const allowedColumns = columnsByTable.get(table);
      for (const row of rows) {
        if (!row || typeof row !== "object" || Array.isArray(row)) {
          throw new Error(`Linha inválida no snapshot da tabela ${table}.`);
        }
        const columns = Object.keys(row);
        if (
          columns.length === 0 ||
          columns.some((column) => !allowedColumns?.has(column))
        ) {
          throw new Error(`Colunas inválidas no snapshot da tabela ${table}.`);
        }
        const placeholders = columns.map((_, idx) => `$${idx + 1}`).join(", ");
        const colList = columns.map((col) => `"${col}"`).join(", ");
        const values = columns.map((col) => {
          const val = row[col];
          if (val instanceof Date) {
            return val.toISOString();
          }
          if (
            val !== null &&
            typeof val === "object" &&
            !Array.isArray(val) &&
            !(val instanceof Uint8Array)
          ) {
            return JSON.stringify(val);
          }
          return val;
        });

        await tx.query(
          `INSERT INTO public.${table} (${colList}) VALUES (${placeholders})`,
          values,
        );
      }
    }
  });
}
