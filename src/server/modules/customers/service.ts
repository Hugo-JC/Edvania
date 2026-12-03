import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import type {
  CustomerRecord,
  CustomerRepository,
  UpdateCustomerPatch,
} from "./types.ts";

export class CustomerService {
  constructor(
    private readonly repo: CustomerRepository,
    private readonly audit: AuditService,
  ) {}

  async listCustomers(
    actorUserId: string,
    storeId: string,
    filter?: { search?: string },
  ): Promise<CustomerRecord[]> {
    return this.repo.listByStore(actorUserId, storeId, filter);
  }

  async getCustomer(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<CustomerRecord> {
    const customer = await this.repo.findById(actorUserId, storeId, customerId);
    if (!customer) {
      throw new AppError(
        "Cliente não encontrado nesta loja.",
        404,
        "CUSTOMER_NOT_FOUND",
      );
    }
    return customer;
  }

  async createCustomer(
    actorUserId: string,
    storeId: string,
    input: {
      displayName: string;
      phoneE164: string | null;
      whatsappId: string | null;
      notes: string;
    },
  ): Promise<CustomerRecord> {
    const created = await this.repo.create(actorUserId, {
      storeId,
      displayName: input.displayName,
      phoneE164: input.phoneE164,
      whatsappId: input.whatsappId,
      notes: input.notes,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "customer.created",
      targetType: "customer",
      targetId: created.id,
      metadata: {
        hasPhone: created.phoneE164 !== null,
        hasWhatsappId: created.whatsappId !== null,
      },
    });

    return created;
  }

  async updateCustomer(
    actorUserId: string,
    storeId: string,
    customerId: string,
    patch: UpdateCustomerPatch,
  ): Promise<CustomerRecord> {
    const updated = await this.repo.update(actorUserId, {
      storeId,
      customerId,
      patch,
    });
    if (!updated) {
      throw new AppError(
        "Cliente não encontrado nesta loja.",
        404,
        "CUSTOMER_NOT_FOUND",
      );
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: "customer.updated",
      targetType: "customer",
      targetId: updated.id,
    });

    return updated;
  }

  async deleteCustomer(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<void> {
    const deleted = await this.repo.delete(actorUserId, storeId, customerId);
    if (!deleted) {
      throw new AppError(
        "Cliente não encontrado nesta loja.",
        404,
        "CUSTOMER_NOT_FOUND",
      );
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: "customer.deleted",
      targetType: "customer",
      targetId: customerId,
    });
  }
}
