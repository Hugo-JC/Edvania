import crypto from "node:crypto";
import { roundAoa } from "../../../shared/catalog-inventory-schemas.ts";
import {
  ALLOWED_ORDER_TRANSITIONS,
  type OrderStatus,
} from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type { InMemoryInventoryRepository } from "../inventory/repository.ts";
import type {
  CreateOrderPersistenceInput,
  OrderItemRecord,
  OrderRecord,
  OrderRepository,
} from "./types.ts";

function cloneOrder(record: OrderRecord): OrderRecord {
  return { ...record };
}

function cloneItems(items: OrderItemRecord[]): OrderItemRecord[] {
  return items.map((item) => ({ ...item }));
}

function ensureTransitionAllowed(current: OrderStatus, target: OrderStatus) {
  if (!ALLOWED_ORDER_TRANSITIONS[current].includes(target)) {
    throw new AppError(
      `Transição de estado inválida: "${current}" não pode passar para "${target}".`,
      409,
      "INVALID_ORDER_TRANSITION",
    );
  }
}

export class InMemoryOrderRepository implements OrderRepository {
  private readonly orders = new Map<string, OrderRecord>();
  private readonly orderItems = new Map<string, OrderItemRecord[]>();
  private readonly orderLocks = new Map<string, Promise<unknown>>();

  constructor(private readonly inventoryRepo: InMemoryInventoryRepository) {}

  private withOrderLock<T>(orderId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.orderLocks.get(orderId) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    this.orderLocks.set(orderId, settled);
    return run;
  }

  async listByStore(
    _actorUserId: string,
    storeId: string,
    filter?: { status?: OrderStatus; customerId?: string; search?: string },
  ): Promise<{
    orders: OrderRecord[];
    itemsByOrderId: Map<string, OrderItemRecord[]>;
  }> {
    const search = filter?.search?.trim().toLowerCase() ?? "";
    const filtered: OrderRecord[] = [];
    const itemsByOrderId = new Map<string, OrderItemRecord[]>();

    for (const order of this.orders.values()) {
      if (order.storeId !== storeId) continue;
      if (filter?.status && order.status !== filter.status) continue;
      if (filter?.customerId && order.customerId !== filter.customerId)
        continue;
      const items = this.orderItems.get(order.id) ?? [];

      if (search) {
        const matchesOrder =
          order.orderCode.toLowerCase().includes(search) ||
          order.notes.toLowerCase().includes(search) ||
          items.some((i) =>
            i.productNameSnapshot.toLowerCase().includes(search),
          );
        if (!matchesOrder) continue;
      }

      filtered.push(cloneOrder(order));
      itemsByOrderId.set(order.id, cloneItems(items));
    }

    filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { orders: filtered, itemsByOrderId };
  }

