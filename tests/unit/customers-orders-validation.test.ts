import { describe, expect, it } from "vitest";
import {
  ALLOWED_ORDER_TRANSITIONS,
  PAYMENT_STATUSES,
} from "../../src/shared/constants.ts";
import {
  createCustomerSchema,
  createOrderSchema,
  requiredReasonOrderDecisionSchema,
} from "../../src/shared/customers-orders-schemas.ts";

describe("Validação de clientes, encomendas e contratos partilhados", () => {
  it("normaliza e valida telefone E.164 e campos de cliente", () => {
    const valid = createCustomerSchema.safeParse({
      displayName: "Cliente Sintético Luanda",
      phoneE164: "+244 900 123 456",
      whatsappId: "wa-sintetico-1",
      notes: "Entrega ao domicílio",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.phoneE164).toBe("+244900123456");
    }

    const invalidPhone = createCustomerSchema.safeParse({
      displayName: "Cliente Inválido",
      phoneE164: "900123456",
    });
    expect(invalidPhone.success).toBe(false);
  });

  it("rejeita encomendas sem itens, com quantidades inválidas ou variantes repetidas", () => {
    const variantA = "11111111-1111-4111-8111-111111111111";

    expect(createOrderSchema.safeParse({ items: [] }).success).toBe(false);

    expect(
      createOrderSchema.safeParse({
        items: [{ variantId: variantA, quantity: 0 }],
      }).success,
    ).toBe(false);

    expect(
      createOrderSchema.safeParse({
        items: [
          { variantId: variantA, quantity: 1 },
          { variantId: variantA, quantity: 2 },
        ],
      }).success,
    ).toBe(false);

    expect(
      requiredReasonOrderDecisionSchema.safeParse({ reason: "ok" }).success,
    ).toBe(false);
  });

  it("mantém a máquina de estados e estados de pagamento alinhados com o SQL", () => {
    expect(ALLOWED_ORDER_TRANSITIONS.pending).toEqual([
      "approved",
      "rejected",
      "cancelled",
    ]);
    expect(ALLOWED_ORDER_TRANSITIONS.approved).toEqual([
      "completed",
      "cancelled",
    ]);
    expect(ALLOWED_ORDER_TRANSITIONS.rejected).toEqual([]);
    expect(ALLOWED_ORDER_TRANSITIONS.completed).toEqual([]);
    expect(ALLOWED_ORDER_TRANSITIONS.cancelled).toEqual([]);

    expect(PAYMENT_STATUSES).toEqual([
      "unpaid",
      "pending_review",
      "confirmed",
      "refunded",
    ]);
  });
});
