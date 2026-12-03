import crypto from "node:crypto";
import type {
  IdentityRepository,
  SessionRepository,
} from "../../modules/identity/repository.ts";
import type {
  PasswordResetRecord,
  SessionRecord,
  UserRecord,
} from "../../modules/identity/types.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString, toNullableIsoString } from "./helpers.ts";

interface UserRow extends Record<string, unknown> {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface PasswordResetRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date | string;
  used_at: Date | string | null;
  created_at: Date | string;
}

interface SessionRow extends Record<string, unknown> {
  id: string;
  user_id: string;
  csrf_token: string;
  active_store_id: string | null;
  expires_at: Date | string;
  created_at: Date | string;
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapPasswordReset(row: PasswordResetRow): PasswordResetRecord {
  return {
    id: row.id,
    userId: row.user_id,
    tokenHash: row.token_hash,
    expiresAt: toIsoString(row.expires_at),
    usedAt: toNullableIsoString(row.used_at),
    createdAt: toIsoString(row.created_at),
  };
}

function mapSession(row: SessionRow): SessionRecord {
  return {
    id: row.id,
    userId: row.user_id,
    csrfToken: row.csrf_token,
    activeStoreId: row.active_store_id,
    expiresAt: toIsoString(row.expires_at),
    createdAt: toIsoString(row.created_at),
  };
}

export class PgIdentityRepository implements IdentityRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async findUserById(id: string): Promise<UserRecord | null> {
    const result = await this.db.query<UserRow>(
      `SELECT id, email, display_name, password_hash, created_at, updated_at
       FROM public.users
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const result = await this.db.query<UserRow>(
      `SELECT id, email, display_name, password_hash, created_at, updated_at
       FROM public.users
       WHERE lower(email) = $1
       LIMIT 1`,
      [normalized],
    );
    return result.rows[0] ? mapUser(result.rows[0]) : null;
  }

  async createUser(input: {
    email: string;
    displayName: string;
    passwordHash: string;
  }): Promise<UserRecord> {
    const id = crypto.randomUUID();
    const result = await this.db.query<UserRow>(
      `INSERT INTO public.users (id, email, display_name, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, email, display_name, password_hash, created_at, updated_at`,
      [
        id,
        input.email.trim().toLowerCase(),
        input.displayName.trim(),
        input.passwordHash,
      ],
    );
    return mapUser(result.rows[0]);
  }

  async updateUserPassword(
    userId: string,
    passwordHash: string,
  ): Promise<void> {
    await this.db.query(
      `UPDATE public.users
       SET password_hash = $2, updated_at = now()
       WHERE id = $1`,
      [userId, passwordHash],
    );
  }

  async createPasswordReset(input: {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<PasswordResetRecord> {
    const id = crypto.randomUUID();
    const result = await this.db.query<PasswordResetRow>(
      `INSERT INTO public.password_resets (id, user_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4::timestamptz)
       RETURNING id, user_id, token_hash, expires_at, used_at, created_at`,
      [id, input.userId, input.tokenHash, input.expiresAt],
    );
    return mapPasswordReset(result.rows[0]);
  }

  async findPasswordResetByTokenHash(
    tokenHash: string,
  ): Promise<PasswordResetRecord | null> {
    const result = await this.db.query<PasswordResetRow>(
      `SELECT id, user_id, token_hash, expires_at, used_at, created_at
       FROM public.password_resets
       WHERE token_hash = $1
       LIMIT 1`,
      [tokenHash],
    );
    return result.rows[0] ? mapPasswordReset(result.rows[0]) : null;
  }

  async markPasswordResetUsed(id: string, usedAt: string): Promise<void> {
    await this.db.query(
      `UPDATE public.password_resets
       SET used_at = $2::timestamptz
       WHERE id = $1`,
      [id, usedAt],
    );
  }

  async isPlatformAdmin(userId: string): Promise<boolean> {
    const result = await this.db.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM public.platform_admins WHERE user_id = $1
       ) AS exists`,
      [userId],
    );
    return Boolean(result.rows[0]?.exists);
  }
}

export class PgSessionRepository implements SessionRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async create(input: {
    userId: string;
    csrfToken: string;
    activeStoreId: string | null;
    expiresAt: string;
  }): Promise<SessionRecord> {
    const id = crypto.randomBytes(32).toString("hex");
    const result = await this.db.query<SessionRow>(
      `INSERT INTO public.sessions (id, user_id, csrf_token, active_store_id, expires_at)
       VALUES ($1, $2, $3, $4, $5::timestamptz)
       RETURNING id, user_id, csrf_token, active_store_id, expires_at, created_at`,
      [id, input.userId, input.csrfToken, input.activeStoreId, input.expiresAt],
    );
    return mapSession(result.rows[0]);
  }

  async findById(id: string): Promise<SessionRecord | null> {
    const result = await this.db.query<SessionRow>(
      `SELECT id, user_id, csrf_token, active_store_id, expires_at, created_at
       FROM public.sessions
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return result.rows[0] ? mapSession(result.rows[0]) : null;
  }

  async updateActiveStore(
    sessionId: string,
    activeStoreId: string | null,
  ): Promise<void> {
    await this.db.query(
      `UPDATE public.sessions
       SET active_store_id = $2
       WHERE id = $1`,
      [sessionId, activeStoreId],
    );
  }

  async clearActiveStoreForUser(
    userId: string,
    storeId: string,
  ): Promise<void> {
    await this.db.query(
      `UPDATE public.sessions
       SET active_store_id = NULL
       WHERE user_id = $1 AND active_store_id = $2`,
      [userId, storeId],
    );
  }

  async deleteById(id: string): Promise<void> {
    await this.db.query(`DELETE FROM public.sessions WHERE id = $1`, [id]);
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.db.query(`DELETE FROM public.sessions WHERE user_id = $1`, [
      userId,
    ]);
  }
}
