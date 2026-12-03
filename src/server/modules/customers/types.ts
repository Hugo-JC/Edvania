export interface CustomerRecord {
  id: string;
  storeId: string;
  displayName: string;
  phoneE164: string | null;
  whatsappId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomerInput {
  storeId: string;
  displayName: string;
  phoneE164: string | null;
  whatsappId: string | null;
  notes: string;
}

export interface UpdateCustomerPatch {
  displayName?: string;
  phoneE164?: string | null;
  whatsappId?: string | null;
  notes?: string;
}

export interface CustomerRepository {
  listByStore(
    actorUserId: string,
    storeId: string,
    filter?: { search?: string },
  ): Promise<CustomerRecord[]>;
  findById(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<CustomerRecord | null>;
  create(
    actorUserId: string,
    input: CreateCustomerInput,
  ): Promise<CustomerRecord>;
  update(
    actorUserId: string,
    input: {
      storeId: string;
      customerId: string;
      patch: UpdateCustomerPatch;
    },
  ): Promise<CustomerRecord | null>;
  delete(
    actorUserId: string,
    storeId: string,
    customerId: string,
  ): Promise<boolean>;
}
