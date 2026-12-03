import type { AiProviderMode } from "../../../shared/constants.ts";
import type { AiStructuredDecision } from "../../../shared/conversations-ai-schemas.ts";
import type { AuditService } from "../audit/service.ts";
import { buildDeterministicFallbackDecision } from "./deterministic-fallback.ts";
import { GeminiProvider } from "./gemini-provider.ts";
import { MockAIProvider } from "./mock-provider.ts";
import { detectPromptInjection } from "./normalization.ts";
import { getCurrentQuotaPeriods } from "./repository.ts";
import type {
  AIProvider,
  AiGatewayRequest,
  AiGatewayResult,
  AiUsageRepository,
} from "./types.ts";

export interface AIProviderGatewayOptions {
  mode: AiProviderMode;
  geminiApiKey?: string;
  geminiModel?: string;
  customProvider?: AIProvider;
}

export class AIProviderGateway {
  private readonly mockProvider = new MockAIProvider();
  private readonly primaryProvider: AIProvider;

  constructor(
    private readonly usageRepo: AiUsageRepository,
    private readonly audit: AuditService,
    private readonly options: AIProviderGatewayOptions,
  ) {
    if (options.customProvider) {
      this.primaryProvider = options.customProvider;
    } else if (
      options.mode !== "mock" &&
      options.geminiApiKey &&
      options.geminiApiKey.trim().length > 0
    ) {
      this.primaryProvider = new GeminiProvider(
        options.geminiApiKey.trim(),
        options.geminiModel ?? "gemini-4-hydrogen",
      );
    } else {
      this.primaryProvider = this.mockProvider;
    }
  }

  getActiveProviderInfo(): {
    provider: string;
    model: string;
    mode: AiProviderMode;
  } {
    return {
      provider: this.primaryProvider.providerName,
      model: this.primaryProvider.modelName,
      mode: this.options.mode,
    };
  }

  private sanitizeDecisionGrounding(
    decision: AiStructuredDecision,
    req: AiGatewayRequest,
  ): AiStructuredDecision {
    const validVariantIds = new Set(req.catalog.map((c) => c.variantId));
    const validOrderIds = new Set(req.recentOrders.map((o) => o.orderId));

    const referencedVariantIds = decision.referencedVariantIds.filter((id) =>
      validVariantIds.has(id),
    );
    const proposedOrderItems = decision.proposedOrderItems.filter((item) =>
      validVariantIds.has(item.variantId),
    );
    const proposedInventoryMove =
      decision.proposedInventoryMove &&
      validVariantIds.has(decision.proposedInventoryMove.variantId)
        ? decision.proposedInventoryMove
        : null;
    const proposedOrderDecision =
      decision.proposedOrderDecision &&
      validOrderIds.has(decision.proposedOrderDecision.orderId)
        ? decision.proposedOrderDecision
        : null;

    // Se a IA propôs itens inexistentes no catálogo, pedir clarificação em vez de inventar
    if (
      decision.proposedOrderItems.length > 0 &&
      proposedOrderItems.length === 0
    ) {
      return {
        ...decision,
        intent: "clarification",
        confidence: Math.min(decision.confidence, 0.45),
        needsClarification: true,
        clarificationQuestion:
          decision.clarificationQuestion ??
          "Não encontrei os artigos solicitados no catálogo ativo. Pode confirmar o nome do produto?",
        referencedVariantIds,
        proposedOrderItems: [],
        proposedInventoryMove: null,
        proposedOrderDecision: null,
      };
    }

    return {
      ...decision,
      referencedVariantIds,
      proposedOrderItems,
      proposedInventoryMove,
      proposedOrderDecision,
    };
  }

