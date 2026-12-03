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
} from "./types.ts";

export class InMemoryInventoryRepository implements InventoryRepository {
  private readonly balances = new Map<string, InventoryBalanceRecord>();
  private readonly movements: InventoryMovementRecord[] = [];
  private readonly variantLocks = new Map<string, Promise<unknown>>();

  private keyFor(storeId: string, variantId: string): string {
    return `${storeId}:${variantId}`;
  }

  private withVariantLock<T>(
    storeId: string,
    variantId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    return this.withVariantsLock(storeId, [variantId], fn);
  }

  private withVariantsLock<T>(
    storeId: string,
    variantIds: string[],
    fn: () => Promise<T>,
  ): Promise<T> {
    const sortedUnique = Array.from(new Set(variantIds)).sort();
    const acquire = (idx: number): Promise<T> => {
      if (idx >= sortedUnique.length) {
        return fn();
      }
      const key = this.keyFor(storeId, sortedUnique[idx]);
      const previous = this.variantLocks.get(key) ?? Promise.resolve();
      const run = previous.then(
        () => acquire(idx + 1),
        () => acquire(idx + 1),
      );
      const settled = run.then(
        () => undefined,
        () => undefined,
      );
      this.variantLocks.set(key, settled);
      return run;
    };
    return acquire(0);
  }

