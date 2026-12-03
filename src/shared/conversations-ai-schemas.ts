import { z } from "zod";
import {
  AI_INTENTS,
  AI_QUOTA_METRICS,
  CONVERSATION_CHANNELS,
  CONVERSATION_STATUSES,
} from "./constants.ts";

export const createConversationSchema = z.object({
  customerId: z
    .string()
    .uuid("Identificador de cliente inválido.")
    .nullable()
    .optional(),
  channel: z
    .enum(CONVERSATION_CHANNELS, {
      message: "Canal de conversa inválido.",
    })
    .default("simulator"),
  initialNotes: z
    .string()
    .trim()
    .max(500, "Notas iniciais demasiado longas.")
    .optional(),
});

export const sendConversationMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "A mensagem não pode estar vazia.")
    .max(2000, "A mensagem excede o limite de 2000 caracteres."),
  senderMode: z
    .enum(["customer", "merchant", "central_command"])
    .default("customer"),
  simulateOffline: z.boolean().default(false),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, "Chave de idempotência demasiado curta.")
    .max(120, "Chave de idempotência demasiado longa.")
    .optional(),
});

export const centralReadQuerySchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Indique a consulta pretendida.")
    .max(1000, "A consulta excede o limite de 1000 caracteres."),
  simulateOffline: z.boolean().default(false),
});

export const handoffConversationSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(2, "Indique o motivo do handoff humano.")
    .max(300, "Motivo demasiado longo.")
    .optional(),
});

export const confirmPendingActionSchema = z.object({
  confirm: z.boolean(),
  note: z.string().trim().max(300).optional(),
});

export const updateQuotaSchema = z
  .object({
    metric: z.enum(AI_QUOTA_METRICS, {
      message: "Métrica de quota inválida.",
    }),
    softLimit: z
      .number({ message: "Limite suave inválido." })
      .int("Limite suave deve ser inteiro.")
      .min(0, "Limite suave não pode ser negativo.")
      .max(100_000_000, "Limite suave excede o máximo."),
    hardLimit: z
      .number({ message: "Limite rígido inválido." })
      .int("Limite rígido deve ser inteiro.")
      .min(0, "Limite rígido não pode ser negativo.")
      .max(100_000_000, "Limite rígido excede o máximo."),
  })
  .superRefine((data, ctx) => {
    if (data.hardLimit < data.softLimit) {
      ctx.addIssue({
        code: "custom",
        path: ["hardLimit"],
        message: "O limite rígido deve ser igual ou superior ao limite suave.",
      });
    }
  });

export const aiProposedOrderItemSchema = z.object({
  variantId: z.string().uuid(),
  quantity: z.number().finite().positive().max(1_000_000),
});

export const aiProposedInventoryMoveSchema = z.object({
  variantId: z.string().uuid(),
  movementType: z.enum(["inbound", "outbound"]),
  quantity: z.number().finite().positive().max(1_000_000),
  reason: z.string().trim().min(2).max(200),
});

export const aiProposedOrderApprovalSchema = z.object({
  orderId: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
  reason: z.string().trim().max(200).optional(),
});

export const aiStructuredDecisionSchema = z.object({
  intent: z.enum(AI_INTENTS),
  confidence: z.number().min(0).max(1),
  reply: z.string().trim().min(1).max(2000),
  needsClarification: z.boolean().default(false),
  clarificationQuestion: z.string().trim().max(400).nullable().default(null),
  referencedVariantIds: z.array(z.string().uuid()).max(10).default([]),
  proposedOrderItems: z.array(aiProposedOrderItemSchema).max(20).default([]),
  proposedInventoryMove: aiProposedInventoryMoveSchema.nullable().default(null),
  proposedOrderDecision: aiProposedOrderApprovalSchema.nullable().default(null),
  memorySummaryUpdate: z.string().trim().max(400).nullable().default(null),
});

export type AiStructuredDecision = z.infer<typeof aiStructuredDecisionSchema>;

export const pendingProposalSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("create_pending_order"),
    summary: z.string(),
    customerId: z.string().uuid().nullable(),
    items: z
      .array(
        z.object({
          variantId: z.string().uuid(),
          productName: z.string(),
          variantLabel: z.string(),
          unit: z.string(),
          quantity: z.number().positive(),
          unitPriceAoa: z.number().min(0),
          subtotalAoa: z.number().min(0),
        }),
      )
      .min(1),
    estimatedTotalAoa: z.number().min(0),
    createdAt: z.string(),
  }),
  z.object({
    kind: z.literal("inventory_movement"),
    summary: z.string(),
    variantId: z.string().uuid(),
    productName: z.string(),
    variantLabel: z.string(),
    unit: z.string(),
    movementType: z.enum(["inbound", "outbound"]),
    quantityDelta: z.number(),
    reason: z.string(),
    createdAt: z.string(),
  }),
  z.object({
    kind: z.literal("order_decision"),
    summary: z.string(),
    orderId: z.string().uuid(),
    orderCode: z.string(),
    decision: z.enum(["approve", "reject"]),
    reason: z.string(),
    createdAt: z.string(),
  }),
]);

export type PendingConversationProposal = z.infer<typeof pendingProposalSchema>;

export const conversationFilterSchema = z.object({
  status: z.enum(CONVERSATION_STATUSES).optional(),
  channel: z.enum(CONVERSATION_CHANNELS).optional(),
  customerId: z.string().uuid().optional(),
});
