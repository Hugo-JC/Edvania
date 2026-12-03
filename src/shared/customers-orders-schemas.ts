import { z } from "zod";
import { roundQuantity } from "./catalog-inventory-schemas.ts";

const E164_REGEX = /^\+[1-9]\d{6,14}$/;

export function normalizePhoneE164(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  const compact = value.trim().replace(/[\s()-]+/g, "");
  return compact.length === 0 ? null : compact;
}

export function normalizeOptionalText(
  value: string | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

const optionalPhoneSchema = z
  .string()
  .max(32, "Telefone demasiado longo.")
  .nullable()
  .optional()
  .transform((val) => normalizePhoneE164(val))
  .refine(
    (val) => val === null || E164_REGEX.test(val),
    "Indique um telefone em formato internacional E.164 (ex.: +244900000000).",
  );

const optionalWhatsappSchema = z
  .string()
  .max(64, "Identificador WhatsApp demasiado longo.")
  .nullable()
  .optional()
  .transform((val) => normalizeOptionalText(val))
  .refine(
    (val) => val === null || val.length >= 3,
    "O identificador WhatsApp deve ter pelo menos 3 caracteres.",
  );

export const createCustomerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "O nome do cliente deve ter pelo menos 2 caracteres.")
    .max(120, "O nome do cliente deve ter no máximo 120 caracteres."),
  phoneE164: optionalPhoneSchema,
  whatsappId: optionalWhatsappSchema,
  notes: z
    .string()
    .trim()
    .max(500, "As notas não podem exceder 500 caracteres.")
    .optional()
    .default(""),
});

export const updateCustomerSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .min(2, "O nome do cliente deve ter pelo menos 2 caracteres.")
      .max(120, "O nome do cliente deve ter no máximo 120 caracteres.")
      .optional(),
    phoneE164: optionalPhoneSchema,
    whatsappId: optionalWhatsappSchema,
    notes: z
      .string()
      .trim()
      .max(500, "As notas não podem exceder 500 caracteres.")
      .optional(),
  })
  .refine(
    (data) =>
      data.displayName !== undefined ||
      data.phoneE164 !== undefined ||
      data.whatsappId !== undefined ||
      data.notes !== undefined,
    { message: "Indique pelo menos um campo para atualizar." },
  );

export const orderItemInputSchema = z.object({
  variantId: z.string().uuid("Variante inválida."),
  quantity: z.coerce
    .number()
    .finite("Quantidade inválida.")
    .positive("A quantidade deve ser superior a zero.")
    .max(1_000_000, "Quantidade acima do limite permitido.")
    .transform((n) => roundQuantity(n)),
});

export const createOrderSchema = z.object({
  customerId: z.string().uuid("Cliente inválido.").nullable().optional(),
  items: z
    .array(orderItemInputSchema)
    .min(1, "A encomenda deve incluir pelo menos um item.")
    .max(50, "A encomenda excede o máximo de 50 itens.")
    .refine((items) => {
      const ids = items.map((i) => i.variantId);
      return new Set(ids).size === ids.length;
    }, "Não repita a mesma variante em linhas separadas; some a quantidade numa única linha."),
  notes: z
    .string()
    .trim()
    .max(500, "As notas não podem exceder 500 caracteres.")
    .optional()
    .default(""),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Chave de idempotência inválida.")
    .max(120, "Chave de idempotência demasiado longa.")
    .optional(),
});

export const optionalOrderDecisionSchema = z.object({
  reason: z
    .string()
    .trim()
    .max(300, "O motivo não pode exceder 300 caracteres.")
    .optional(),
});

export const requiredReasonOrderDecisionSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Indique o motivo (mínimo 3 caracteres).")
    .max(300, "O motivo não pode exceder 300 caracteres."),
});
