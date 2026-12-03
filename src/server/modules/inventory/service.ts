import {
  hasValidUnitPrecision,
  roundAoa,
  roundQuantity,
  type StoreSettings,
} from "../../../shared/catalog-inventory-schemas.ts";
import {
  type InventoryMovementType,
  isDiscreteProductUnit,
  type OperationalInventoryMovementType,
} from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import type { CatalogRepository } from "../catalog/types.ts";
import type { IdentityRepository } from "../identity/repository.ts";
import type { StoreRecord } from "../identity/types.ts";
import type {
  InventoryBalanceRecord,
  InventoryBalanceView,
  InventoryMovementRecord,
  InventoryMovementView,
  InventoryRepository,
  MovementPreviewResult,
  SensitivityEvaluation,
} from "./types.ts";

export interface MovementInput {
  variantId: string;
  movementType: OperationalInventoryMovementType;
  quantityDelta: number;
  reason: string;
  referenceMovementId?: string | null;
  expectedPreviousBalance?: number | null;
  confirmed?: boolean;
  idempotencyKey?: string;
}

export class InventoryService {
  constructor(
    private readonly inventoryRepo: InventoryRepository,
    private readonly catalogRepo: CatalogRepository,
    private readonly identityRepo: IdentityRepository,
    private readonly audit: AuditService,
  ) {}

