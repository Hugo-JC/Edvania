import crypto from "node:crypto";
import {
  roundAoa,
  roundQuantity,
} from "../../../shared/catalog-inventory-schemas.ts";
import {
  ALLOWED_ORDER_TRANSITIONS,
  type OrderStatus,
  type PaymentStatus,
  type ProductUnit,
} from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type {
  CreateOrderPersistenceInput,
  OrderItemRecord,
  OrderRecord,
  OrderRepository,
} from "../../modules/orders/types.ts";
import type { DatabaseHandle, SqlClient } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface OrderRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  customer_id: string | null;
  order_code: string | null;
  status: OrderStatus;
  payment_status: PaymentStatus;
  total_aoa: string | number;
  notes: string;
  decision_reason: string | null;
  approved_by_user_id: string | null;
  approved_at: Date | string | null;
  created_by_user_id: string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  idempotency_key: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface OrderItemRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  order_id: string;
  variant_id: string;
  quantity: string | number;
  unit_price_snapshot_aoa: string | number;
  subtotal_aoa: string | number;
  product_name_snapshot: string;
  variant_label_snapshot: string;
  unit_snapshot: ProductUnit;
}

interface BalanceRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  variant_id: string;
  quantity_on_hand: string | number;
  quantity_reserved: string | number;
}

function mapOrder(row: OrderRow): OrderRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    customerId: row.customer_id,
    orderCode: row.order_code ?? `ENC-${row.id.slice(0, 6).toUpperCase()}`,
    status: row.status,
    paymentStatus: row.payment_status,
    totalAoa: roundAoa(Number(row.total_aoa)),
    notes: row.notes ?? "",
    decisionReason: row.decision_reason,
    approvedByUserId: row.approved_by_user_id,
    approvedAt: row.approved_at ? toIsoString(row.approved_at) : null,
    createdByUserId: row.created_by_user_id,
    completedAt: row.completed_at ? toIsoString(row.completed_at) : null,
    cancelledAt: row.cancelled_at ? toIsoString(row.cancelled_at) : null,
    idempotencyKey: row.idempotency_key,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapOrderItem(row: OrderItemRow): OrderItemRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    orderId: row.order_id,
    variantId: row.variant_id,
    quantity: roundQuantity(Number(row.quantity)),
    unitPriceSnapshotAoa: roundAoa(Number(row.unit_price_snapshot_aoa)),
    subtotalAoa: roundAoa(Number(row.subtotal_aoa)),
    productNameSnapshot: row.product_name_snapshot,
    variantLabelSnapshot: row.variant_label_snapshot,
    unitSnapshot: row.unit_snapshot,
  };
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

const ORDER_SELECT_COLUMNS = `
  id, store_id, customer_id, order_code, status, payment_status,
  total_aoa, notes, decision_reason, approved_by_user_id, approved_at,
  created_by_user_id, completed_at, cancelled_at, idempotency_key,
  created_at, updated_at
`;

const ORDER_ITEM_SELECT_COLUMNS = `
  id, store_id, order_id, variant_id, quantity, unit_price_snapshot_aoa,
  subtotal_aoa, product_name_snapshot, variant_label_snapshot, unit_snapshot
`;

async function fetchOrderItems(
  tx: SqlClient,
  storeId: string,
  orderId: string,
): Promise<OrderItemRecord[]> {
  const res = await tx.query<OrderItemRow>(
    `SELECT ${ORDER_ITEM_SELECT_COLUMNS}
     FROM public.order_items
     WHERE store_id = $1 AND order_id = $2
     ORDER BY variant_id ASC`,
    [storeId, orderId],
  );
  return res.rows.map(mapOrderItem);
}

async function lockBalancesForItems(
  tx: SqlClient,
  storeId: string,
  items: OrderItemRecord[],
): Promise<Map<string, { onHand: number; reserved: number }>> {
  const variantIds = Array.from(new Set(items.map((i) => i.variantId))).sort();
  for (const variantId of variantIds) {
    await tx.query(
      `INSERT INTO public.inventory_balances (id, store_id, variant_id, quantity_on_hand, quantity_reserved)
       VALUES ($1, $2, $3, 0, 0)
       ON CONFLICT (store_id, variant_id) DO NOTHING`,
      [crypto.randomUUID(), storeId, variantId],
    );
  }

  const res = await tx.query<BalanceRow>(
    `SELECT id, store_id, variant_id, quantity_on_hand, quantity_reserved
     FROM public.inventory_balances
     WHERE store_id = $1 AND variant_id = ANY($2::uuid[])
     ORDER BY variant_id ASC
     FOR UPDATE`,
    [storeId, variantIds],
  );

  const map = new Map<string, { onHand: number; reserved: number }>();
  for (const row of res.rows) {
    map.set(row.variant_id, {
      onHand: roundQuantity(Number(row.quantity_on_hand)),
      reserved: roundQuantity(Number(row.quantity_reserved)),
    });
  }
  return map;
}