  async ensureBalanceRow(
    _actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<InventoryBalanceRecord> {
    const key = this.keyFor(storeId, variantId);
    const existing = this.balances.get(key);
    if (existing) {
      return { ...existing };
    }

    const record: InventoryBalanceRecord = {
      id: crypto.randomUUID(),
      storeId,
      variantId,
      quantityOnHand: 0,
      quantityReserved: 0,
      updatedAt: new Date().toISOString(),
    };
    this.balances.set(key, record);
    return { ...record };
  }

  async listBalances(
    _actorUserId: string,
    storeId: string,
  ): Promise<InventoryBalanceRecord[]> {
    return Array.from(this.balances.values())
      .filter((b) => b.storeId === storeId)
      .map((b) => ({ ...b }));
  }

  async findBalance(
    _actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<InventoryBalanceRecord | null> {
    const record = this.balances.get(this.keyFor(storeId, variantId));
    return record ? { ...record } : null;
  }

  async listMovements(
    _actorUserId: string,
    storeId: string,
    filter?: {
      variantId?: string;
      movementType?: InventoryMovementType;
      limit?: number;
    },
  ): Promise<InventoryMovementRecord[]> {
    const limit = Math.min(Math.max(filter?.limit ?? 100, 1), 500);
    return this.movements
      .filter((m) => {
        if (m.storeId !== storeId) return false;
        if (filter?.variantId && m.variantId !== filter.variantId) return false;
        if (filter?.movementType && m.movementType !== filter.movementType) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((m) => ({ ...m }));
  }

  async findMovementById(
    _actorUserId: string,
    storeId: string,
    movementId: string,
  ): Promise<InventoryMovementRecord | null> {
    const found = this.movements.find(
      (m) => m.storeId === storeId && m.id === movementId,
    );
    return found ? { ...found } : null;
  }

  async applyMovementAtomic(
    actorUserId: string,
    input: ApplyMovementAtomicInput,
  ): Promise<ApplyMovementAtomicResult> {
    return this.withVariantLock(input.storeId, input.variantId, async () => {
      if (input.idempotencyKey) {
        const existingIdempotent = this.movements.find(
          (m) =>
            m.storeId === input.storeId &&
            m.idempotencyKey === input.idempotencyKey,
        );
        if (existingIdempotent) {
          if (
            existingIdempotent.variantId !== input.variantId ||
            existingIdempotent.movementType !== input.movementType ||
            Math.abs(existingIdempotent.quantityDelta - input.quantityDelta) >
              1e-6
          ) {
            throw new AppError(
              "Chave de idempotência já utilizada para outro movimento.",
              409,
              "IDEMPOTENCY_CONFLICT",
            );
          }
          const balance = await this.ensureBalanceRow(
            actorUserId,
            input.storeId,
            input.variantId,
          );
          const preview = input.buildPreview({
            previousBalance: existingIdempotent.previousBalance,
            reservedQuantity: balance.quantityReserved,
            projectedNewBalance: existingIdempotent.newBalance,
            projectedAvailableBalance: roundQuantity(
              existingIdempotent.newBalance - balance.quantityReserved,
            ),
          });
          return {
            movement: { ...existingIdempotent },
            balance,
            idempotentReplay: true,
            preview,
          };
        }
      }

      const balance = await this.ensureBalanceRow(
        actorUserId,
        input.storeId,
        input.variantId,
      );
      const previousBalance = roundQuantity(balance.quantityOnHand);
      const reservedQuantity = roundQuantity(balance.quantityReserved);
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

      const now = new Date().toISOString();
      const movement: InventoryMovementRecord = {
        id: crypto.randomUUID(),
        storeId: input.storeId,
        variantId: input.variantId,
        movementType: input.movementType,
        quantityDelta,
        previousBalance,
        newBalance: projectedNewBalance,
        reason: input.reason.trim(),
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        referenceMovementId: input.referenceMovementId,
        idempotencyKey: input.idempotencyKey,
        operatorUserId: actorUserId,
        createdAt: now,
      };
      this.movements.push(movement);

      const updatedBalance: InventoryBalanceRecord = {
        ...balance,
        quantityOnHand: projectedNewBalance,
        updatedAt: now,
      };
      this.balances.set(
        this.keyFor(input.storeId, input.variantId),
        updatedBalance,
      );

      return {
        movement: { ...movement },
        balance: { ...updatedBalance },
        idempotentReplay: false,
        preview,
      };
    });
  }

  async reserveStockBatch(
    storeId: string,
    items: Array<{ variantId: string; quantity: number }>,
  ): Promise<void> {
    await this.withVariantsLock(
      storeId,
      items.map((i) => i.variantId),
      async () => {
        const snapshots = new Map<string, InventoryBalanceRecord>();
        for (const item of items) {
          const bal = await this.ensureBalanceRow(
            "system",
            storeId,
            item.variantId,
          );
          const available = roundQuantity(
            bal.quantityOnHand - bal.quantityReserved,
          );
          if (available < item.quantity) {
            throw new AppError(
              `Stock disponível insuficiente para reservar (${available} disponível, ${item.quantity} pedido).`,
              409,
              "INSUFFICIENT_AVAILABLE_STOCK",
            );
          }
          snapshots.set(item.variantId, bal);
        }

        const now = new Date().toISOString();
        for (const item of items) {
          const bal = snapshots.get(item.variantId);
          if (!bal) continue;
          const nextReserved = roundQuantity(
            bal.quantityReserved + item.quantity,
          );
          this.balances.set(this.keyFor(storeId, item.variantId), {
            ...bal,
            quantityReserved: nextReserved,
            updatedAt: now,
          });
        }
      },
    );
  }

  async releaseReservedStockBatch(
    storeId: string,
    items: Array<{ variantId: string; quantity: number }>,
  ): Promise<void> {
    await this.withVariantsLock(
      storeId,
      items.map((i) => i.variantId),
      async () => {
        const now = new Date().toISOString();
        for (const item of items) {
          const bal = await this.ensureBalanceRow(
            "system",
            storeId,
            item.variantId,
          );
          const nextReserved = Math.max(
            0,
            roundQuantity(bal.quantityReserved - item.quantity),
          );
          this.balances.set(this.keyFor(storeId, item.variantId), {
            ...bal,
            quantityReserved: nextReserved,
            updatedAt: now,
          });
        }
      },
    );
  }

  async commitSaleBatch(
    actorUserId: string,
    storeId: string,
    orderId: string,
    orderCode: string,
    items: Array<{ variantId: string; quantity: number }>,
  ): Promise<void> {
    await this.withVariantsLock(
      storeId,
      items.map((i) => i.variantId),
      async () => {
        const snapshots = new Map<string, InventoryBalanceRecord>();
        for (const item of items) {
          const bal = await this.ensureBalanceRow(
            actorUserId,
            storeId,
            item.variantId,
          );
          if (
            bal.quantityOnHand < item.quantity ||
            bal.quantityReserved < item.quantity
          ) {
            throw new AppError(
              "Saldo insuficiente ou reserva inconsistente para concluir a venda.",
              409,
              "INSUFFICIENT_STOCK",
            );
          }
          snapshots.set(item.variantId, bal);
        }

        const now = new Date().toISOString();
        for (const item of items) {
          const bal = snapshots.get(item.variantId);
          if (!bal) continue;
          const previousBalance = roundQuantity(bal.quantityOnHand);
          const quantityDelta = roundQuantity(-item.quantity);
          const newBalance = roundQuantity(previousBalance + quantityDelta);
          const nextReserved = Math.max(
            0,
            roundQuantity(bal.quantityReserved - item.quantity),
          );

          this.movements.push({
            id: crypto.randomUUID(),
            storeId,
            variantId: item.variantId,
            movementType: "sale",
            quantityDelta,
            previousBalance,
            newBalance,
            reason: `Venda concluída (${orderCode})`,
            referenceType: "order",
            referenceId: orderId,
            referenceMovementId: null,
            idempotencyKey: null,
            operatorUserId: actorUserId,
            createdAt: now,
          });

          this.balances.set(this.keyFor(storeId, item.variantId), {
            ...bal,
            quantityOnHand: newBalance,
            quantityReserved: nextReserved,
            updatedAt: now,
          });
        }
      },
    );
  }
}
