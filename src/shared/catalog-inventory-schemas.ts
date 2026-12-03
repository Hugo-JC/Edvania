import { z } from "zod";
import {
  DEFAULT_CONTEXT_TTL_HOURS,
  DEFAULT_MESSAGE_RETENTION_DAYS,
  isDiscreteProductUnit,
  OPERATIONAL_INVENTORY_MOVEMENT_TYPES,
  PRODUCT_STATUSES,
  PRODUCT_UNITS,
  type ProductUnit,
} from "./constants.ts";

export interface StoreSettings {
  contactPhone: string;
  address: string;
  defaultLowStockThreshold: number;
  sensitiveInboundThreshold: number;
  requireConfirmationForOutbound: boolean;
  conversationContextTtlHours: number;
  messageRetentionDays: number;
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  contactPhone: "",
  address: "",
  defaultLowStockThreshold: 5,
  sensitiveInboundThreshold: 50,
  requireConfirmationForOutbound: true,
  conversationContextTtlHours: DEFAULT_CONTEXT_TTL_HOURS,
  messageRetentionDays: DEFAULT_MESSAGE_RETENTION_DAYS,
};

export const storeSettingsSchema = z.object({
  contactPhone: z
    .string()
    .trim()
    .max(32, "Telefone da loja demasiado longo.")
    .default(""),
  address: z
    .string()
    .trim()
    .max(240, "Endereço da loja demasiado longo.")
    .default(""),
  defaultLowStockThreshold: z
    .number({ message: "Limiar de stock baixo inválido." })
    .finite()
    .min(0, "Limiar de stock baixo não pode ser negativo.")
    .max(100_000, "Limiar de stock baixo demasiado elevado.")
    .default(5),
  sensitiveInboundThreshold: z
    .number({ message: "Limiar de entrada sensível inválido." })
    .finite()
    .min(1, "Limiar de entrada sensível deve ser pelo menos 1.")
    .max(1_000_000, "Limiar de entrada sensível demasiado elevado.")
    .default(50),
  requireConfirmationForOutbound: z.boolean().default(true),
  conversationContextTtlHours: z
    .number({ message: "Validade do contexto conversacional inválida." })
    .int("Validade do contexto deve ser um número inteiro de horas.")
    .min(1, "Validade mínima do contexto é 1 hora.")
    .max(168, "Validade máxima do contexto é 168 horas (7 dias).")
    .default(DEFAULT_CONTEXT_TTL_HOURS),
  messageRetentionDays: z
    .number({ message: "Retenção de mensagens inválida." })
    .int("Retenção de mensagens deve ser um número inteiro de dias.")
    .min(7, "Retenção mínima de histórico é 7 dias.")
    .max(730, "Retenção máxima inicial é 730 dias.")
    .default(DEFAULT_MESSAGE_RETENTION_DAYS),
});

export function normalizeStoreSettings(raw: unknown): StoreSettings {
  const parsed = storeSettingsSchema.safeParse(raw ?? {});
  if (parsed.success) {
    return parsed.data;
  }
  return { ...DEFAULT_STORE_SETTINGS };
}

export function isValidIanaTimezone(value: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function normalizeOptionalCode(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function roundAoa(value: number): number {
  return Math.round(value * 100) / 100;
}

export function hasValidUnitPrecision(
  quantity: number,
  unit: ProductUnit,
): boolean {
  if (!Number.isFinite(quantity)) {
    return false;
  }
  const abs = Math.abs(quantity);
  if (isDiscreteProductUnit(unit)) {
    return Math.abs(abs - Math.round(abs)) < 1e-6;
  }
  return Math.abs(abs * 1000 - Math.round(abs * 1000)) < 1e-6;
}

export const createCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Nome da categoria é obrigatório.")
    .max(80, "Nome da categoria demasiado longo."),
});

export const updateCategorySchema = createCategorySchema;

export const variantDraftSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, "Nome da variante é obrigatório.")
      .max(80, "Nome da variante demasiado longo.")
      .default("Padrão"),
    sku: z
      .string()
      .trim()
      .max(64, "SKU demasiado longo.")
      .nullable()
      .optional(),
    barcode: z
      .string()
      .trim()
      .max(64, "Código de barras/referência demasiado longo.")
      .nullable()
      .optional(),
    unit: z.enum(PRODUCT_UNITS, {
      message: "Unidade de produto inválida.",
    }),
    priceAoa: z
      .number({ message: "Preço em AOA deve ser numérico." })
      .finite("Preço em AOA inválido.")
      .min(0, "Preço não pode ser negativo.")
      .max(1_000_000_000, "Preço em AOA excede o limite permitido."),
    lowStockThreshold: z
      .number({ message: "Limiar de stock baixo inválido." })
      .finite()
      .min(0, "Limiar de stock baixo não pode ser negativo.")
      .max(100_000, "Limiar de stock baixo excede o limite.")
      .nullable()
      .optional(),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (
      Math.abs(data.priceAoa * 100 - Math.round(data.priceAoa * 100)) > 1e-6
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["priceAoa"],
        message: "Preço em AOA aceita no máximo 2 casas decimais.",
      });
    }
    if (
      data.lowStockThreshold !== null &&
      data.lowStockThreshold !== undefined &&
      !hasValidUnitPrecision(data.lowStockThreshold, data.unit)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["lowStockThreshold"],
        message: isDiscreteProductUnit(data.unit)
          ? `A unidade "${data.unit}" requer limiar inteiro.`
          : `A unidade "${data.unit}" aceita no máximo 3 casas decimais.`,
      });
    }
  });

