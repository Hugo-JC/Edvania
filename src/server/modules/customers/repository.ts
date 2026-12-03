import crypto from "node:crypto";
import { AppError } from "../../app.ts";
import type {
  CreateCustomerInput,
  CustomerRecord,
  CustomerRepository,
  UpdateCustomerPatch,
} from "./types.ts";

export class InMemoryCustomerRepository implements CustomerRepository {
  private readonly customers = new Map<string, CustomerRecord>();

  async listByStore(
    _actorUserId: string,
    storeId: string,
    filter?: { search?: string },
  ): Promise<CustomerRecord[]> {
    const search = filter?.search?.trim().toLowerCase() ?? "";
    const result: CustomerRecord[] = [];

    for (const customer of this.customers.values()) {
      if (customer.storeId !== storeId) continue;
      if (search) {
        const matches =
          customer.displayName.toLowerCase().includes(search) ||
          (customer.phoneE164?.toLowerCase().includes(search) ?? false) ||
          (customer.whatsappId?.toLowerCase().includes(search) ?? false);
        if (!matches) continue;
      }
      result.push({ ...customer });
    }

    return result.sort((a, b) =>
      a.displayName.localeCompare(b.displayName, "pt"),
    );
  }

  async findById(
    _actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<CustomerRecord | null> {
    const customer = this.customers.get(customerId);
    if (!customer || customer.storeId !== storeId) {
      return null;
    }
    return { ...customer };
  }

  async create(
    _actorUserId: string,
    input: CreateCustomerInput,
  ): Promise<CustomerRecord> {
    this.ensureUniqueIdentifiers(
      input.storeId,
      input.phoneE164,
      input.whatsappId,
    );

    const now = new Date().toISOString();
    const record: CustomerRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      displayName: input.displayName.trim(),
      phoneE164: input.phoneE164,
      whatsappId: input.whatsappId,
      notes: input.notes.trim(),
      createdAt: now,
      updatedAt: now,
    };
    this.customers.set(record.id, record);
    return { ...record };
  }

  async update(
    _actorUserId: string,
    input: {
      storeId: string;
      customerId: string;
      patch: UpdateCustomerPatch;
    },
  ): Promise<CustomerRecord | null> {
    const existing = this.customers.get(input.customerId);
    if (!existing || existing.storeId !== input.storeId) {
      return null;
    }

    const nextPhone =
      input.patch.phoneE164 !== undefined
        ? input.patch.phoneE164
        : existing.phoneE164;
    const nextWhatsapp =
      input.patch.whatsappId !== undefined
        ? input.patch.whatsappId
        : existing.whatsappId;

    this.ensureUniqueIdentifiers(
      input.storeId,
      nextPhone,
      nextWhatsapp,
      existing.id,
    );

    const updated: CustomerRecord = {
      ...existing,
      displayName:
        input.patch.displayName !== undefined
          ? input.patch.displayName.trim()
          : existing.displayName,
      phoneE164: nextPhone,
      whatsappId: nextWhatsapp,
      notes:
        input.patch.notes !== undefined
          ? input.patch.notes.trim()
          : existing.notes,
      updatedAt: new Date().toISOString(),
    };
    this.customers.set(updated.id, updated);
    return { ...updated };
  }

  async delete(
    _actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<boolean> {
    const existing = this.customers.get(customerId);
    if (!existing || existing.storeId !== storeId) {
      return false;
    }
    this.customers.delete(customerId);
    return true;
  }

  private ensureUniqueIdentifiers(
    storeId: string,
    phoneE164: string | null,
    whatsappId: string | null,
    excludeCustomerId?: string,
  ): void {
    for (const existing of this.customers.values()) {
      if (existing.storeId !== storeId || existing.id === excludeCustomerId) {
        continue;
      }
      if (phoneE164 && existing.phoneE164 === phoneE164) {
        throw new AppError(
          "Já existe um cliente com este número de telefone nesta loja.",
          409,
          "DUPLICATE_CUSTOMER_PHONE",
        );
      }
      if (whatsappId && existing.whatsappId === whatsappId) {
        throw new AppError(
          "Já existe um cliente com este identificador WhatsApp nesta loja.",
          409,
          "DUPLICATE_CUSTOMER_WHATSAPP",
        );
      }
    }
  }
}
