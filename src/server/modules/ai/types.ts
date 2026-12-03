import type {
  AiQuotaMetric,
  ConversationChannel,
  ProductUnit,
  StoreRole,
} from "../../../shared/constants.ts";
import type { AiStructuredDecision } from "../../../shared/conversations-ai-schemas.ts";

export interface CatalogGroundingItem {
  variantId: string;
  productId: string;
  productName: string;
  variantLabel: string;
  sku: string | null;
  unit: ProductUnit;
  priceAoa: number;
  availableQuantity: number;
  isSellable: boolean;
}

export interface OrderGroundingItem {
  orderId: string;
  orderCode: string;
  status: string;
  paymentStatus: string;
  totalAoa: number;
  customerId: string | null;
  customerName: string | null;
}

export interface AiRecentMessage {
  direction: "inbound" | "outbound";
  senderType: "customer" | "merchant" | "ai" | "system";
  content: string;
  createdAt: string;
}

export interface AiGatewayRequest {
  storeId: string;
  storeName: string;
  actorUserId: string;
  actorRole: StoreRole;
  channel: ConversationChannel;
  senderMode: "customer" | "merchant" | "central_command";
  normalizedMessage: string;
  recentMessages: AiRecentMessage[];
  activeContext: Record<string, unknown>;
  customerMemorySummary: string;
  catalog: CatalogGroundingItem[];
  recentOrders: OrderGroundingItem[];
  simulateOffline?: boolean;
}

export interface AiProviderResponse {
  decision: AiStructuredDecision;
  tokensIn: number;
  tokensOut: number;
  estimatedCostUsd: number;
}

export interface AIProvider {
  readonly providerName: string;
  readonly modelName: string;
  generateDecision(req: AiGatewayRequest): Promise<AiProviderResponse>;
}

export interface AiGatewayResult {
  decision: AiStructuredDecision;
  provider: string;
  model: string;
  usedFallback: boolean;
  fallbackReason: string | null;
  promptInjectionBlocked: boolean;
  quotaWarning: string | null;
  quotaExceeded: boolean;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
}

export interface AiUsageLogRecord {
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

export interface UsageQuotaRecord {
  id: string;
  storeId: string;
  metric: AiQuotaMetric;
  period: string;
  softLimit: number;
  hardLimit: number;
  currentUsage: number;
  updatedAt: string;
}

export interface QuotaCheckResult {
  allowed: boolean;
  exceededMetric: AiQuotaMetric | null;
  warningMetrics: AiQuotaMetric[];
  quotas: UsageQuotaRecord[];
}

export interface AiUsageRepository {
  listQuotas(
    actorUserId: string,
    storeId: string,
    periods: { daily: string; monthly: string },
  ): Promise<UsageQuotaRecord[]>;
  updateQuota(
    actorUserId: string,
    input: {
      storeId: string;
      metric: AiQuotaMetric;
      period: string;
      softLimit: number;
      hardLimit: number;
    },
  ): Promise<UsageQuotaRecord>;
  listUsageLogs(
    actorUserId: string,
    storeId: string,
    limit?: number,
  ): Promise<AiUsageLogRecord[]>;
  checkQuota(
    storeId: string,
    periods: { daily: string; monthly: string },
  ): Promise<QuotaCheckResult>;
  recordUsageAndConsume(input: {
    storeId: string;
    periods: { daily: string; monthly: string };
    provider: string;
    model: string;
    taskType: string;
    latencyMs: number;
    tokensIn: number;
    tokensOut: number;
    estimatedCostUsd: number;
    outcome: string;
    consumeQuota: boolean;
  }): Promise<{
    log: AiUsageLogRecord;
    warningMetrics: AiQuotaMetric[];
    exceededMetric: AiQuotaMetric | null;
  }>;
}
