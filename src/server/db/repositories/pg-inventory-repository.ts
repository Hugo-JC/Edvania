import crypto from "node:crypto";
import { roundQuantity } from "../../../shared/catalog-inventory-schemas.ts";
import type { InventoryMovementType } from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type {
  ApplyMovementAtomicInput,
  ApplyMovementAtomicResult,
  InventoryBalanceRecord,
  InventoryMovementRecord,
  InventoryRepository,
} from "../../modules/inventory/types.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface BalanceRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  variant_id: string;
  quantity_on_hand: string | number;
  quantity_reserved: string | number;
  updated_at: Date | string;
}

interface MovementRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  variant_id: string;
  movement_type: InventoryMovementType;
  quantity_delta: string | number;
  previous_balance: string | number;
  new_balance: string | number;
  reason: string;
  reference_type: string | null;
  reference_id: string | null;
  reference_movement_id: string | null;
  idempotency_key: string | null;
  operator_user_id: string;
  created_at: Date | string;
}

function mapBalance(row: BalanceRow): InventoryBalanceRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    variantId: row.variant_id,
    quantityOnHand: roundQuantity(Number(row.quantity_on_hand)),
    quantityReserved: roundQuantity(Number(row.quantity_reserved)),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapMovement(row: MovementRow): InventoryMovementRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    variantId: row.variant_id,
    movementType: row.movement_type,
    quantityDelta: roundQuantity(Number(row.quantity_delta)),
    previousBalance: roundQuantity(Number(row.previous_balance)),
    newBalance: roundQuantity(Number(row.new_balance)),
    reason: row.reason,
    referenceType: row.reference_type,
    referenceId: row.reference_id,
    referenceMovementId: row.reference_movement_id,
    idempotencyKey: row.idempotency_key,
    operatorUserId: row.operator_user_id,
    createdAt: toIsoString(row.created_at),
  };
}