  async listBalances(
    actorUserId: string,
    store: StoreRecord,
    filter?: { search?: string; lowStockOnly?: boolean },
  ): Promise<InventoryBalanceView[]> {
    const [categories, products, variants, balances] = await Promise.all([
      this.catalogRepo.listCategories(actorUserId, store.id),
      this.catalogRepo.listProducts(actorUserId, store.id),
      this.catalogRepo.listVariantsByStore(actorUserId, store.id),
      this.inventoryRepo.listBalances(actorUserId, store.id),
    ]);

    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    const productMap = new Map(products.map((p) => [p.id, p]));
    const balanceMap = new Map(balances.map((b) => [b.variantId, b]));
    const search = filter?.search?.trim().toLowerCase() ?? "";

    const rows: InventoryBalanceView[] = [];
    for (const variant of variants) {
      const product = productMap.get(variant.productId);
      if (!product) {
        continue;
      }
      const categoryName = product.categoryId
        ? (categoryMap.get(product.categoryId) ?? null)
        : null;
      const balance = balanceMap.get(variant.id);
      const quantityOnHand = roundQuantity(balance?.quantityOnHand ?? 0);
      const quantityReserved = roundQuantity(balance?.quantityReserved ?? 0);
      const availableQuantity = roundQuantity(
        quantityOnHand - quantityReserved,
      );
      const effectiveLowStockThreshold =
        variant.lowStockThreshold ?? store.settings.defaultLowStockThreshold;
      const isLowStock = availableQuantity <= effectiveLowStockThreshold;

      if (filter?.lowStockOnly && !isLowStock) {
        continue;
      }

      if (search) {
        const matches =
          product.name.toLowerCase().includes(search) ||
          variant.label.toLowerCase().includes(search) ||
          (variant.sku?.toLowerCase().includes(search) ?? false) ||
          (variant.barcode?.toLowerCase().includes(search) ?? false) ||
          (categoryName?.toLowerCase().includes(search) ?? false);
        if (!matches) {
          continue;
        }
      }

      rows.push({
        variantId: variant.id,
        productId: product.id,
        productName: product.name,
        productStatus: product.status,
        categoryName,
        variantLabel: variant.label,
        sku: variant.sku,
        barcode: variant.barcode,
        unit: variant.unit,
        priceAoa: roundAoa(variant.priceAoa),
        isVariantActive: variant.isActive,
        lowStockThreshold: variant.lowStockThreshold,
        effectiveLowStockThreshold,
        quantityOnHand,
        quantityReserved,
        availableQuantity,
        isLowStock,
        updatedAt: balance?.updatedAt ?? variant.updatedAt,
      });
    }

    return rows.sort((a, b) => {
      const productCmp = a.productName.localeCompare(b.productName, "pt");
      if (productCmp !== 0) return productCmp;
      return a.variantLabel.localeCompare(b.variantLabel, "pt");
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
  ): Promise<InventoryMovementView[]> {
    const [movements, products, variants] = await Promise.all([
      this.inventoryRepo.listMovements(actorUserId, storeId, filter),
      this.catalogRepo.listProducts(actorUserId, storeId),
      this.catalogRepo.listVariantsByStore(actorUserId, storeId),
    ]);

    const productMap = new Map(products.map((p) => [p.id, p]));
    const variantMap = new Map(variants.map((v) => [v.id, v]));
    const operatorIds = Array.from(
      new Set(movements.map((m) => m.operatorUserId)),
    );
    const operatorNames = new Map<string, string>();
    await Promise.all(
      operatorIds.map(async (userId) => {
        const user = await this.identityRepo.findUserById(userId);
        if (user) {
          operatorNames.set(userId, user.displayName);
        }
      }),
    );

    return movements.map((m) => {
      const variant = variantMap.get(m.variantId);
      const product = variant ? productMap.get(variant.productId) : undefined;
      return {
        ...m,
        productName: product?.name ?? "Produto",
        variantLabel: variant?.label ?? "Variante",
        unit: variant?.unit ?? "un",
        sku: variant?.sku ?? null,
        operatorDisplayName: operatorNames.get(m.operatorUserId) ?? null,
      };
    });
  }

  async previewMovement(
    actorUserId: string,
    store: StoreRecord,
    input: MovementInput,
  ): Promise<MovementPreviewResult> {
    const { variant, product, referenceMovementId } =
      await this.validateMovementTargets(actorUserId, store.id, input);

    const existingBalance = await this.inventoryRepo.findBalance(
      actorUserId,
      store.id,
      variant.id,
    );
    const previousBalance = roundQuantity(existingBalance?.quantityOnHand ?? 0);
    const reservedQuantity = roundQuantity(
      existingBalance?.quantityReserved ?? 0,
    );
    const quantityDelta = roundQuantity(input.quantityDelta);
    const projectedNewBalance = roundQuantity(previousBalance + quantityDelta);
    const projectedAvailableBalance = roundQuantity(
      projectedNewBalance - reservedQuantity,
    );

    const effectiveLowStockThreshold =
      variant.lowStockThreshold ?? store.settings.defaultLowStockThreshold;
    const sensitivity = this.evaluateSensitivity({
      movementType: input.movementType,
      previousBalance,
      quantityDelta,
      projectedNewBalance,
      projectedAvailableBalance,
      effectiveLowStockThreshold,
      storeSettings: store.settings,
    });

    return {
      variantId: variant.id,
      productName: product.name,
      variantLabel: variant.label,
      unit: variant.unit,
      movementType: input.movementType,
      previousBalance,
      reservedQuantity,
      quantityDelta,
      projectedNewBalance,
      projectedAvailableBalance,
      effectiveLowStockThreshold,
      requiresConfirmation: sensitivity.requiresConfirmation,
      confirmationReasons: sensitivity.confirmationReasons,
      referenceMovementId,
    };
  }

  async recordMovement(
    actorUserId: string,
    store: StoreRecord,
    input: MovementInput,
  ): Promise<{
    movement: InventoryMovementRecord;
    balance: InventoryBalanceRecord;
    idempotentReplay: boolean;
    preview: MovementPreviewResult;
  }> {
    const { variant, product, referenceMovementId } =
      await this.validateMovementTargets(actorUserId, store.id, input);

    const effectiveLowStockThreshold =
      variant.lowStockThreshold ?? store.settings.defaultLowStockThreshold;

    try {
      const result = await this.inventoryRepo.applyMovementAtomic(actorUserId, {
        storeId: store.id,
        variantId: variant.id,
        movementType: input.movementType,
        quantityDelta: roundQuantity(input.quantityDelta),
        reason: input.reason.trim(),
        referenceType: referenceMovementId ? "inventory_movement" : null,
        referenceId: referenceMovementId,
        referenceMovementId,
        idempotencyKey: input.idempotencyKey?.trim() ?? null,
        expectedPreviousBalance:
          input.expectedPreviousBalance !== undefined &&
          input.expectedPreviousBalance !== null
            ? roundQuantity(input.expectedPreviousBalance)
            : null,
        confirmed: input.confirmed ?? false,
        buildPreview: (ctx) => {
          const sensitivity = this.evaluateSensitivity({
            movementType: input.movementType,
            previousBalance: ctx.previousBalance,
            quantityDelta: roundQuantity(input.quantityDelta),
            projectedNewBalance: ctx.projectedNewBalance,
            projectedAvailableBalance: ctx.projectedAvailableBalance,
            effectiveLowStockThreshold,
            storeSettings: store.settings,
          });
          return {
            variantId: variant.id,
            productName: product.name,
            variantLabel: variant.label,
            unit: variant.unit,
            movementType: input.movementType,
            previousBalance: ctx.previousBalance,
            reservedQuantity: ctx.reservedQuantity,
            quantityDelta: roundQuantity(input.quantityDelta),
            projectedNewBalance: ctx.projectedNewBalance,
            projectedAvailableBalance: ctx.projectedAvailableBalance,
            effectiveLowStockThreshold,
            requiresConfirmation: sensitivity.requiresConfirmation,
            confirmationReasons: sensitivity.confirmationReasons,
            referenceMovementId,
          };
        },
      });

      if (!result.idempotentReplay) {
        await this.audit.record({
          actorUserId,
          storeId: store.id,
          action: "inventory.movement_recorded",
          targetType: "inventory_movement",
          targetId: result.movement.id,
          metadata: {
            variantId: variant.id,
            movementType: input.movementType,
            previousBalance: result.movement.previousBalance,
            quantityDelta: result.movement.quantityDelta,
            newBalance: result.movement.newBalance,
            confirmed: input.confirmed ?? false,
            referenceMovementId,
          },
        });
      }

      return result;
    } catch (err) {
      if (err instanceof AppError && err.code === "CONFIRMATION_REQUIRED") {
        await this.audit.record({
          actorUserId,
          storeId: store.id,
          action: "inventory.movement_confirmation_required",
          targetType: "product_variant",
          targetId: variant.id,
          metadata: {
            movementType: input.movementType,
            quantityDelta: roundQuantity(input.quantityDelta),
          },
        });
      }
      throw err;
    }
  }

  private async validateMovementTargets(
    actorUserId: string,
    storeId: string,
    input: MovementInput,
  ) {
    const variant = await this.catalogRepo.findVariantById(
      actorUserId,
      storeId,
      input.variantId,
    );
    if (!variant) {
      throw new AppError(
        "Variante não encontrada nesta loja.",
        404,
        "VARIANT_NOT_FOUND",
      );
    }

    const product = await this.catalogRepo.findProductById(
      actorUserId,
      storeId,
      variant.productId,
    );
    if (!product) {
      throw new AppError(
        "Produto associado não encontrado.",
        404,
        "PRODUCT_NOT_FOUND",
      );
    }

    if (!hasValidUnitPrecision(input.quantityDelta, variant.unit)) {
      throw new AppError(
        isDiscreteProductUnit(variant.unit)
          ? `A unidade "${variant.unit}" aceita apenas quantidades inteiras.`
          : `A unidade "${variant.unit}" aceita no máximo 3 casas decimais.`,
        400,
        "VALIDATION_ERROR",
      );
    }

    let referenceMovementId: string | null = input.referenceMovementId ?? null;
    if (input.movementType === "correction") {
      if (!referenceMovementId) {
        throw new AppError(
          "Uma correção exige a referência ao movimento original.",
          400,
          "VALIDATION_ERROR",
        );
      }
      const original = await this.inventoryRepo.findMovementById(
        actorUserId,
        storeId,
        referenceMovementId,
      );
      if (!original) {
        throw new AppError(
          "Movimento original para correção não encontrado nesta loja.",
          404,
          "REFERENCE_MOVEMENT_NOT_FOUND",
        );
      }
      if (original.variantId !== variant.id) {
        throw new AppError(
          "A correção tem de incidir sobre a mesma variante do movimento original.",
          400,
          "REFERENCE_MOVEMENT_MISMATCH",
        );
      }
      referenceMovementId = original.id;
    } else {
      referenceMovementId = null;
    }

    return {
      variant,
      product,
      referenceMovementId,
    };
  }

  private evaluateSensitivity(params: {
    movementType: OperationalInventoryMovementType;
    previousBalance: number;
    quantityDelta: number;
    projectedNewBalance: number;
    projectedAvailableBalance: number;
    effectiveLowStockThreshold: number;
    storeSettings: StoreSettings;
  }): SensitivityEvaluation {
    const reasons: string[] = [];

    if (params.movementType === "adjustment") {
      reasons.push("Ajuste manual de inventário exige confirmação humana.");
    }

    if (params.movementType === "correction") {
      reasons.push(
        "Correção compensatória no ledger exige confirmação humana.",
      );
    }

    if (params.movementType === "outbound") {
      if (params.storeSettings.requireConfirmationForOutbound) {
        reasons.push(
          "Política da loja exige confirmação para saídas de stock.",
        );
      }
      if (params.projectedNewBalance === 0) {
        reasons.push("Este movimento esgota totalmente o stock da variante.");
      } else if (
        params.projectedAvailableBalance <= params.effectiveLowStockThreshold
      ) {
        reasons.push(
          "O stock disponível previsto fica igual ou abaixo do limiar mínimo.",
        );
      }
    }

    if (
      params.movementType === "inbound" &&
      params.quantityDelta >= params.storeSettings.sensitiveInboundThreshold
    ) {
      reasons.push(
        `Entrada elevada (>= ${params.storeSettings.sensitiveInboundThreshold}) exige confirmação explícita.`,
      );
    }

    return {
      requiresConfirmation: reasons.length > 0,
      confirmationReasons: reasons,
    };
  }
}
