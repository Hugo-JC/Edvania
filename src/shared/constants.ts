export const DEFAULT_CURRENCY = "AOA" as const;
export const CURRENCY_SYMBOL = "Kz" as const;
export const DEFAULT_TIMEZONE = "Africa/Luanda" as const;
export const DEFAULT_LOCALE = "pt-AO" as const;

export const STORE_ROLES = ["owner", "manager", "staff", "viewer"] as const;
export type StoreRole = (typeof STORE_ROLES)[number];

export const ORDER_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "completed",
  "cancelled",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ALLOWED_ORDER_TRANSITIONS: Record<
  OrderStatus,
  readonly OrderStatus[]
> = {
  pending: ["approved", "rejected", "cancelled"],
  approved: ["completed", "cancelled"],
  rejected: [],
  completed: [],
  cancelled: [],
};

export const PAYMENT_STATUSES = [
  "unpaid",
  "pending_review",
  "confirmed",
  "refunded",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DOCUMENT_STATUSES = [
  "uploaded",
  "extracted",
  "pending_review",
  "approved",
  "rejected",
] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];

export const DOCUMENT_TYPES = [
  "invoice",
  "receipt",
  "purchase_note",
  "payment_proof",
  "other",
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const OCR_PROVIDER_MODES = ["auto", "mock"] as const;
export type OcrProviderMode = (typeof OCR_PROVIDER_MODES)[number];

export const PRODUCT_STATUSES = ["active", "draft", "archived"] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const PRODUCT_UNITS = [
  "un",
  "kg",
  "g",
  "l",
  "ml",
  "caixa",
  "saco",
  "fardo",
  "embalagem",
  "garrafa",
  "lata",
  "par",
  "m",
] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

export const DISCRETE_PRODUCT_UNITS: readonly ProductUnit[] = [
  "un",
  "caixa",
  "saco",
  "fardo",
  "embalagem",
  "garrafa",
  "lata",
  "par",
];

export function isDiscreteProductUnit(unit: ProductUnit): boolean {
  return DISCRETE_PRODUCT_UNITS.includes(unit);
}

export const OPERATIONAL_INVENTORY_MOVEMENT_TYPES = [
  "inbound",
  "outbound",
  "adjustment",
  "correction",
] as const;
export type OperationalInventoryMovementType =
  (typeof OPERATIONAL_INVENTORY_MOVEMENT_TYPES)[number];

export const ALL_INVENTORY_MOVEMENT_TYPES = [
  ...OPERATIONAL_INVENTORY_MOVEMENT_TYPES,
  "sale",
  "reservation_release",
] as const;
export type InventoryMovementType =
  (typeof ALL_INVENTORY_MOVEMENT_TYPES)[number];

export const CONVERSATION_CHANNELS = [
  "whatsapp",
  "central_whatsapp",
  "simulator",
] as const;
export type ConversationChannel = (typeof CONVERSATION_CHANNELS)[number];

export const CONVERSATION_STATUSES = [
  "open",
  "awaiting_confirmation",
  "handoff",
  "closed",
] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const MESSAGE_DIRECTIONS = ["inbound", "outbound"] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

export const MESSAGE_SENDER_TYPES = [
  "customer",
  "merchant",
  "ai",
  "system",
] as const;
export type MessageSenderType = (typeof MESSAGE_SENDER_TYPES)[number];

export const AI_PROVIDER_MODES = ["auto", "mock", "gemini"] as const;
export type AiProviderMode = (typeof AI_PROVIDER_MODES)[number];

export const AI_INTENTS = [
  "catalog_query",
  "stock_check",
  "order_intent",
  "order_status",
  "merchant_command",
  "clarification",
  "handoff",
  "out_of_scope",
] as const;
export type AiIntent = (typeof AI_INTENTS)[number];

export const AI_QUOTA_METRICS = [
  "ai_requests_daily",
  "ai_tokens_monthly",
] as const;
export type AiQuotaMetric = (typeof AI_QUOTA_METRICS)[number];

export const DEFAULT_CONTEXT_TTL_HOURS = 24;
export const DEFAULT_MESSAGE_RETENTION_DAYS = 90;
