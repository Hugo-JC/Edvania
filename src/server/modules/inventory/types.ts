import type {
  InventoryMovementType,
  OperationalInventoryMovementType,
  ProductStatus,
  ProductUnit,
} from "../../../shared/constants.ts";

export interface InventoryBalanceRecord {
  id: string;
  storeId: string;
  variantId: string;
  quantityOnHand: number;
  quantityReserved: number;
  updatedAt: string;
}

export interface InventoryBalanceView {
  variantId: string;
  productId: string;
  productName: string;
  productStatus: ProductStatus;
  categoryName: string | null;
  variantLabel: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  priceAoa: number;
  isVariantActive: boolean;
  lowStockThreshold: number | null;
  effectiveLowStockThreshold: number;
  quantityOnHand: number;
  quantityReserved: number;
  availableQuantity: number;
  isLowStock: boolean;
  updatedAt: string;
}

export interface InventoryMovementRecord {
  id: string;
  storeId: string;
  variantId: string;
  movementType: InventoryMovementType;
  quantityDelta: number;
  previousBalance: number;
  newBalance: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  referenceMovementId: string | null;
  idempotencyKey: string | null;
  operatorUserId: string;
  createdAt: string;
}

export interface InventoryMovementView extends InventoryMovementRecord {
  productName: string;
  variantLabel: string;
  unit: ProductUnit;
  sku: string | null;
  operatorDisplayName: string | null;
}

export interface MovementPreviewResult {
  variantId: string;
  productName: string;
  variantLabel: string;
  unit: ProductUnit;
  movementType: OperationalInventoryMovementType;
  previousBalance: number;
  reservedQuantity: number;
  quantityDelta: number;
  projectedNewBalance: number;
  projectedAvailableBalance: number;
  effectiveLowStockThreshold: number;
  requiresConfirmation: boolean;
  confirmationReasons: string[];
  referenceMovementId: string | null;
}

export interface SensitivityEvaluation {
  requiresConfirmation: boolean;
  confirmationReasons: string[];
}

export interface ApplyMovementAtomicInput {
  storeId: string;
  variantId: string;
  movementType: OperationalInventoryMovementType;
  quantityDelta: number;
  reason: string;
  referenceType: string | null;
  referenceId: string | null;
  referenceMovementId: string | null;
  idempotencyKey: string | null;
  expectedPreviousBalance: number | null;
  confirmed: boolean;
  buildPreview: (ctx: {
    previousBalance: number;
    reservedQuantity: number;
    projectedNewBalance: number;
    projectedAvailableBalance: number;
  }) => MovementPreviewResult;
}

export interface ApplyMovementAtomicResult {
  movement: InventoryMovementRecord;
  balance: InventoryBalanceRecord;
  idempotentReplay: boolean;
  preview: MovementPreviewResult;
}

export interface InventoryRepository {
  ensureBalanceRow(
    actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<InventoryBalanceRecord>;
  listBalances(
    actorUserId: string,
    storeId: string,
  ): Promise<InventoryBalanceRecord[]>;
  findBalance(
    actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<InventoryBalanceRecord | null>;
  listMovements(
    actorUserId: string,
    storeId: string,
    filter?: {
      variantId?: string;
      movementType?: InventoryMovementType;
      limit?: number;
    },
  ): Promise<InventoryMovementRecord[]>;
  findMovementById(
    actorUserId: string,
    storeId: string,
    movementId: string,
  ): Promise<InventoryMovementRecord | null>;
  applyMovementAtomic(
    actorUserId: string,
    input: ApplyMovementAtomicInput,
  ): Promise<ApplyMovementAtomicResult>;
}
