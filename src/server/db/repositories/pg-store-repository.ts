import crypto from "node:crypto";
import {
  DEFAULT_STORE_SETTINGS,
  normalizeStoreSettings,
  type StoreSettings,
} from "../../../shared/catalog-inventory-schemas.ts";
import { DEFAULT_CURRENCY } from "../../../shared/constants.ts";
import type { StoreRecord } from "../../modules/identity/types.ts";
import type { StoreRepository } from "../../modules/stores/repository.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface StoreRow extends Record<string, unknown> {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  status: "active" | "archived";
  settings: unknown;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapStore(row: StoreRow): StoreRecord {
  return {
    id: row.id,
    name: row.name,
    currency: row.currency.trim(),
    timezone: row.timezone,
    status: row.status,
    settings: normalizeStoreSettings(row.settings),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

export class PgStoreRepository implements StoreRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async create(input: {
    name: string;
    timezone: string;
    settings?: Partial<StoreSettings>;
  }): Promise<StoreRecord> {
    const id = crypto.randomUUID();
    const settings = normalizeStoreSettings({
      ...DEFAULT_STORE_SETTINGS,
      ...(input.settings ?? {}),
    });

    const result = await this.db.query<StoreRow>(
      `INSERT INTO public.stores (id, name, currency, timezone, status, settings)
       VALUES ($1, $2, $3, $4, 'active', $5::jsonb)
       RETURNING id, name, currency, timezone, status, settings, created_at, updated_at`,
      [
        id,
        input.name.trim(),
        DEFAULT_CURRENCY,
        input.timezone.trim(),
        JSON.stringify(settings),
      ],
    );
    return mapStore(result.rows[0]);
  }

  async findById(id: string): Promise<StoreRecord | null> {
    const result = await this.db.query<StoreRow>(
      `SELECT id, name, currency, timezone, status, settings, created_at, updated_at
       FROM public.stores
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return result.rows[0] ? mapStore(result.rows[0]) : null;
  }

  async update(
    id: string,
    patch: {
      name?: string;
      timezone?: string;
      settings?: Partial<StoreSettings>;
    },
  ): Promise<StoreRecord | null> {
    const current = await this.findById(id);
    if (!current) {
      return null;
    }

    const nextName =
      patch.name !== undefined ? patch.name.trim() : current.name;
    const nextTimezone =
      patch.timezone !== undefined ? patch.timezone.trim() : current.timezone;
    const nextSettings = patch.settings
      ? normalizeStoreSettings({ ...current.settings, ...patch.settings })
      : current.settings;

    const result = await this.db.query<StoreRow>(
      `UPDATE public.stores
       SET name = $2, timezone = $3, settings = $4::jsonb, updated_at = now()
       WHERE id = $1
       RETURNING id, name, currency, timezone, status, settings, created_at, updated_at`,
      [id, nextName, nextTimezone, JSON.stringify(nextSettings)],
    );
    return result.rows[0] ? mapStore(result.rows[0]) : null;
  }
}