  async findById(
    _actorUserId: string,
    storeId: string,
    orderId: string,
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] } | null> {
    const order = this.orders.get(orderId);
    if (!order || order.storeId !== storeId) {
      return null;
    }
    return {
      order: cloneOrder(order),
      items: cloneItems(this.orderItems.get(order.id) ?? []),
    };
  }

  async createPendingOrder(
    actorUserId: string,
    input: CreateOrderPersistenceInput,
  ): Promise<{
    order: OrderRecord;
    items: OrderItemRecord[];
    idempotentReplay: boolean;
  }> {
    if (input.idempotencyKey) {
      for (const existing of this.orders.values()) {
        if (
          existing.storeId === input.storeId &&
          existing.idempotencyKey === input.idempotencyKey
        ) {
          const existingItems = this.orderItems.get(existing.id) ?? [];
          const sameCustomer = existing.customerId === input.customerId;
          const sameItems =
            existingItems.length === input.items.length &&
            input.items.every((reqItem) =>
              existingItems.some(
                (ei) =>
                  ei.variantId === reqItem.variantId &&
                  Math.abs(ei.quantity - reqItem.quantity) < 1e-6,
              ),
            );
          if (!sameCustomer || !sameItems) {
            throw new AppError(
              "Chave de idempotência já utilizada para outra encomenda.",
              409,
              "IDEMPOTENCY_CONFLICT",
            );
          }
          return {
            order: cloneOrder(existing),
            items: cloneItems(existingItems),
            idempotentReplay: true,
          };
        }
      }
    }

    const now = new Date().toISOString();
    const orderId = crypto.randomUUID();
    const order: OrderRecord = {
      id: orderId,
      storeId: input.storeId,
      customerId: input.customerId,
      orderCode: input.orderCode,
      status: "pending",
      paymentStatus: "unpaid",
      totalAoa: roundAoa(input.totalAoa),
      notes: input.notes.trim(),
      decisionReason: null,
      approvedByUserId: null,
      approvedAt: null,
      createdByUserId: actorUserId,
      completedAt: null,
      cancelledAt: null,
      idempotencyKey: input.idempotencyKey,
      createdAt: now,
      updatedAt: now,
    };

    const items: OrderItemRecord[] = input.items.map((item) => ({
      id: crypto.randomUUID(),
      storeId: input.storeId,
      orderId,
      variantId: item.variantId,
      quantity: item.quantity,
      unitPriceSnapshotAoa: roundAoa(item.unitPriceSnapshotAoa),
      subtotalAoa: roundAoa(item.subtotalAoa),
      productNameSnapshot: item.productNameSnapshot,
      variantLabelSnapshot: item.variantLabelSnapshot,
      unitSnapshot: item.unitSnapshot,
    }));

    this.orders.set(orderId, order);
    this.orderItems.set(orderId, items);

    return {
      order: cloneOrder(order),
      items: cloneItems(items),
      idempotentReplay: false,
    };
  }

  async approveOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string | null },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }> {
    return this.withOrderLock(input.orderId, async () => {
      const order = this.orders.get(input.orderId);
      if (!order || order.storeId !== input.storeId) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      ensureTransitionAllowed(order.status, "approved");

      const items = this.orderItems.get(order.id) ?? [];
      await this.inventoryRepo.reserveStockBatch(
        input.storeId,
        items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      );

      const now = new Date().toISOString();
      const updated: OrderRecord = {
        ...order,
        status: "approved",
        approvedByUserId: actorUserId,
        approvedAt: now,
        decisionReason: input.reason ?? order.decisionReason,
        updatedAt: now,
      };
      this.orders.set(order.id, updated);

      return {
        order: cloneOrder(updated),
        items: cloneItems(items),
      };
    });
  }

  async rejectOrderAtomic(
    _actorUserId: string,
    input: { storeId: string; orderId: string; reason: string },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }> {
    return this.withOrderLock(input.orderId, async () => {
      const order = this.orders.get(input.orderId);
      if (!order || order.storeId !== input.storeId) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      ensureTransitionAllowed(order.status, "rejected");

      const updated: OrderRecord = {
        ...order,
        status: "rejected",
        decisionReason: input.reason.trim(),
        updatedAt: new Date().toISOString(),
      };
      this.orders.set(order.id, updated);

      return {
        order: cloneOrder(updated),
        items: cloneItems(this.orderItems.get(order.id) ?? []),
      };
    });
  }

  async completeOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string | null },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }> {
    return this.withOrderLock(input.orderId, async () => {
      const order = this.orders.get(input.orderId);
      if (!order || order.storeId !== input.storeId) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      ensureTransitionAllowed(order.status, "completed");

      const items = this.orderItems.get(order.id) ?? [];
      await this.inventoryRepo.commitSaleBatch(
        actorUserId,
        input.storeId,
        order.id,
        order.orderCode,
        items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
      );

      const now = new Date().toISOString();
      const updated: OrderRecord = {
        ...order,
        status: "completed",
        completedAt: now,
        decisionReason: input.reason ?? order.decisionReason,
        updatedAt: now,
      };
      this.orders.set(order.id, updated);

      return {
        order: cloneOrder(updated),
        items: cloneItems(items),
      };
    });
  }

  async cancelOrderAtomic(
    _actorUserId: string,
    input: { storeId: string; orderId: string; reason: string },
  ): Promise<{
    order: OrderRecord;
    items: OrderItemRecord[];
    releasedReservation: boolean;
  }> {
    return this.withOrderLock(input.orderId, async () => {
      const order = this.orders.get(input.orderId);
      if (!order || order.storeId !== input.storeId) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      ensureTransitionAllowed(order.status, "cancelled");

      const items = this.orderItems.get(order.id) ?? [];
      const wasApproved = order.status === "approved";
      if (wasApproved) {
        await this.inventoryRepo.releaseReservedStockBatch(
          input.storeId,
          items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
        );
      }

      const now = new Date().toISOString();
      const updated: OrderRecord = {
        ...order,
        status: "cancelled",
        cancelledAt: now,
        decisionReason: input.reason.trim(),
        updatedAt: now,
      };
      this.orders.set(order.id, updated);

      return {
        order: cloneOrder(updated),
        items: cloneItems(items),
        releasedReservation: wasApproved,
      };
    });
  }

  async markPaymentPendingReview(
    _actorUserId: string,
    storeId: string,
    orderId: string,
  ): Promise<boolean> {
    return this.withOrderLock(orderId, async () => {
      const order = this.orders.get(orderId);
      if (!order || order.storeId !== storeId) {
        return false;
      }
      if (order.paymentStatus !== "unpaid") {
        return false;
      }
      this.orders.set(order.id, {
        ...order,
        paymentStatus: "pending_review",
        updatedAt: new Date().toISOString(),
      });
      return true;
    });
  }
}
