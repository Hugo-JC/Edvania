import crypto from "node:crypto";
import {
  hasValidUnitPrecision,
  roundAoa,
  roundQuantity,
} from "../../../shared/catalog-inventory-schemas.ts";
import {
  isDiscreteProductUnit,
  type OrderStatus,
} from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import type { CatalogRepository } from "../catalog/types.ts";
import type { CustomerRepository } from "../customers/types.ts";
import type { IdentityRepository } from "../identity/repository.ts";
import type { InventoryRepository } from "../inventory/types.ts";
import type {
  CreateOrderItemDraft,
  OrderItemRecord,
  OrderRecord,
  OrderRepository,
  OrderStockWarning,
  OrderView,
} from "./types.ts";

export class OrderService {
  constructor(
    private readonly orderRepo: OrderRepository,
    private readonly customerRepo: CustomerRepository,
    private readonly catalogRepo: CatalogRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly identityRepo: IdentityRepository,
    private readonly audit: AuditService,
  ) {}

  async listOrders(
    actorUserId: string,
    storeId: string,
    filter?: { status?: OrderStatus; customerId?: string; search?: string },
  ): Promise<OrderView[]> {
    const [{ orders, itemsByOrderId }, customers] = await Promise.all([
      this.orderRepo.listByStore(actorUserId, storeId, filter),
      this.customerRepo.listByStore(actorUserId, storeId),
    ]);

    const customerMap = new Map(customers.map((c) => [c.id, c]));
    const userNames = await this.loadUserDisplayNames(orders);

    return orders.map((order) =>
      this.toOrderView(
        order,
        itemsByOrderId.get(order.id) ?? [],
        order.customerId ? (customerMap.get(order.customerId) ?? null) : null,
        userNames,
      ),
    );
  }

  async getOrder(
    actorUserId: string,
    storeId: string,
    orderId: string,
  ): Promise<OrderView> {
    const found = await this.orderRepo.findById(actorUserId, storeId, orderId);
    if (!found) {
      throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
    }

    const customer = found.order.customerId
      ? await this.customerRepo.findById(
          actorUserId,
          storeId,
          found.order.customerId,
        )
      : null;
    const userNames = await this.loadUserDisplayNames([found.order]);

    return this.toOrderView(found.order, found.items, customer, userNames);
  }

