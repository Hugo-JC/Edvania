import crypto from "node:crypto";
import { AppError } from "../../app.ts";
import type {
  CreateCustomerInput,
  CustomerRecord,
  CustomerRepository,
  UpdateCustomerPatch,
} from "../../modules/customers/types.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface CustomerRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  display_name: string;
  phone_e164: string | null;
  whatsapp_id: string | null;
  notes: string;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapCustomer(row: CustomerRow): CustomerRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    displayName: row.display_name,
    phoneE164: row.phone_e164,
    whatsappId: row.whatsapp_id,
    notes: row.notes,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapCustomerUniqueError(err: unknown): never {
  const pgErr = err as { code?: string; constraint?: string; message?: string };
  if (pgErr?.code === "23505") {
    const info = `${pgErr.constraint ?? ""} ${pgErr.message ?? ""}`;
    if (info.includes("uq_customers_store_phone")) {
      throw new AppError(
        "Já existe um cliente com este número de telefone nesta loja.",
        409,
        "DUPLICATE_CUSTOMER_PHONE",
      );
    }
    if (info.includes("uq_customers_store_whatsapp")) {
      throw new AppError(
        "Já existe um cliente com este identificador WhatsApp nesta loja.",
        409,
        "DUPLICATE_CUSTOMER_WHATSAPP",
      );
    }
  }
  throw err;
}

export class PgCustomerRepository implements CustomerRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async listByStore(
    actorUserId: string,
    storeId: string,
    filter?: { search?: string },
  ): Promise<CustomerRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const clauses: string[] = ["store_id = $1"];
      const params: unknown[] = [storeId];

      if (filter?.search && filter.search.trim().length > 0) {
        params.push(`%${filter.search.trim().toLowerCase()}%`);
        const idx = params.length;
        clauses.push(
          `(lower(display_name) LIKE $${idx} OR lower(COALESCE(phone_e164, '')) LIKE $${idx} OR lower(COALESCE(whatsapp_id, '')) LIKE $${idx})`,
        );
      }

      const res = await tx.query<CustomerRow>(
        `SELECT id, store_id, display_name, phone_e164, whatsapp_id, notes, created_at, updated_at
         FROM public.customers
         WHERE ${clauses.join(" AND ")}
         ORDER BY lower(display_name) ASC`,
        params,
      );
      return res.rows.map(mapCustomer);
    });
  }

  async findById(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<CustomerRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const res = await tx.query<CustomerRow>(
        `SELECT id, store_id, display_name, phone_e164, whatsapp_id, notes, created_at, updated_at
         FROM public.customers
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [storeId, customerId],
      );
      return res.rows[0] ? mapCustomer(res.rows[0]) : null;
    });
  }

  async create(
    actorUserId: string,
    input: CreateCustomerInput,
  ): Promise<CustomerRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      try {
        const res = await tx.query<CustomerRow>(
          `INSERT INTO public.customers (id, store_id, display_name, phone_e164, whatsapp_id, notes)
           VALUES ($1, $2, $3, $4, $5, $6)
           RETURNING id, store_id, display_name, phone_e164, whatsapp_id, notes, created_at, updated_at`,
          [
            crypto.randomUUID(),
            input.storeId,
            input.displayName.trim(),
            input.phoneE164,
            input.whatsappId,
            input.notes.trim(),
          ],
        );
        return mapCustomer(res.rows[0]);
      } catch (err) {
        mapCustomerUniqueError(err);
      }
    });
  }

  async update(
    actorUserId: string,
    input: {
      storeId: string;
      customerId: string;
      patch: UpdateCustomerPatch;
    },
  ): Promise<CustomerRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const existingRes = await tx.query<CustomerRow>(
        `SELECT id, store_id, display_name, phone_e164, whatsapp_id, notes, created_at, updated_at
         FROM public.customers
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [input.storeId, input.customerId],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return null;
      }

      try {
        const res = await tx.query<CustomerRow>(
          `UPDATE public.customers
           SET display_name = $3,
               phone_e164 = $4,
               whatsapp_id = $5,
               notes = $6,
               updated_at = now()
           WHERE store_id = $1 AND id = $2
           RETURNING id, store_id, display_name, phone_e164, whatsapp_id, notes, created_at, updated_at`,
          [
            input.storeId,
            input.customerId,
            input.patch.displayName !== undefined
              ? input.patch.displayName.trim()
              : existing.display_name,
            input.patch.phoneE164 !== undefined
              ? input.patch.phoneE164
              : existing.phone_e164,
            input.patch.whatsappId !== undefined
              ? input.patch.whatsappId
              : existing.whatsapp_id,
            input.patch.notes !== undefined
              ? input.patch.notes.trim()
              : existing.notes,
          ],
        );
        return res.rows[0] ? mapCustomer(res.rows[0]) : null;
      } catch (err) {
        mapCustomerUniqueError(err);
      }
    });
  }

  async delete(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<boolean> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `DELETE FROM public.customers
         WHERE store_id = $1 AND id = $2
         RETURNING id`,
        [storeId, customerId],
      );
      return res.rows.length > 0;
    });
  }
}
