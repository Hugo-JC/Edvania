import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import postgres from "postgres";

export interface SqlQueryResult<
  Row extends Record<string, unknown> = Record<string, unknown>,
> {
  rows: Row[];
}

export interface SqlClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<SqlQueryResult<Row>>;
  exec(sql: string): Promise<void>;
}

export interface DatabaseHandle extends SqlClient {
  readonly driver: "pglite" | "postgres";
  transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T>;
  withAppUser<T>(userId: string, fn: (tx: SqlClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidUuid(userId: string): void {
  if (!UUID_REGEX.test(userId)) {
    throw new Error("Identificador de utilizador inválido para contexto RLS.");
  }
}

export async function createPGliteDatabase(
  dataDir?: string,
): Promise<DatabaseHandle> {
  if (dataDir && dataDir !== ":memory:") {
    fs.mkdirSync(path.resolve(dataDir), { recursive: true });
  }

  const db = await PGlite.create(
    dataDir && dataDir !== ":memory:" ? path.resolve(dataDir) : undefined,
  );

  const wrapExecutor = (executor: {
    query: <T>(sql: string, params?: unknown[]) => Promise<{ rows: T[] }>;
    exec: (sql: string) => Promise<unknown>;
  }): SqlClient => ({
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(
      sql: string,
      params: unknown[] = [],
    ): Promise<SqlQueryResult<Row>> {
      const result = await executor.query<Row>(sql, params);
      return { rows: result.rows };
    },
    async exec(sql: string): Promise<void> {
      await executor.exec(sql);
    },
  });

  const root = wrapExecutor(db);

  const handle: DatabaseHandle = {
    driver: "pglite",
    query: root.query,
    exec: root.exec,
    async transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return db.transaction(async (tx) => fn(wrapExecutor(tx)));
    },
    async withAppUser<T>(
      userId: string,
      fn: (tx: SqlClient) => Promise<T>,
    ): Promise<T> {
      assertValidUuid(userId);
      return handle.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE edvania_app");
        await tx.query("SELECT set_config('app.current_user_id', $1, true)", [
          userId,
        ]);
        return fn(tx);
      });
    },
    async close(): Promise<void> {
      await db.close();
    },
  };

  return handle;
}

export function createPostgresDatabase(databaseUrl: string): DatabaseHandle {
  const sql = postgres(databaseUrl, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 15,
  });

  type UnsafeExecutor = {
    unsafe: <T extends Record<string, unknown>[]>(
      query: string,
      parameters?: unknown[],
    ) => Promise<T>;
  };

  const wrapUnsafe = (executor: UnsafeExecutor): SqlClient => ({
    async query<Row extends Record<string, unknown> = Record<string, unknown>>(
      text: string,
      params: unknown[] = [],
    ): Promise<SqlQueryResult<Row>> {
      const rows = (await executor.unsafe(
        text,
        params as never[],
      )) as unknown as Row[];
      return { rows: [...rows] };
    },
    async exec(text: string): Promise<void> {
      await executor.unsafe(text);
    },
  });

  const root = wrapUnsafe(sql as unknown as UnsafeExecutor);

  const handle: DatabaseHandle = {
    driver: "postgres",
    query: root.query,
    exec: root.exec,
    async transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      return sql.begin(async (tx) => {
        return fn(wrapUnsafe(tx as unknown as UnsafeExecutor));
      }) as Promise<T>;
    },
    async withAppUser<T>(
      userId: string,
      fn: (tx: SqlClient) => Promise<T>,
    ): Promise<T> {
      assertValidUuid(userId);
      return handle.transaction(async (tx) => {
        await tx.query("SET LOCAL ROLE edvania_app");
        await tx.query("SELECT set_config('app.current_user_id', $1, true)", [
          userId,
        ]);
        return fn(tx);
      });
    },
    async close(): Promise<void> {
      await sql.end();
    },
  };

  return handle;
}