  async createPendingOrder(
    actorUserId: string,
    storeId: string,
    input: {
      customerId?: string | null;
      items: Array<{ variantId: string; quantity: number }>;
      notes?: string;
      idempotencyKey?: string;
    },
  ): Promise<{
    order: OrderView;
    stockWarnings: OrderStockWarning[];
    idempotentReplay: boolean;
  }> {
    let customer = null;
    if (input.customerId) {
      customer = await this.customerRepo.findById(
        actorUserId,
        storeId,
        input.customerId,
      );
      if (!customer) {
        throw new AppError(
          "Cliente selecionado não encontrado nesta loja.",
          404,
          "CUSTOMER_NOT_FOUND",
        );
      }
    }

    const [products, variants, balances] = await Promise.all([
      this.catalogRepo.listProducts(actorUserId, storeId),
      this.catalogRepo.listVariantsByStore(actorUserId, storeId),
      this.inventoryRepo.listBalances(actorUserId, storeId),
    ]);

    const productMap = new Map(products.map((p) => [p.id, p]));
    const variantMap = new Map(variants.map((v) => [v.id, v]));
    const balanceMap = new Map(balances.map((b) => [b.variantId, b]));

    const drafts: CreateOrderItemDraft[] = [];
    const stockWarnings: OrderStockWarning[] = [];
    let totalAoa = 0;

    for (const item of input.items) {
      const variant = variantMap.get(item.variantId);
      if (!variant) {
        throw new AppError(
          "Uma das variantes selecionadas não pertence a esta loja.",
          404,
          "VARIANT_NOT_FOUND",
        );
      }
      const product = productMap.get(variant.productId);
      if (!product) {
        throw new AppError(
          `Produto associado à variante "${variant.label}" não encontrado.`,
          404,
          "PRODUCT_NOT_FOUND",
        );
      }
      if (product.status !== "active" || !variant.isActive) {
        throw new AppError(
          `A variante "${variant.label}" (${product.name}) não está ativa para venda.`,
          409,
          "VARIANT_NOT_SELLABLE",
        );
      }

      if (!hasValidUnitPrecision(item.quantity, variant.unit)) {
        throw new AppError(
          isDiscreteProductUnit(variant.unit)
            ? `A unidade "${variant.unit}" de "${product.name}" aceita apenas quantidades inteiras.`
            : `A unidade "${variant.unit}" de "${product.name}" aceita no máximo 3 casas decimais.`,
          400,
          "VALIDATION_ERROR",
        );
      }

      const quantity = roundQuantity(item.quantity);
      const unitPriceSnapshotAoa = roundAoa(variant.priceAoa);
      const subtotalAoa = roundAoa(quantity * unitPriceSnapshotAoa);
      totalAoa = roundAoa(totalAoa + subtotalAoa);

      const bal = balanceMap.get(variant.id);
      const availableQuantity = roundQuantity(
        (bal?.quantityOnHand ?? 0) - (bal?.quantityReserved ?? 0),
      );
      if (availableQuantity < quantity) {
        stockWarnings.push({
          variantId: variant.id,
          productName: product.name,
          variantLabel: variant.label,
          unit: variant.unit,
          requestedQuantity: quantity,
          availableQuantity,
        });
      }

      drafts.push({
        variantId: variant.id,
        quantity,
        unitPriceSnapshotAoa,
        subtotalAoa,
        productNameSnapshot: product.name,
        variantLabelSnapshot: variant.label,
        unitSnapshot: variant.unit,
      });
    }

    const orderCode = `ENC-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const created = await this.orderRepo.createPendingOrder(actorUserId, {
      storeId,
      customerId: customer?.id ?? null,
      orderCode,
      totalAoa,
      notes: input.notes ?? "",
      idempotencyKey: input.idempotencyKey?.trim() ?? null,
      createdByUserId: actorUserId,
      items: drafts,
    });

    if (!created.idempotentReplay) {
      await this.audit.record({
        actorUserId,
        storeId,
        action: "order.created",
        targetType: "order",
        targetId: created.order.id,
        metadata: {
          orderCode: created.order.orderCode,
          totalAoa: created.order.totalAoa,
          itemCount: created.items.length,
          hasCustomer: created.order.customerId !== null,
        },
      });
    }

    const userNames = await this.loadUserDisplayNames([created.order]);
    return {
      order: this.toOrderView(
        created.order,
        created.items,
        customer,
        userNames,
      ),
      stockWarnings,
      idempotentReplay: created.idempotentReplay,
    };
  }

  async approveOrder(
    actorUserId: string,
    storeId: string,
    orderId: string,
    reason?: string,
  ): Promise<OrderView> {
    const result = await this.orderRepo.approveOrderAtomic(actorUserId, {
      storeId,
      orderId,
      reason: reason?.trim() || null,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "order.approved",
      targetType: "order",
      targetId: result.order.id,
      metadata: {
        orderCode: result.order.orderCode,
        totalAoa: result.order.totalAoa,
      },
    });

    return this.enrichOrderView(
      actorUserId,
      storeId,
      result.order,
      result.items,
    );
  }

  async rejectOrder(
    actorUserId: string,
    storeId: string,
    orderId: string,
    reason: string,
  ): Promise<OrderView> {
    const result = await this.orderRepo.rejectOrderAtomic(actorUserId, {
      storeId,
      orderId,
      reason,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "order.rejected",
      targetType: "order",
      targetId: result.order.id,
      metadata: {
        orderCode: result.order.orderCode,
        reason: reason.trim(),
      },
    });

    return this.enrichOrderView(
      actorUserId,
      storeId,
      result.order,
      result.items,
    );
  }

  async completeOrder(
    actorUserId: string,
    storeId: string,
    orderId: string,
    reason?: string,
  ): Promise<OrderView> {
    const result = await this.orderRepo.completeOrderAtomic(actorUserId, {
      storeId,
      orderId,
      reason: reason?.trim() || null,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "order.completed",
      targetType: "order",
      targetId: result.order.id,
      metadata: {
        orderCode: result.order.orderCode,
        totalAoa: result.order.totalAoa,
        itemCount: result.items.length,
      },
    });

    return this.enrichOrderView(
      actorUserId,
      storeId,
      result.order,
      result.items,
    );
  }

  async cancelOrder(
    actorUserId: string,
    storeId: string,
    orderId: string,
    reason: string,
  ): Promise<OrderView> {
    const result = await this.orderRepo.cancelOrderAtomic(actorUserId, {
      storeId,
      orderId,
      reason,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "order.cancelled",
      targetType: "order",
      targetId: result.order.id,
      metadata: {
        orderCode: result.order.orderCode,
        releasedReservation: result.releasedReservation,
        reason: reason.trim(),
      },
    });

    return this.enrichOrderView(
      actorUserId,
      storeId,
      result.order,
      result.items,
    );
  }

  private async enrichOrderView(
    actorUserId: string,
    storeId: string,
    order: OrderRecord,
    items: OrderItemRecord[],
  ): Promise<OrderView> {
    const [customer, userNames] = await Promise.all([
      order.customerId
        ? this.customerRepo.findById(actorUserId, storeId, order.customerId)
        : Promise.resolve(null),
      this.loadUserDisplayNames([order]),
    ]);
    return this.toOrderView(order, items, customer, userNames);
  }

  private async loadUserDisplayNames(
    orders: OrderRecord[],
  ): Promise<Map<string, string>> {
    const userIds = new Set<string>();
    for (const order of orders) {
      if (order.createdByUserId) userIds.add(order.createdByUserId);
      if (order.approvedByUserId) userIds.add(order.approvedByUserId);
    }

    const map = new Map<string, string>();
    await Promise.all(
      Array.from(userIds).map(async (userId) => {
        const user = await this.identityRepo.findUserById(userId);
        if (user) {
          map.set(userId, user.displayName);
        }
      }),
    );
    return map;
  }

  private toOrderView(
    order: OrderRecord,
    items: OrderItemRecord[],
    customer: { displayName: string; phoneE164: string | null } | null,
    userNames: Map<string, string>,
  ): OrderView {
    return {
      ...order,
      customerName: customer?.displayName ?? null,
      customerPhone: customer?.phoneE164 ?? null,
      createdByDisplayName: order.createdByUserId
        ? (userNames.get(order.createdByUserId) ?? null)
        : null,
      approvedByDisplayName: order.approvedByUserId
        ? (userNames.get(order.approvedByUserId) ?? null)
        : null,
      items,
    };
  }
}