export class PgOrderRepository implements OrderRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async listByStore(
    actorUserId: string,
    storeId: string,
    filter?: { status?: OrderStatus; customerId?: string; search?: string },
  ): Promise<{
    orders: OrderRecord[];
    itemsByOrderId: Map<string, OrderItemRecord[]>;
  }> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const clauses: string[] = ["store_id = $1"];
      const params: unknown[] = [storeId];

      if (filter?.status) {
        params.push(filter.status);
        clauses.push(`status = $${params.length}::public.order_status`);
      }
      if (filter?.customerId) {
        params.push(filter.customerId);
        clauses.push(`customer_id = $${params.length}`);
      }
      if (filter?.search && filter.search.trim().length > 0) {
        params.push(`%${filter.search.trim().toLowerCase()}%`);
        const idx = params.length;
        clauses.push(`(
          lower(COALESCE(order_code, '')) LIKE $${idx}
          OR lower(notes) LIKE $${idx}
          OR EXISTS (
            SELECT 1
            FROM public.order_items oi
            WHERE oi.order_id = public.orders.id
              AND oi.store_id = public.orders.store_id
              AND lower(oi.product_name_snapshot) LIKE $${idx}
          )
        )`);
      }

      const ordersRes = await tx.query<OrderRow>(
        `SELECT ${ORDER_SELECT_COLUMNS}
         FROM public.orders
         WHERE ${clauses.join(" AND ")}
         ORDER BY created_at DESC`,
        params,
      );
      const orders = ordersRes.rows.map(mapOrder);
      const itemsByOrderId = new Map<string, OrderItemRecord[]>();

      if (orders.length > 0) {
        const orderIds = orders.map((o) => o.id);
        const itemsRes = await tx.query<OrderItemRow>(
          `SELECT ${ORDER_ITEM_SELECT_COLUMNS}
           FROM public.order_items
           WHERE store_id = $1 AND order_id = ANY($2::uuid[])
           ORDER BY variant_id ASC`,
          [storeId, orderIds],
        );
        for (const row of itemsRes.rows) {
          const mapped = mapOrderItem(row);
          const list = itemsByOrderId.get(mapped.orderId) ?? [];
          list.push(mapped);
          itemsByOrderId.set(mapped.orderId, list);
        }
      }

      return { orders, itemsByOrderId };
    });
  }

  async findById(
    actorUserId: string,
    storeId: string,
    orderId: string,
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] } | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const res = await tx.query<OrderRow>(
        `SELECT ${ORDER_SELECT_COLUMNS}
         FROM public.orders
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [storeId, orderId],
      );
      if (!res.rows[0]) {
        return null;
      }
      const order = mapOrder(res.rows[0]);
      const items = await fetchOrderItems(tx, storeId, order.id);
      return { order, items };
    });
  }

  async createPendingOrder(
    actorUserId: string,
    input: CreateOrderPersistenceInput,
  ): Promise<{
    order: OrderRecord;
    items: OrderItemRecord[];
    idempotentReplay: boolean;
  }> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      if (input.idempotencyKey) {
        const existingRes = await tx.query<OrderRow>(
          `SELECT ${ORDER_SELECT_COLUMNS}
           FROM public.orders
           WHERE store_id = $1 AND idempotency_key = $2
           LIMIT 1`,
          [input.storeId, input.idempotencyKey],
        );
        if (existingRes.rows[0]) {
          const existing = mapOrder(existingRes.rows[0]);
          const existingItems = await fetchOrderItems(
            tx,
            input.storeId,
            existing.id,
          );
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
            order: existing,
            items: existingItems,
            idempotentReplay: true,
          };
        }
      }

      const orderId = crypto.randomUUID();
      const orderRes = await tx.query<OrderRow>(
        `INSERT INTO public.orders (
           id, store_id, customer_id, order_code, status, payment_status,
           total_aoa, notes, created_by_user_id, idempotency_key
         )
         VALUES ($1, $2, $3, $4, 'pending', 'unpaid', $5, $6, $7, $8)
         RETURNING ${ORDER_SELECT_COLUMNS}`,
        [
          orderId,
          input.storeId,
          input.customerId,
          input.orderCode,
          roundAoa(input.totalAoa),
          input.notes.trim(),
          actorUserId,
          input.idempotencyKey,
        ],
      );

      const items: OrderItemRecord[] = [];
      for (const item of input.items) {
        const itemRes = await tx.query<OrderItemRow>(
          `INSERT INTO public.order_items (
             id, store_id, order_id, variant_id, quantity,
             unit_price_snapshot_aoa, subtotal_aoa,
             product_name_snapshot, variant_label_snapshot, unit_snapshot
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING ${ORDER_ITEM_SELECT_COLUMNS}`,
          [
            crypto.randomUUID(),
            input.storeId,
            orderId,
            item.variantId,
            roundQuantity(item.quantity),
            roundAoa(item.unitPriceSnapshotAoa),
            roundAoa(item.subtotalAoa),
            item.productNameSnapshot,
            item.variantLabelSnapshot,
            item.unitSnapshot,
          ],
        );
        items.push(mapOrderItem(itemRes.rows[0]));
      }

      return {
        order: mapOrder(orderRes.rows[0]),
        items,
        idempotentReplay: false,
      };
    });
  }

  async approveOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string | null },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT ${ORDER_SELECT_COLUMNS}
         FROM public.orders
         WHERE store_id = $1 AND id = $2
         FOR UPDATE`,
        [input.storeId, input.orderId],
      );
      if (!orderRes.rows[0]) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      const order = mapOrder(orderRes.rows[0]);
      ensureTransitionAllowed(order.status, "approved");

      const items = await fetchOrderItems(tx, input.storeId, order.id);
      const balances = await lockBalancesForItems(tx, input.storeId, items);

      for (const item of items) {
        const bal = balances.get(item.variantId) ?? { onHand: 0, reserved: 0 };
        const available = roundQuantity(bal.onHand - bal.reserved);
        if (available < item.quantity) {
          throw new AppError(
            `Stock disponível insuficiente para "${item.productNameSnapshot}" (${item.variantLabelSnapshot}): disponível ${available} ${item.unitSnapshot}, pedido ${item.quantity} ${item.unitSnapshot}.`,
            409,
            "INSUFFICIENT_AVAILABLE_STOCK",
          );
        }
      }

      for (const item of items) {
        const bal = balances.get(item.variantId) ?? { onHand: 0, reserved: 0 };
        const nextReserved = roundQuantity(bal.reserved + item.quantity);
        await tx.query(
          `UPDATE public.inventory_balances
           SET quantity_reserved = $3, updated_at = now()
           WHERE store_id = $1 AND variant_id = $2`,
          [input.storeId, item.variantId, nextReserved],
        );
      }

      const updatedRes = await tx.query<OrderRow>(
        `UPDATE public.orders
         SET status = 'approved',
             approved_by_user_id = $3,
             approved_at = now(),
             decision_reason = COALESCE($4, decision_reason),
             updated_at = now()
         WHERE store_id = $1 AND id = $2
         RETURNING ${ORDER_SELECT_COLUMNS}`,
        [input.storeId, order.id, actorUserId, input.reason],
      );

      return {
        order: mapOrder(updatedRes.rows[0]),
        items,
      };
    });
  }

  async rejectOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT ${ORDER_SELECT_COLUMNS}
         FROM public.orders
         WHERE store_id = $1 AND id = $2
         FOR UPDATE`,
        [input.storeId, input.orderId],
      );
      if (!orderRes.rows[0]) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      const order = mapOrder(orderRes.rows[0]);
      ensureTransitionAllowed(order.status, "rejected");

      const updatedRes = await tx.query<OrderRow>(
        `UPDATE public.orders
         SET status = 'rejected',
             decision_reason = $3,
             updated_at = now()
         WHERE store_id = $1 AND id = $2
         RETURNING ${ORDER_SELECT_COLUMNS}`,
        [input.storeId, order.id, input.reason.trim()],
      );

      const items = await fetchOrderItems(tx, input.storeId, order.id);
      return {
        order: mapOrder(updatedRes.rows[0]),
        items,
      };
    });
  }

  async completeOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string | null },
  ): Promise<{ order: OrderRecord; items: OrderItemRecord[] }> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT ${ORDER_SELECT_COLUMNS}
         FROM public.orders
         WHERE store_id = $1 AND id = $2
         FOR UPDATE`,
        [input.storeId, input.orderId],
      );
      if (!orderRes.rows[0]) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      const order = mapOrder(orderRes.rows[0]);
      ensureTransitionAllowed(order.status, "completed");

      const items = await fetchOrderItems(tx, input.storeId, order.id);
      const balances = await lockBalancesForItems(tx, input.storeId, items);

      for (const item of items) {
        const bal = balances.get(item.variantId) ?? { onHand: 0, reserved: 0 };
        if (bal.onHand < item.quantity || bal.reserved < item.quantity) {
          throw new AppError(
            `Saldo inconsistente para concluir a venda de "${item.productNameSnapshot}" (${item.variantLabelSnapshot}).`,
            409,
            "INSUFFICIENT_STOCK",
          );
        }
      }

      for (const item of items) {
        const bal = balances.get(item.variantId) ?? { onHand: 0, reserved: 0 };
        const previousBalance = bal.onHand;
        const delta = roundQuantity(-item.quantity);
        const newBalance = roundQuantity(previousBalance + delta);
        const nextReserved = roundQuantity(bal.reserved - item.quantity);

        await tx.query(
          `INSERT INTO public.inventory_movements (
             id, store_id, variant_id, movement_type, quantity_delta,
             previous_balance, new_balance, reason, reference_type,
             reference_id, operator_user_id
           )
           VALUES ($1, $2, $3, 'sale', $4, $5, $6, $7, 'order', $8, $9)`,
          [
            crypto.randomUUID(),
            input.storeId,
            item.variantId,
            delta,
            previousBalance,
            newBalance,
            `Venda concluída (${order.orderCode})`,
            order.id,
            actorUserId,
          ],
        );

        await tx.query(
          `UPDATE public.inventory_balances
           SET quantity_on_hand = $3,
               quantity_reserved = $4,
               updated_at = now()
           WHERE store_id = $1 AND variant_id = $2`,
          [input.storeId, item.variantId, newBalance, nextReserved],
        );
      }

      const updatedRes = await tx.query<OrderRow>(
        `UPDATE public.orders
         SET status = 'completed',
             completed_at = now(),
             decision_reason = COALESCE($3, decision_reason),
             updated_at = now()
         WHERE store_id = $1 AND id = $2
         RETURNING ${ORDER_SELECT_COLUMNS}`,
        [input.storeId, order.id, input.reason],
      );

      return {
        order: mapOrder(updatedRes.rows[0]),
        items,
      };
    });
  }

  async cancelOrderAtomic(
    actorUserId: string,
    input: { storeId: string; orderId: string; reason: string },
  ): Promise<{
    order: OrderRecord;
    items: OrderItemRecord[];
    releasedReservation: boolean;
  }> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const orderRes = await tx.query<OrderRow>(
        `SELECT ${ORDER_SELECT_COLUMNS}
         FROM public.orders
         WHERE store_id = $1 AND id = $2
         FOR UPDATE`,
        [input.storeId, input.orderId],
      );
      if (!orderRes.rows[0]) {
        throw new AppError("Encomenda não encontrada.", 404, "ORDER_NOT_FOUND");
      }
      const order = mapOrder(orderRes.rows[0]);
      ensureTransitionAllowed(order.status, "cancelled");

      const items = await fetchOrderItems(tx, input.storeId, order.id);
      const wasApproved = order.status === "approved";

      if (wasApproved) {
        const balances = await lockBalancesForItems(tx, input.storeId, items);
        for (const item of items) {
          const bal = balances.get(item.variantId) ?? {
            onHand: 0,
            reserved: 0,
          };
          const nextReserved = Math.max(
            0,
            roundQuantity(bal.reserved - item.quantity),
          );
          await tx.query(
            `UPDATE public.inventory_balances
             SET quantity_reserved = $3, updated_at = now()
             WHERE store_id = $1 AND variant_id = $2`,
            [input.storeId, item.variantId, nextReserved],
          );
        }
      }

      const updatedRes = await tx.query<OrderRow>(
        `UPDATE public.orders
         SET status = 'cancelled',
             cancelled_at = now(),
             decision_reason = $3,
             updated_at = now()
         WHERE store_id = $1 AND id = $2
         RETURNING ${ORDER_SELECT_COLUMNS}`,
        [input.storeId, order.id, input.reason.trim()],
      );

      return {
        order: mapOrder(updatedRes.rows[0]),
        items,
        releasedReservation: wasApproved,
      };
    });
  }

  async markPaymentPendingReview(
    actorUserId: string,
    storeId: string,
    orderId: string,
  ): Promise<boolean> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const res = await tx.query<{ id: string }>(
        `UPDATE public.orders
         SET payment_status = 'pending_review',
             updated_at = now()
         WHERE store_id = $1
           AND id = $2
           AND payment_status = 'unpaid'
         RETURNING id`,
        [storeId, orderId],
      );
      return res.rows.length > 0;
    });
  }
}
