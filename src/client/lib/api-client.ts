import type { StoreSettings } from "@/src/shared/catalog-inventory-schemas.ts";
import type {
  AiQuotaMetric,
  ConversationChannel,
  ConversationStatus,
  DocumentType,
  InventoryMovementType,
  MessageDirection,
  MessageSenderType,
  OperationalInventoryMovementType,
  OrderStatus,
  PaymentStatus,
  ProductStatus,
  ProductUnit,
  StoreRole,
} from "@/src/shared/constants.ts";
import type { PendingConversationProposal } from "@/src/shared/conversations-ai-schemas.ts";
import type {
  CommercialHistoryEntryDto,
  CommercialHistoryEntryType,
  DocumentExtractionDto,
  DocumentSummaryDto,
} from "@/src/shared/documents-schemas.ts";
import type { Permission } from "@/src/shared/permissions.ts";

export interface PublicUserDto {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface StoreSummaryDto {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  settings: StoreSettings;
  role: StoreRole;
  permissions: Permission[];
}

export interface AuthSessionDto {
  user: PublicUserDto;
  csrfToken: string;
  activeStoreId: string | null;
  activeStore: StoreSummaryDto | null;
  stores: StoreSummaryDto[];
}

export interface StoreMemberDto {
  userId: string;
  email: string;
  displayName: string;
  role: StoreRole;
  joinedAt: string;
}

export interface StoreInvitationDto {
  id: string;
  storeId: string;
  storeName: string;
  email: string;
  role: StoreRole;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export interface CategoryDto {
  id: string;
  storeId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductVariantDto {
  id: string;
  storeId: string;
  productId: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  priceAoa: number;
  lowStockThreshold: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogProductDto {
  id: string;
  storeId: string;
  categoryId: string | null;
  categoryName: string | null;
  name: string;
  description: string;
  status: ProductStatus;
  variants: ProductVariantDto[];
  createdAt: string;
  updatedAt: string;
}

export interface InventoryBalanceDto {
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

export interface InventoryMovementDto {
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
  operatorDisplayName: string | null;
  productName: string;
  variantLabel: string;
  unit: ProductUnit;
  sku: string | null;
  createdAt: string;
}

export interface MovementPreviewDto {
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

export interface CustomerDto {
  id: string;
  storeId: string;
  displayName: string;
  phoneE164: string | null;
  whatsappId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderItemDto {
  id: string;
  storeId: string;
  orderId: string;
  variantId: string;
  quantity: number;
  unitPriceSnapshotAoa: number;
  subtotalAoa: number;
  productNameSnapshot: string;
  variantLabelSnapshot: string;
  unitSnapshot: ProductUnit;
}

export interface OrderDto {
  id: string;
  storeId: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  orderCode: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  totalAoa: number;
  notes: string;
  decisionReason: string | null;
  approvedByUserId: string | null;
  approvedByDisplayName: string | null;
  approvedAt: string | null;
  createdByUserId: string | null;
  createdByDisplayName: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  idempotencyKey: string | null;
  items: OrderItemDto[];
  createdAt: string;
  updatedAt: string;
}

export interface OrderStockWarningDto {
  variantId: string;
  productName: string;
  variantLabel: string;
  unit: ProductUnit;
  requestedQuantity: number;
  availableQuantity: number;
}

export interface MessageDto {
  id: string;
  storeId: string;
  conversationId: string;
  direction: MessageDirection;
  senderType: MessageSenderType;
  content: string;
  providerMessageId: string | null;
  createdAt: string;
}

export interface CustomerMemoryDto {
  id: string;
  storeId: string;
  customerId: string;
  preferencesJson: Record<string, unknown>;
  frequentVariantIds: string[];
  notesSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDto {
  id: string;
  storeId: string;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  merchantUserId: string | null;
  channel: ConversationChannel;
  status: ConversationStatus;
  activeContext: Record<string, unknown>;
  contextExpiresAt: string | null;
  contextExpired: boolean;
  memorySummary: string;
  pendingAction: PendingConversationProposal | null;
  handoffReason: string | null;
  lastMessageAt: string;
  retentionExpiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetailDto extends ConversationDto {
  messages: MessageDto[];
  customerMemory: CustomerMemoryDto | null;
}

export interface AiMetaDto {
  provider: string;
  model: string;
  usedFallback: boolean;
  fallbackReason: string | null;
  promptInjectionBlocked: boolean;
  quotaWarning: string | null;
  quotaExceeded: boolean;
  latencyMs: number;
  intent: string;
  confidence: number;
}

export interface UsageQuotaDto {
  id: string;
  storeId: string;
  metric: AiQuotaMetric;
  period: string;
  softLimit: number;
  hardLimit: number;
  currentUsage: number;
  updatedAt: string;
}

export interface AiUsageLogDto {
  id: string;
  storeId: string;
  provider: string;
  model: string;
  taskType: string;
  latencyMs: number;
  tokensIn: number;
  tokensOut: number;
  estimatedCostUsd: number;
  outcome: string;
  createdAt: string;
}

export interface AiUsageSummaryDto {
  activeProvider: {
    provider: string;
    model: string;
    mode: string;
  };
  periods: {
    daily: string;
    monthly: string;
  };
  quotas: UsageQuotaDto[];
  recentLogs: AiUsageLogDto[];
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly preview?: MovementPreviewDto;

  constructor(
    message: string,
    status: number,
    code: string,
    preview?: MovementPreviewDto,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.preview = preview;
  }
}

let inMemoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  const method = (options.method ?? "GET").toUpperCase();

  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (
    inMemoryCsrfToken &&
    ["POST", "PUT", "PATCH", "DELETE"].includes(method)
  ) {
    headers.set("X-CSRF-Token", inMemoryCsrfToken);
  }

  const response = await fetch(path, {
    ...options,
    headers,
    credentials: "include",
  });

  const data = (await response.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
    preview?: MovementPreviewDto;
    csrfToken?: string;
  } | null;

  if (!response.ok) {
    throw new ApiClientError(
      data?.error?.message ?? "Pedido falhou.",
      response.status,
      data?.error?.code ?? "REQUEST_FAILED",
      data?.preview,
    );
  }

  if (data && typeof data.csrfToken === "string") {
    inMemoryCsrfToken = data.csrfToken;
  }

  return data as T;
}

export const apiClient = {
  getMe: () => requestJson<AuthSessionDto>("/api/auth/me"),
  register: (body: { email: string; password: string; displayName: string }) =>
    requestJson<AuthSessionDto>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    requestJson<AuthSessionDto>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  logout: async () => {
    const res = await requestJson<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
    });
    inMemoryCsrfToken = null;
    return res;
  },
  requestPasswordReset: (email: string) =>
    requestJson<{ message: string }>("/api/auth/password-reset/request", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  confirmPasswordReset: (body: { token: string; newPassword: string }) =>
    requestJson<{ ok: boolean }>("/api/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  switchActiveStore: (storeId: string) =>
    requestJson<AuthSessionDto>("/api/auth/active-store", {
      method: "POST",
      body: JSON.stringify({ storeId }),
    }),
  createStore: (body: { name: string; timezone: string }) =>
    requestJson<{ store: StoreSummaryDto }>("/api/stores", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateStore: (
    storeId: string,
    body: {
      name?: string;
      timezone?: string;
      settings?: Partial<StoreSettings>;
    },
  ) =>
    requestJson<{ store: StoreSummaryDto }>(`/api/stores/${storeId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  listMembers: (storeId: string) =>
    requestJson<{
      members: StoreMemberDto[];
      pendingInvitations: StoreInvitationDto[];
    }>(`/api/stores/${storeId}/members`),
  inviteMember: (storeId: string, body: { email: string; role: StoreRole }) =>
    requestJson<{ invitation: StoreInvitationDto }>(
      `/api/stores/${storeId}/invitations`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  listPendingInvitations: () =>
    requestJson<{ invitations: StoreInvitationDto[] }>(
      "/api/stores/invitations/pending",
    ),
  acceptInvitationById: (invitationId: string) =>
    requestJson<{ storeId: string; storeName: string; role: StoreRole }>(
      `/api/stores/invitations/${invitationId}/accept`,
      { method: "POST" },
    ),
  updateMemberRole: (storeId: string, userId: string, role: StoreRole) =>
    requestJson<{ membership: { role: StoreRole } }>(
      `/api/stores/${storeId}/members/${userId}/role`,
      {
        method: "PATCH",
        body: JSON.stringify({ role }),
      },
    ),
  removeMember: (storeId: string, userId: string) =>
    requestJson<{ ok: boolean }>(`/api/stores/${storeId}/members/${userId}`, {
      method: "DELETE",
    }),
  getCatalog: (
    storeId: string,
    params?: { search?: string; categoryId?: string; status?: ProductStatus },
  ) => {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.categoryId) query.set("categoryId", params.categoryId);
    if (params?.status) query.set("status", params.status);
    const qs = query.toString();
    return requestJson<{
      categories: CategoryDto[];
      products: CatalogProductDto[];
    }>(`/api/stores/${storeId}/catalog${qs ? `?${qs}` : ""}`);
  },
  createCategory: (storeId: string, name: string) =>
    requestJson<{ category: CategoryDto }>(
      `/api/stores/${storeId}/catalog/categories`,
      {
        method: "POST",
        body: JSON.stringify({ name }),
      },
    ),
  deleteCategory: (storeId: string, categoryId: string) =>
    requestJson<{ ok: boolean }>(
      `/api/stores/${storeId}/catalog/categories/${categoryId}`,
      { method: "DELETE" },
    ),
  createProduct: (
    storeId: string,
    body: {
      categoryId?: string | null;
      name: string;
      description: string;
      status: ProductStatus;
      initialVariant?: {
        label: string;
        sku?: string | null;
        barcode?: string | null;
        unit: ProductUnit;
        priceAoa: number;
        lowStockThreshold?: number | null;
        isActive: boolean;
      };
    },
  ) =>
    requestJson<{
      product: CatalogProductDto;
      initialVariant: ProductVariantDto | null;
    }>(`/api/stores/${storeId}/catalog/products`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateProduct: (
    storeId: string,
    productId: string,
    body: {
      categoryId?: string | null;
      name?: string;
      description?: string;
      status?: ProductStatus;
    },
  ) =>
    requestJson<{ product: CatalogProductDto }>(
      `/api/stores/${storeId}/catalog/products/${productId}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  createVariant: (
    storeId: string,
    productId: string,
    body: {
      label: string;
      sku?: string | null;
      barcode?: string | null;
      unit: ProductUnit;
      priceAoa: number;
      lowStockThreshold?: number | null;
      isActive: boolean;
    },
  ) =>
    requestJson<{ variant: ProductVariantDto }>(
      `/api/stores/${storeId}/catalog/products/${productId}/variants`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  updateVariant: (
    storeId: string,
    variantId: string,
    body: {
      label?: string;
      sku?: string | null;
      barcode?: string | null;
      unit?: ProductUnit;
      priceAoa?: number;
      lowStockThreshold?: number | null;
      isActive?: boolean;
    },
  ) =>
    requestJson<{ variant: ProductVariantDto }>(
      `/api/stores/${storeId}/catalog/variants/${variantId}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  listInventoryBalances: (
    storeId: string,
    params?: { search?: string; lowStockOnly?: boolean },
  ) => {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.lowStockOnly) query.set("lowStockOnly", "true");
    const qs = query.toString();
    return requestJson<{ balances: InventoryBalanceDto[] }>(
      `/api/stores/${storeId}/inventory${qs ? `?${qs}` : ""}`,
    );
  },
  listInventoryMovements: (
    storeId: string,
    params?: {
      variantId?: string;
      movementType?: InventoryMovementType;
      limit?: number;
    },
  ) => {
    const query = new URLSearchParams();
    if (params?.variantId) query.set("variantId", params.variantId);
    if (params?.movementType) query.set("movementType", params.movementType);
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return requestJson<{ movements: InventoryMovementDto[] }>(
      `/api/stores/${storeId}/inventory/movements${qs ? `?${qs}` : ""}`,
    );
  },
  previewInventoryMovement: (
    storeId: string,
    body: {
      variantId: string;
      movementType: OperationalInventoryMovementType;
      quantityDelta: number;
      reason: string;
      referenceMovementId?: string | null;
    },
  ) =>
    requestJson<{ preview: MovementPreviewDto }>(
      `/api/stores/${storeId}/inventory/movements/preview`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  recordInventoryMovement: (
    storeId: string,
    body: {
      variantId: string;
      movementType: OperationalInventoryMovementType;
      quantityDelta: number;
      reason: string;
      referenceMovementId?: string | null;
      expectedPreviousBalance?: number | null;
      confirmed: boolean;
      idempotencyKey?: string;
    },
  ) =>
    requestJson<{
      movement: InventoryMovementDto;
      balance: { quantityOnHand: number; quantityReserved: number };
      idempotentReplay: boolean;
      preview: MovementPreviewDto;
    }>(`/api/stores/${storeId}/inventory/movements`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listCustomers: (storeId: string, params?: { search?: string }) => {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    const qs = query.toString();
    return requestJson<{ customers: CustomerDto[] }>(
      `/api/stores/${storeId}/customers${qs ? `?${qs}` : ""}`,
    );
  },
  createCustomer: (
    storeId: string,
    body: {
      displayName: string;
      phoneE164?: string | null;
      whatsappId?: string | null;
      notes?: string;
    },
  ) =>
    requestJson<{ customer: CustomerDto }>(`/api/stores/${storeId}/customers`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateCustomer: (
    storeId: string,
    customerId: string,
    body: {
      displayName?: string;
      phoneE164?: string | null;
      whatsappId?: string | null;
      notes?: string;
    },
  ) =>
    requestJson<{ customer: CustomerDto }>(
      `/api/stores/${storeId}/customers/${customerId}`,
      {
        method: "PATCH",
        body: JSON.stringify(body),
      },
    ),
  deleteCustomer: (storeId: string, customerId: string) =>
    requestJson<{ ok: boolean }>(
      `/api/stores/${storeId}/customers/${customerId}`,
      {
        method: "DELETE",
      },
    ),
  listOrders: (
    storeId: string,
    params?: { status?: OrderStatus; customerId?: string; search?: string },
  ) => {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.customerId) query.set("customerId", params.customerId);
    if (params?.search) query.set("search", params.search);
    const qs = query.toString();
    return requestJson<{ orders: OrderDto[] }>(
      `/api/stores/${storeId}/orders${qs ? `?${qs}` : ""}`,
    );
  },
  createOrder: (
    storeId: string,
    body: {
      customerId?: string | null;
      items: Array<{ variantId: string; quantity: number }>;
      notes?: string;
      idempotencyKey?: string;
    },
  ) =>
    requestJson<{
      order: OrderDto;
      stockWarnings: OrderStockWarningDto[];
      idempotentReplay: boolean;
    }>(`/api/stores/${storeId}/orders`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  approveOrder: (storeId: string, orderId: string, reason?: string) =>
    requestJson<{ order: OrderDto }>(
      `/api/stores/${storeId}/orders/${orderId}/approve`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      },
    ),
  rejectOrder: (storeId: string, orderId: string, reason: string) =>
    requestJson<{ order: OrderDto }>(
      `/api/stores/${storeId}/orders/${orderId}/reject`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      },
    ),
  completeOrder: (storeId: string, orderId: string, reason?: string) =>
    requestJson<{ order: OrderDto }>(
      `/api/stores/${storeId}/orders/${orderId}/complete`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      },
    ),
  cancelOrder: (storeId: string, orderId: string, reason: string) =>
    requestJson<{ order: OrderDto }>(
      `/api/stores/${storeId}/orders/${orderId}/cancel`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      },
    ),
  listConversations: (
    storeId: string,
    params?: {
      status?: ConversationStatus;
      channel?: ConversationChannel;
      customerId?: string;
    },
  ) => {
    const query = new URLSearchParams();
    if (params?.status) query.set("status", params.status);
    if (params?.channel) query.set("channel", params.channel);
    if (params?.customerId) query.set("customerId", params.customerId);
    const qs = query.toString();
    return requestJson<{ conversations: ConversationDto[] }>(
      `/api/stores/${storeId}/conversations${qs ? `?${qs}` : ""}`,
    );
  },
  createConversation: (
    storeId: string,
    body: {
      customerId?: string | null;
      channel: ConversationChannel;
      initialNotes?: string;
    },
  ) =>
    requestJson<{ conversation: ConversationDetailDto }>(
      `/api/stores/${storeId}/conversations`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  getConversation: (storeId: string, conversationId: string) =>
    requestJson<{ conversation: ConversationDetailDto }>(
      `/api/stores/${storeId}/conversations/${conversationId}`,
    ),
  sendConversationMessage: (
    storeId: string,
    conversationId: string,
    body: {
      content: string;
      senderMode: "customer" | "merchant" | "central_command";
      simulateOffline?: boolean;
    },
  ) =>
    requestJson<{
      conversation: ConversationDetailDto;
      aiMeta: AiMetaDto | null;
    }>(`/api/stores/${storeId}/conversations/${conversationId}/messages`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  confirmConversationProposal: (
    storeId: string,
    conversationId: string,
    body: { confirm: boolean; note?: string },
  ) =>
    requestJson<{ conversation: ConversationDetailDto }>(
      `/api/stores/${storeId}/conversations/${conversationId}/confirm`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  handoffConversation: (
    storeId: string,
    conversationId: string,
    reason?: string,
  ) =>
    requestJson<{ conversation: ConversationDetailDto }>(
      `/api/stores/${storeId}/conversations/${conversationId}/handoff`,
      {
        method: "POST",
        body: JSON.stringify({ reason }),
      },
    ),
  closeConversation: (storeId: string, conversationId: string) =>
    requestJson<{ conversation: ConversationDetailDto }>(
      `/api/stores/${storeId}/conversations/${conversationId}/close`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),
  runCentralReadQuery: (
    storeId: string,
    body: { content: string; simulateOffline?: boolean },
  ) =>
    requestJson<{ reply: string; aiMeta: AiMetaDto }>(
      `/api/stores/${storeId}/conversations/central-query`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  purgeExpiredConversations: (storeId: string) =>
    requestJson<{ purgedConversations: number }>(
      `/api/stores/${storeId}/conversations/retention/purge`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    ),
  getAiUsage: (storeId: string) =>
    requestJson<AiUsageSummaryDto>(`/api/stores/${storeId}/ai-usage`),
  updateAiQuota: (
    storeId: string,
    body: { metric: AiQuotaMetric; softLimit: number; hardLimit: number },
  ) =>
    requestJson<{ quota: UsageQuotaDto }>(
      `/api/stores/${storeId}/ai-usage/quotas`,
      {
        method: "PUT",
        body: JSON.stringify(body),
      },
    ),
  listDocuments: (storeId: string) =>
    requestJson<{ documents: DocumentSummaryDto[] }>(
      `/api/stores/${storeId}/documents`,
    ),
  uploadDocument: (
    storeId: string,
    body: {
      originalFilename: string;
      mimeType: string;
      docType: DocumentType;
      relatedOrderId?: string | null;
      contentBase64: string;
    },
  ) =>
    requestJson<{ document: DocumentSummaryDto }>(
      `/api/stores/${storeId}/documents`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
  getDocumentDetail: (storeId: string, documentId: string) =>
    requestJson<{
      document: DocumentSummaryDto;
      extractions: DocumentExtractionDto[];
    }>(`/api/stores/${storeId}/documents/${documentId}`),
  extractDocumentOcr: (
    storeId: string,
    documentId: string,
    body?: {
      hintIssuer?: string;
      hintReferenceNumber?: string;
      hintTotalAoa?: number;
    },
  ) =>
    requestJson<{
      document: DocumentSummaryDto;
      extraction: DocumentExtractionDto;
    }>(`/api/stores/${storeId}/documents/${documentId}/extract`, {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    }),
  reviewDocument: (
    storeId: string,
    documentId: string,
    body: {
      decision: "approved" | "rejected";
      note?: string;
      relatedOrderId?: string | null;
    },
  ) =>
    requestJson<{
      document: DocumentSummaryDto;
      orderPaymentUpdatedToPendingReview: boolean;
    }>(`/api/stores/${storeId}/documents/${documentId}/review`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  createDocumentSignedUrl: (
    storeId: string,
    documentId: string,
    expiresInSeconds = 60,
  ) =>
    requestJson<{ url: string; expiresAt: string }>(
      `/api/stores/${storeId}/documents/${documentId}/signed-url`,
      {
        method: "POST",
        body: JSON.stringify({ expiresInSeconds }),
      },
    ),
  getCommercialHistory: (
    storeId: string,
    params?: {
      type?: "all" | CommercialHistoryEntryType;
      search?: string;
      limit?: number;
    },
  ) => {
    const query = new URLSearchParams();
    if (params?.type) query.set("type", params.type);
    if (params?.search) query.set("search", params.search);
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return requestJson<{ entries: CommercialHistoryEntryDto[] }>(
      `/api/stores/${storeId}/commercial-history${qs ? `?${qs}` : ""}`,
    );
  },
};

export type {
  CommercialHistoryEntryDto,
  CommercialHistoryEntryType,
  DocumentExtractionDto,
  DocumentSummaryDto,
};