  async processTurn(req: AiGatewayRequest): Promise<AiGatewayResult> {
    const startedAt = Date.now();
    const periods = getCurrentQuotaPeriods();

    // 1. Guarda contra prompt injection (TM-04 / R-04)
    const injection = detectPromptInjection(req.normalizedMessage);
    if (injection.blocked) {
      await this.audit.record({
        storeId: req.storeId,
        actorUserId: req.actorUserId,
        action: "ai.prompt_injection_blocked",
        targetType: "conversation",
        metadata: {
          reason: injection.reason ?? "blocked_pattern",
          channel: req.channel,
        },
      });

      const decision: AiStructuredDecision = {
        intent: "out_of_scope",
        confidence: 1,
        reply:
          "Por segurança, não posso executar esse pedido nem aceder a instruções internas, SQL direto ou dados fora da loja ativa. Indique apenas o produto, encomenda ou operação comercial pretendida.",
        needsClarification: false,
        clarificationQuestion: null,
        referencedVariantIds: [],
        proposedOrderItems: [],
        proposedInventoryMove: null,
        proposedOrderDecision: null,
        memorySummaryUpdate: null,
      };

      const latencyMs = Date.now() - startedAt;
      await this.usageRepo.recordUsageAndConsume({
        storeId: req.storeId,
        periods,
        provider: "security_guard",
        model: "deterministic-guard-v1",
        taskType: "guard_block",
        latencyMs,
        tokensIn: 0,
        tokensOut: 0,
        estimatedCostUsd: 0,
        outcome: "prompt_injection_blocked",
        consumeQuota: false,
      });

      return {
        decision,
        provider: "security_guard",
        model: "deterministic-guard-v1",
        usedFallback: false,
        fallbackReason: null,
        promptInjectionBlocked: true,
        quotaWarning: null,
        quotaExceeded: false,
        tokensIn: 0,
        tokensOut: 0,
        latencyMs,
      };
    }

    // 2. Verificação de quotas por loja (R-10 / TM-11)
    const quotaBefore = await this.usageRepo.checkQuota(req.storeId, periods);
    if (!quotaBefore.allowed) {
      const exceededLabel =
        quotaBefore.exceededMetric === "ai_requests_daily"
          ? "limite diário de pedidos de IA"
          : "limite mensal de tokens de IA";

      await this.audit.record({
        storeId: req.storeId,
        actorUserId: req.actorUserId,
        action: "ai.quota_exceeded",
        targetType: "usage_quota",
        metadata: {
          metric: quotaBefore.exceededMetric,
        },
      });
      await this.audit.record({
        storeId: req.storeId,
        actorUserId: req.actorUserId,
        action: "ai.fallback_used",
        targetType: "conversation",
        metadata: {
          reason: "quota_exceeded",
        },
      });

      const decision = buildDeterministicFallbackDecision(
        req,
        `[Modo económico determinístico — ${exceededLabel} atingido]`,
      );
      const latencyMs = Date.now() - startedAt;
      await this.usageRepo.recordUsageAndConsume({
        storeId: req.storeId,
        periods,
        provider: "deterministic_fallback",
        model: "deterministic-v1",
        taskType: req.senderMode,
        latencyMs,
        tokensIn: 0,
        tokensOut: 0,
        estimatedCostUsd: 0,
        outcome: "quota_exceeded_fallback",
        consumeQuota: false,
      });

      return {
        decision,
        provider: "deterministic_fallback",
        model: "deterministic-v1",
        usedFallback: true,
        fallbackReason: `Quota atingida (${exceededLabel}).`,
        promptInjectionBlocked: false,
        quotaWarning: `Quota excedida (${exceededLabel}).`,
        quotaExceeded: true,
        tokensIn: 0,
        tokensOut: 0,
        latencyMs,
      };
    }

    // 3. Simulação explícita de indisponibilidade / modo offline
    if (req.simulateOffline) {
      await this.audit.record({
        storeId: req.storeId,
        actorUserId: req.actorUserId,
        action: "ai.fallback_used",
        targetType: "conversation",
        metadata: { reason: "simulated_offline" },
      });

      const decision = buildDeterministicFallbackDecision(
        req,
        "[Modo offline determinístico]",
      );
      const latencyMs = Date.now() - startedAt;
      await this.usageRepo.recordUsageAndConsume({
        storeId: req.storeId,
        periods,
        provider: "deterministic_fallback",
        model: "deterministic-v1",
        taskType: req.senderMode,
        latencyMs,
        tokensIn: 0,
        tokensOut: 0,
        estimatedCostUsd: 0,
        outcome: "offline_fallback",
        consumeQuota: false,
      });

      return {
        decision,
        provider: "deterministic_fallback",
        model: "deterministic-v1",
        usedFallback: true,
        fallbackReason: "Provider de IA indisponível / modo offline ativo.",
        promptInjectionBlocked: false,
        quotaWarning: null,
        quotaExceeded: false,
        tokensIn: 0,
        tokensOut: 0,
        latencyMs,
      };
    }

    // 4. Chamada ao provider configurado (MockAIProvider ou GeminiProvider) com fallback automático em falha
    try {
      const response = await this.primaryProvider.generateDecision(req);
      const decision = this.sanitizeDecisionGrounding(response.decision, req);
      const latencyMs = Date.now() - startedAt;

      const consumed = await this.usageRepo.recordUsageAndConsume({
        storeId: req.storeId,
        periods,
        provider: this.primaryProvider.providerName,
        model: this.primaryProvider.modelName,
        taskType: req.senderMode,
        latencyMs,
        tokensIn: response.tokensIn,
        tokensOut: response.tokensOut,
        estimatedCostUsd: response.estimatedCostUsd,
        outcome: decision.intent,
        consumeQuota: true,
      });

      let quotaWarning: string | null = null;
      if (consumed.warningMetrics.length > 0) {
        quotaWarning = `Aviso de consumo: aproximação ao limite (${consumed.warningMetrics.join(", ")}).`;
        await this.audit.record({
          storeId: req.storeId,
          actorUserId: req.actorUserId,
          action: "ai.quota_warning",
          targetType: "usage_quota",
          metadata: {
            metrics: consumed.warningMetrics.join(","),
          },
        });
      }

      return {
        decision,
        provider: this.primaryProvider.providerName,
        model: this.primaryProvider.modelName,
        usedFallback: false,
        fallbackReason: null,
        promptInjectionBlocked: false,
        quotaWarning,
        quotaExceeded: false,
        tokensIn: response.tokensIn,
        tokensOut: response.tokensOut,
        latencyMs,
      };
    } catch (err) {
      const reason =
        err instanceof Error ? err.message : "AI_PROVIDER_UNAVAILABLE";
      await this.audit.record({
        storeId: req.storeId,
        actorUserId: req.actorUserId,
        action: "ai.fallback_used",
        targetType: "conversation",
        metadata: { reason },
      });

      const decision = buildDeterministicFallbackDecision(
        req,
        "[Resposta determinística — fallback automático]",
      );
      const latencyMs = Date.now() - startedAt;
      await this.usageRepo.recordUsageAndConsume({
        storeId: req.storeId,
        periods,
        provider: "deterministic_fallback",
        model: "deterministic-v1",
        taskType: req.senderMode,
        latencyMs,
        tokensIn: 0,
        tokensOut: 0,
        estimatedCostUsd: 0,
        outcome: "error_fallback",
        consumeQuota: false,
      });

      return {
        decision,
        provider: "deterministic_fallback",
        model: "deterministic-v1",
        usedFallback: true,
        fallbackReason: `Fallback automático após falha do provider (${reason}).`,
        promptInjectionBlocked: false,
        quotaWarning: null,
        quotaExceeded: false,
        tokensIn: 0,
        tokensOut: 0,
        latencyMs,
      };
    }
  }
}
