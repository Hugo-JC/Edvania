import type {
  OrderStatus,
  PaymentStatus,
  ProductUnit,
} from "../../../shared/constants.ts";

export interface OrderItemRecord {
  id: string;
  storeId: string;
  orderId: string;
  variantId: string;
  quantity: number;
  unitPriceSnapshotAoa: number;
  subtotalAoa: number;
  productNameSnapshot: string;
  variantLabelSnapshot: string;
  unitSnapshot: ProductUnit;
}

export interface OrderRecord {
  id: string;
  storeId: string;
  customerId: string | null;
  orderCode: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  totalAoa: number;
  notes: string;
  decisionReason: string | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  createdByUserId: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  idempotencyKey: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderView extends OrderRecord {
  customerName: string | null;
  customerPhone: string | null;
  createdByDisplayName: string | null;
  approvedByDisplayName: string | null;
  items: OrderItemRecord[];
}

export interface OrderStockWarning {
  variantId: string;
  productName: string;
  variantLabel: string;
  unit: ProductUnit;
  requestedQuantity: number;
  availableQuantity: number;
}

export interface CreateOrderItemDraft {
  variantId: string;
  quantity: number;
  unitPriceSnapshotAoa: number;
  subtotalAoa: number;
  productNameSnapshot: string;
  variantLabelSnapshot: string;
  unitSnapshot: ProductUnit;
}

export interface CreateOrderPersistenceInput {
  storeId: string;
  customerId: string | null;
  orderCode: string;
  totalAoa: number;
  notes: string;
  idempotencyKey: string | null;
  createdByUserId: string;
  items: CreateOrderItemDraft[];
}

export interface OrderRepository {
  listByStore(
    actorUserId: string,
    storeId: string,
    filter?: { status?: OrderStatus; customerId?: string; search?: string },
  ): Promise<{
    orders: OrderRecord[];
    itemsByOrderId: Map<string, OrderItemRecord[]>;
  }>;
  findById(
    actorUserId: string,
    storeId: string,
    orderId: string,
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] } | null>;
  createPendingOrder(
    actorUserId: string,
    input: CreateOrderPersistenceInput,
  ): Promise<{
    order: OrderRecord;
    items: OrderItemRecord[];
    idempotentReplay: boolean;
  }>;
  approveOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string | null },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }>;
  rejectOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }>;
  completeOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string | null },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }>;
  cancelOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string },
  ): Promise<{
    order: OrderRecord;
    items: OrderItemRecord[];
    releasedReservation: boolean;
  }>;
  markPaymentPendingReview(
    actorUserId: string,
    storeId: string,
    orderId: string,
  ): Promise<boolean>;
}
