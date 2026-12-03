import { describe, expect, it } from "vitest";
import { updateStoreSchema } from "../../src/shared/auth-schemas.ts";
import {
  createProductSchema,
  hasValidUnitPrecision,
  inventoryMovementRequestSchema,
  normalizeOptionalCode,
  storeSettingsSchema,
} from "../../src/shared/catalog-inventory-schemas.ts";

describe("Validação de catálogo, unidades, configurações de loja e movimentos", () => {
  it("impõe precisão inteira em unidades discretas e até 3 decimais em unidades contínuas", () => {
    expect(hasValidUnitPrecision(5, "un")).toBe(true);
    expect(hasValidUnitPrecision(1.5, "un")).toBe(false);
    expect(hasValidUnitPrecision(2.25, "saco")).toBe(false);

    expect(hasValidUnitPrecision(1.25, "kg")).toBe(true);
    expect(hasValidUnitPrecision(0.125, "l")).toBe(true);
    expect(hasValidUnitPrecision(0.1254, "kg")).toBe(false);
  });

  it("valida preços em AOA, normaliza códigos opcionais e aceita configurações de loja válidas", () => {
    expect(normalizeOptionalCode("  ")).toBeNull();
    expect(normalizeOptionalCode(" SKU-01 ")).toBe("SKU-01");

    const invalidPrice = createProductSchema.safeParse({
      name: "Arroz 25kg",
      initialVariant: {
        label: "Saco 25kg",
        unit: "saco",
        priceAoa: 100.123,
        isActive: true,
      },
    });
    expect(invalidPrice.success).toBe(false);

    const invalidTz = updateStoreSchema.safeParse({
      timezone: "Mars/Olympus",
    });
    expect(invalidTz.success).toBe(false);

    const validSettings = storeSettingsSchema.parse({
      contactPhone: "+244 923 000 000",
      defaultLowStockThreshold: 8,
      sensitiveInboundThreshold: 40,
      requireConfirmationForOutbound: true,
    });
    expect(validSettings.defaultLowStockThreshold).toBe(8);
  });

  it("valida regras direcionais e referência obrigatória em correções", () => {
    const variantId = "11111111-1111-4111-8111-111111111111";

    expect(
      inventoryMovementRequestSchema.safeParse({
        variantId,
        movementType: "inbound",
        quantityDelta: -3,
        reason: "Erro",
      }).success,
    ).toBe(false);

    expect(
      inventoryMovementRequestSchema.safeParse({
        variantId,
        movementType: "outbound",
        quantityDelta: 3,
        reason: "Erro",
      }).success,
    ).toBe(false);

    expect(
      inventoryMovementRequestSchema.safeParse({
        variantId,
        movementType: "correction",
        quantityDelta: -2,
        reason: "Sem referência",
      }).success,
    ).toBe(false);

    expect(
      inventoryMovementRequestSchema.safeParse({
        variantId,
        movementType: "correction",
        quantityDelta: -2,
        reason: "Compensar entrada duplicada",
        referenceMovementId: "22222222-2222-4222-8222-222222222222",
        confirmed: true,
      }).success,
    ).toBe(true);
  });
});