export class PgInventoryRepository implements InventoryRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async ensureBalanceRow(
    actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<InventoryBalanceRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      await tx.query(
        `INSERT INTO public.inventory_balances (id, store_id, variant_id, quantity_on_hand, quantity_reserved)
         VALUES ($1, $2, $3, 0, 0)
         ON CONFLICT (store_id, variant_id) DO NOTHING`,
        [crypto.randomUUID(), storeId, variantId],
      );

      const res = await tx.query<BalanceRow>(
        `SELECT id, store_id, variant_id, quantity_on_hand, quantity_reserved, updated_at
         FROM public.inventory_balances
         WHERE store_id = $1 AND variant_id = $2
         LIMIT 1`,
        [storeId, variantId],
      );
      return mapBalance(res.rows[0]);
    });
  }

  async listBalances(
    actorUserId: string,
    storeId: string,
  ): Promise<InventoryBalanceRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const res = await tx.query<BalanceRow>(
        `SELECT id, store_id, variant_id, quantity_on_hand, quantity_reserved, updated_at
         FROM public.inventory_balances
         WHERE store_id = $1`,
        [storeId],
      );
      return res.rows.map(mapBalance);
    });
  }

  async findBalance(
    actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<InventoryBalanceRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const res = await tx.query<BalanceRow>(
        `SELECT id, store_id, variant_id, quantity_on_hand, quantity_reserved, updated_at
         FROM public.inventory_balances
         WHERE store_id = $1 AND variant_id = $2
         LIMIT 1`,
        [storeId, variantId],
      );
      return res.rows[0] ? mapBalance(res.rows[0]) : null;
    });
  }

  async listMovements(
    actorUserId: string,
    storeId: string,
    filter?: {
      variantId?: string;
      movementType?: InventoryMovementType;
      limit?: number;
    },
  ): Promise<InventoryMovementRecord[]> {
    const limit = Math.min(Math.max(filter?.limit ?? 100, 1), 500);
    return this.db.withAppUser(actorUserId, async (tx) => {
      const clauses: string[] = ["store_id = $1"];
      const params: unknown[] = [storeId];

      if (filter?.variantId) {
        params.push(filter.variantId);
        clauses.push(`variant_id = $${params.length}`);
      }
      if (filter?.movementType) {
        params.push(filter.movementType);
        clauses.push(
          `movement_type = $${params.length}::public.inventory_movement_type`,
        );
      }

      params.push(limit);
      const res = await tx.query<MovementRow>(
        `SELECT id, store_id, variant_id, movement_type, quantity_delta,
                previous_balance, new_balance, reason, reference_type,
                reference_id, reference_movement_id, idempotency_key,
                operator_user_id, created_at
         FROM public.inventory_movements
         WHERE ${clauses.join(" AND ")}
         ORDER BY created_at DESC
         LIMIT $${params.length}`,
        params,
      );
      return res.rows.map(mapMovement);
    });
  }

  async findMovementById(
    actorUserId: string,
    storeId: string,
    movementId: string,
  ): Promise<InventoryMovementRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const res = await tx.query<MovementRow>(
        `SELECT id, store_id, variant_id, movement_type, quantity_delta,
                previous_balance, new_balance, reason, reference_type,
                reference_id, reference_movement_id, idempotency_key,
                operator_user_id, created_at
         FROM public.inventory_movements
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [storeId, movementId],
      );
      return res.rows[0] ? mapMovement(res.rows[0]) : null;
    });
  }

  async applyMovementAtomic(
    actorUserId: string,
    input: ApplyMovementAtomicInput,
  ): Promise<ApplyMovementAtomicResult> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      if (input.idempotencyKey) {
        const existingRes = await tx.query<MovementRow>(
          `SELECT id, store_id, variant_id, movement_type, quantity_delta,
                  previous_balance, new_balance, reason, reference_type,
                  reference_id, reference_movement_id, idempotency_key,
                  operator_user_id, created_at
           FROM public.inventory_movements
           WHERE store_id = $1 AND idempotency_key = $2
           LIMIT 1`,
          [input.storeId, input.idempotencyKey],
        );

        if (existingRes.rows[0]) {
          const existing = mapMovement(existingRes.rows[0]);
          if (
            existing.variantId !== input.variantId ||
            existing.movementType !== input.movementType ||
            Math.abs(existing.quantityDelta - input.quantityDelta) > 1e-6
          ) {
            throw new AppError(
              "Chave de idempotência já utilizada para outro movimento.",
              409,
              "IDEMPOTENCY_CONFLICT",
            );
          }

          const balRes = await tx.query<BalanceRow>(
            `SELECT id, store_id, variant_id, quantity_on_hand, quantity_reserved, updated_at
             FROM public.inventory_balances
             WHERE store_id = $1 AND variant_id = $2
             LIMIT 1`,
            [input.storeId, input.variantId],
          );
          const balance = mapBalance(balRes.rows[0]);
          const preview = input.buildPreview({
            previousBalance: existing.previousBalance,
            reservedQuantity: balance.quantityReserved,
            projectedNewBalance: existing.newBalance,
            projectedAvailableBalance: roundQuantity(
              existing.newBalance - balance.quantityReserved,
            ),
          });
          return {
            movement: existing,
            balance,
            idempotentReplay: true,
            preview,
          };
        }
      }

      await tx.query(
        `INSERT INTO public.inventory_balances (id, store_id, variant_id, quantity_on_hand, quantity_reserved)
         VALUES ($1, $2, $3, 0, 0)
         ON CONFLICT (store_id, variant_id) DO NOTHING`,
        [crypto.randomUUID(), input.storeId, input.variantId],
      );

      const lockedBalRes = await tx.query<BalanceRow>(
        `SELECT id, store_id, variant_id, quantity_on_hand, quantity_reserved, updated_at
         FROM public.inventory_balances
         WHERE store_id = $1 AND variant_id = $2
         FOR UPDATE`,
        [input.storeId, input.variantId],
      );

      const lockedBalance = mapBalance(lockedBalRes.rows[0]);
      const previousBalance = lockedBalance.quantityOnHand;
      const reservedQuantity = lockedBalance.quantityReserved;
      const quantityDelta = roundQuantity(input.quantityDelta);
      const projectedNewBalance = roundQuantity(
        previousBalance + quantityDelta,
      );
      const projectedAvailableBalance = roundQuantity(
        projectedNewBalance - reservedQuantity,
      );

      const preview = input.buildPreview({
        previousBalance,
        reservedQuantity,
        projectedNewBalance,
        projectedAvailableBalance,
      });

      if (projectedNewBalance < 0) {
        throw new AppError(
          "Stock insuficiente: o movimento deixaria o saldo negativo.",
          409,
          "INSUFFICIENT_STOCK",
          { preview },
        );
      }

      if (projectedNewBalance < reservedQuantity) {
        throw new AppError(
          "Stock insuficiente face às unidades reservadas nesta variante.",
          409,
          "INSUFFICIENT_AVAILABLE_STOCK",
          { preview },
        );
      }

      if (
        input.expectedPreviousBalance !== null &&
        Math.abs(previousBalance - input.expectedPreviousBalance) > 1e-6
      ) {
        throw new AppError(
          "O stock desta variante foi alterado entretanto. Reveja o novo saldo antes de confirmar.",
          409,
          "STALE_BALANCE_CONFLICT",
          { preview },
        );
      }

      if (preview.requiresConfirmation && !input.confirmed) {
        throw new AppError(
          "Movimento sensível: requer confirmação humana explícita antes de gravar.",
          409,
          "CONFIRMATION_REQUIRED",
          { preview },
        );
      }

      const movementId = crypto.randomUUID();
      const movementRes = await tx.query<MovementRow>(
        `INSERT INTO public.inventory_movements (
           id, store_id, variant_id, movement_type, quantity_delta,
           previous_balance, new_balance, reason, reference_type,
           reference_id, reference_movement_id, idempotency_key, operator_user_id
         )
         VALUES ($1, $2, $3, $4::public.inventory_movement_type, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING id, store_id, variant_id, movement_type, quantity_delta,
                   previous_balance, new_balance, reason, reference_type,
                   reference_id, reference_movement_id, idempotency_key,
                   operator_user_id, created_at`,
        [
          movementId,
          input.storeId,
          input.variantId,
          input.movementType,
          quantityDelta,
          previousBalance,
          projectedNewBalance,
          input.reason.trim(),
          input.referenceType,
          input.referenceId,
          input.referenceMovementId,
          input.idempotencyKey,
          actorUserId,
        ],
      );

      const updatedBalRes = await tx.query<BalanceRow>(
        `UPDATE public.inventory_balances
         SET quantity_on_hand = $3, updated_at = now()
         WHERE store_id = $1 AND variant_id = $2
         RETURNING id, store_id, variant_id, quantity_on_hand, quantity_reserved, updated_at`,
        [input.storeId, input.variantId, projectedNewBalance],
      );

      return {
        movement: mapMovement(movementRes.rows[0]),
        balance: mapBalance(updatedBalRes.rows[0]),
        idempotentReplay: false,
        preview,
      };
    });
  }
}