export const createProductSchema = z.object({
  categoryId: z
    .string()
    .uuid("Identificador de categoria inválido.")
    .nullable()
    .optional(),
  name: z
    .string()
    .trim()
    .min(1, "Nome do produto é obrigatório.")
    .max(140, "Nome do produto demasiado longo."),
  description: z
    .string()
    .trim()
    .max(1000, "Descrição do produto demasiado longa.")
    .default(""),
  status: z.enum(PRODUCT_STATUSES).default("active"),
  initialVariant: variantDraftSchema.optional(),
});

export const updateProductSchema = z
  .object({
    categoryId: z
      .string()
      .uuid("Identificador de categoria inválido.")
      .nullable()
      .optional(),
    name: z
      .string()
      .trim()
      .min(1, "Nome do produto é obrigatório.")
      .max(140, "Nome do produto demasiado longo.")
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, "Descrição do produto demasiado longa.")
      .optional(),
    status: z.enum(PRODUCT_STATUSES).optional(),
  })
  .refine(
    (data) =>
      data.categoryId !== undefined ||
      data.name !== undefined ||
      data.description !== undefined ||
      data.status !== undefined,
    { message: "Indique pelo menos um campo do produto para atualizar." },
  );

export const updateVariantSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, "Nome da variante é obrigatório.")
      .max(80, "Nome da variante demasiado longo.")
      .optional(),
    sku: z
      .string()
      .trim()
      .max(64, "SKU demasiado longo.")
      .nullable()
      .optional(),
    barcode: z
      .string()
      .trim()
      .max(64, "Código de barras/referência demasiado longo.")
      .nullable()
      .optional(),
    unit: z
      .enum(PRODUCT_UNITS, {
        message: "Unidade de produto inválida.",
      })
      .optional(),
    priceAoa: z
      .number({ message: "Preço em AOA deve ser numérico." })
      .finite("Preço em AOA inválido.")
      .min(0, "Preço não pode ser negativo.")
      .max(1_000_000_000, "Preço em AOA excede o limite permitido.")
      .optional(),
    lowStockThreshold: z
      .number({ message: "Limiar de stock baixo inválido." })
      .finite()
      .min(0, "Limiar de stock baixo não pode ser negativo.")
      .max(100_000, "Limiar de stock baixo excede o limite.")
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.priceAoa !== undefined &&
      Math.abs(data.priceAoa * 100 - Math.round(data.priceAoa * 100)) > 1e-6
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["priceAoa"],
        message: "Preço em AOA aceita no máximo 2 casas decimais.",
      });
    }
    if (
      data.unit !== undefined &&
      data.lowStockThreshold !== undefined &&
      data.lowStockThreshold !== null &&
      !hasValidUnitPrecision(data.lowStockThreshold, data.unit)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["lowStockThreshold"],
        message: isDiscreteProductUnit(data.unit)
          ? `A unidade "${data.unit}" requer limiar inteiro.`
          : `A unidade "${data.unit}" aceita no máximo 3 casas decimais.`,
      });
    }
  })
  .refine(
    (data) =>
      data.label !== undefined ||
      data.sku !== undefined ||
      data.barcode !== undefined ||
      data.unit !== undefined ||
      data.priceAoa !== undefined ||
      data.lowStockThreshold !== undefined ||
      data.isActive !== undefined,
    { message: "Indique pelo menos um campo da variante para atualizar." },
  );

export const inventoryMovementRequestSchema = z
  .object({
    variantId: z.string().uuid("Identificador de variante inválido."),
    movementType: z.enum(OPERATIONAL_INVENTORY_MOVEMENT_TYPES, {
      message: "Tipo de movimento de stock inválido.",
    }),
    quantityDelta: z
      .number({ message: "Quantidade de movimento inválida." })
      .finite("Quantidade de movimento inválida.")
      .refine((v) => Math.abs(v) >= 0.001, {
        message: "A variação de stock não pode ser zero.",
      })
      .refine((v) => Math.abs(v) <= 1_000_000, {
        message: "Quantidade excede o limite máximo por movimento.",
      }),
    reason: z
      .string()
      .trim()
      .min(2, "Indique o motivo do movimento (mínimo 2 caracteres).")
      .max(300, "Motivo demasiado longo."),
    referenceMovementId: z
      .string()
      .uuid("Referência de movimento inválida.")
      .nullable()
      .optional(),
    expectedPreviousBalance: z
      .number()
      .finite()
      .min(0, "Saldo esperado inválido.")
      .nullable()
      .optional(),
    confirmed: z.boolean().default(false),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "Chave de idempotência demasiado curta.")
      .max(120, "Chave de idempotência demasiado longa.")
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.movementType === "inbound" && data.quantityDelta <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["quantityDelta"],
        message: "Uma entrada de stock deve ter quantidade positiva.",
      });
    }
    if (data.movementType === "outbound" && data.quantityDelta >= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["quantityDelta"],
        message: "Uma saída de stock deve ter variação negativa.",
      });
    }
    if (data.movementType === "correction" && !data.referenceMovementId) {
      ctx.addIssue({
        code: "custom",
        path: ["referenceMovementId"],
        message:
          "Uma correção tem de referenciar o movimento original no ledger.",
      });
    }
  });
