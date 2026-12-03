import crypto from "node:crypto";
import {
  DEFAULT_STORE_SETTINGS,
  normalizeStoreSettings,
  type StoreSettings,
} from "../../../shared/catalog-inventory-schemas.ts";
import { DEFAULT_CURRENCY } from "../../../shared/constants.ts";
import type { StoreRecord } from "../identity/types.ts";

export interface StoreRepository {
  create(input: {
    name: string;
    timezone: string;
    settings?: Partial<StoreSettings>;
  }): Promise<StoreRecord>;
  findById(id: string): Promise<StoreRecord | null>;
  update(
    id: string,
    patch: {
      name?: string;
      timezone?: string;
      settings?: Partial<StoreSettings>;
    },
  ): Promise<StoreRecord | null>;
}

export class InMemoryStoreRepository implements StoreRepository {
  private readonly stores = new Map<string, StoreRecord>();

  async create(input: {
    name: string;
    timezone: string;
    settings?: Partial<StoreSettings>;
  }): Promise<StoreRecord> {
    const now = new Date().toISOString();
    const record: StoreRecord = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      currency: DEFAULT_CURRENCY,
      timezone: input.timezone.trim(),
      status: "active",
      settings: normalizeStoreSettings({
        ...DEFAULT_STORE_SETTINGS,
        ...(input.settings ?? {}),
      }),
      createdAt: now,
      updatedAt: now,
    };
    this.stores.set(record.id, record);
    return { ...record, settings: { ...record.settings } };
  }

  async findById(id: string): Promise<StoreRecord | null> {
    const record = this.stores.get(id);
    return record ? { ...record, settings: { ...record.settings } } : null;
  }

  async update(
    id: string,
    patch: {
      name?: string;
      timezone?: string;
      settings?: Partial<StoreSettings>;
    },
  ): Promise<StoreRecord | null> {
    const existing = this.stores.get(id);
    if (!existing) {
      return null;
    }
    const nextSettings = patch.settings
      ? normalizeStoreSettings({ ...existing.settings, ...patch.settings })
      : existing.settings;

    const updated: StoreRecord = {
      ...existing,
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      timezone:
        patch.timezone !== undefined
          ? patch.timezone.trim()
          : existing.timezone,
      settings: nextSettings,
      updatedAt: new Date().toISOString(),
    };
    this.stores.set(id, updated);
    return { ...updated, settings: { ...updated.settings } };
  }
}
