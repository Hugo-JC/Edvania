import {
  hasValidUnitPrecision,
  roundAoa,
  roundQuantity,
} from "../../../shared/catalog-inventory-schemas.ts";
import {
  type AiQuotaMetric,
  type ConversationChannel,
  type ConversationStatus,
  CURRENCY_SYMBOL,
  type StoreRole,
} from "../../../shared/constants.ts";
import type { PendingConversationProposal } from "../../../shared/conversations-ai-schemas.ts";
import { roleHasPermission } from "../../../shared/permissions.ts";
import { AppError } from "../../app.ts";
import type { AIProviderGateway } from "../ai/gateway.ts";
import { normalizeInboundMessage } from "../ai/normalization.ts";
import { getCurrentQuotaPeriods } from "../ai/repository.ts";
import type {
  AiGatewayResult,
  AiUsageLogRecord,
  AiUsageRepository,
  CatalogGroundingItem,
  OrderGroundingItem,
  UsageQuotaRecord,
} from "../ai/types.ts";
import type { AuditService } from "../audit/service.ts";
import type { CatalogService } from "../catalog/service.ts";
import type { CustomerRepository } from "../customers/types.ts";
import type { StoreRecord } from "../identity/types.ts";
import type { InventoryService } from "../inventory/service.ts";
import type { OrderService } from "../orders/service.ts";
import type {
  ConversationDetailView,
  ConversationRecord,
  ConversationRepository,
  ConversationView,
  CustomerMemoryRecord,
} from "./types.ts";

function formatAoa(amount: number): string {
  return `${new Intl.NumberFormat("pt-AO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} ${CURRENCY_SYMBOL}`;
}

export interface ProcessTurnResult {
  conversation: ConversationDetailView;
  aiMeta: {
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
  } | null;
}

export interface CentralReadQueryResult {
  reply: string;
  aiMeta: {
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
  };
}

export class ConversationEngine {
  constructor(
    private readonly conversationRepo: ConversationRepository,
    private readonly aiGateway: AIProviderGateway,
    private readonly aiUsageRepo: AiUsageRepository,
    private readonly customerRepo: CustomerRepository,
    private readonly catalogService: CatalogService,
    private readonly inventoryService: InventoryService,
    private readonly orderService: OrderService,
    private readonly audit: AuditService,
  ) {}

  private computeExpirations(store: StoreRecord, now = new Date()) {
    const contextMs =
      store.settings.conversationContextTtlHours * 60 * 60 * 1000;
    const retentionMs =
      store.settings.messageRetentionDays * 24 * 60 * 60 * 1000;
    return {
      contextExpiresAt: new Date(now.getTime() + contextMs).toISOString(),
      retentionExpiresAt: new Date(now.getTime() + retentionMs).toISOString(),
    };
  }

  private isContextExpired(
    conv: ConversationRecord,
    nowMs = Date.now(),
  ): boolean {
    if (!conv.contextExpiresAt) return false;
    return new Date(conv.contextExpiresAt).getTime() <= nowMs;
  }

  private async expireContextIfNeeded(
    actorUserId: string,
    conv: ConversationRecord,
  ): Promise<ConversationRecord> {
    if (!this.isContextExpired(conv)) {
      return conv;
    }

    const hadState =
      Object.keys(conv.activeContext).length > 0 || conv.pendingAction !== null;

    const updated = await this.conversationRepo.updateState(actorUserId, {
      storeId: conv.storeId,
      conversationId: conv.id,
      activeContext: {},
      pendingAction: null,
      contextExpiresAt: null,
      status: conv.status === "awaiting_confirmation" ? "open" : conv.status,
    });

    if (hadState) {
      await this.conversationRepo.appendMessage(actorUserId, {
        storeId: conv.storeId,
        conversationId: conv.id,
        direction: "outbound",
        senderType: "system",
        content:
          "O contexto ativo anterior expirou conforme a política da loja (D-021). O histórico comercial foi preservado.",
      });
      await this.audit.record({
        actorUserId,
        storeId: conv.storeId,
        action: "conversation.context_expired",
        targetType: "conversation",
        targetId: conv.id,
      });
    }

    return updated ?? conv;
  }

  private async loadGroundingData(
    actorUserId: string,
    store: StoreRecord,
  ): Promise<{
    catalog: CatalogGroundingItem[];
    recentOrders: OrderGroundingItem[];
  }> {
    const [catalogData, balances, orders] = await Promise.all([
      this.catalogService.listCatalog(actorUserId, store.id),
      this.inventoryService.listBalances(actorUserId, store),
      this.orderService.listOrders(actorUserId, store.id),
    ]);

    const balanceMap = new Map(balances.map((b) => [b.variantId, b]));
    const catalog: CatalogGroundingItem[] = [];

    for (const product of catalogData.products) {
      for (const variant of product.variants) {
        const balance = balanceMap.get(variant.id);
        catalog.push({
          variantId: variant.id,
          productId: product.id,
          productName: product.name,
          variantLabel: variant.label,
          sku: variant.sku,
          unit: variant.unit,
          priceAoa: roundAoa(variant.priceAoa),
          availableQuantity: roundQuantity(balance?.availableQuantity ?? 0),
          isSellable: product.status === "active" && variant.isActive,
        });
      }
    }

    const recentOrders: OrderGroundingItem[] = orders.slice(0, 20).map((o) => ({
      orderId: o.id,
      orderCode: o.orderCode,
      status: o.status,
      paymentStatus: o.paymentStatus,
      totalAoa: o.totalAoa,
      customerId: o.customerId,
      customerName: o.customerName,
    }));

    return { catalog, recentOrders };
  }

  private async toConversationView(
    actorUserId: string,
    conv: ConversationRecord,
    customerMap?: Map<
      string,
      { displayName: string; phoneE164: string | null }
    >,
  ): Promise<ConversationView> {
    let customerName: string | null = null;
    let customerPhone: string | null = null;

    if (conv.customerId) {
      if (customerMap) {
        const c = customerMap.get(conv.customerId);
        customerName = c?.displayName ?? null;
        customerPhone = c?.phoneE164 ?? null;
      } else {
        const c = await this.customerRepo.findById(
          actorUserId,
          conv.storeId,
          conv.customerId,
        );
        customerName = c?.displayName ?? null;
        customerPhone = c?.phoneE164 ?? null;
      }
    }

    return {
      ...conv,
      customerName,
      customerPhone,
      contextExpired: this.isContextExpired(conv),
    };
  }

  async listConversations(
    actorUserId: string,
    storeId: string,
    filter?: {
      status?: ConversationStatus;
      channel?: ConversationChannel;
      customerId?: string;
    },
  ): Promise<ConversationView[]> {
    const [conversations, customers] = await Promise.all([
      this.conversationRepo.listByStore(actorUserId, storeId, filter),
      this.customerRepo.listByStore(actorUserId, storeId),
    ]);

    const customerMap = new Map(
      customers.map((c) => [
        c.id,
        { displayName: c.displayName, phoneE164: c.phoneE164 },
      ]),
    );

    return Promise.all(
      conversations.map((conv) =>
        this.toConversationView(actorUserId, conv, customerMap),
      ),
    );
  }

  async getConversationDetail(
    actorUserId: string,
    storeId: string,
    conversationId: string,
  ): Promise<ConversationDetailView> {
    const found = await this.conversationRepo.findById(
      actorUserId,
      storeId,
      conversationId,
    );
    if (!found) {
      throw new AppError(
        "Conversa não encontrada nesta loja.",
        404,
        "CONVERSATION_NOT_FOUND",
      );
    }

    const [view, messages, customerMemory] = await Promise.all([
      this.toConversationView(actorUserId, found),
      this.conversationRepo.listMessages(actorUserId, storeId, conversationId),
      found.customerId
        ? this.conversationRepo.getCustomerMemory(
            actorUserId,
            storeId,
            found.customerId,
          )
        : Promise.resolve(null),
    ]);

    return {
      ...view,
      messages,
      customerMemory,
    };
  }

  async createConversation(
    actorUserId: string,
    store: StoreRecord,
    input: {
      customerId?: string | null;
      channel: ConversationChannel;
      initialNotes?: string;
    },
  ): Promise<ConversationDetailView> {
    let customerMemory: CustomerMemoryRecord | null = null;

    if (input.customerId) {
      const customer = await this.customerRepo.findById(
        actorUserId,
        store.id,
        input.customerId,
      );
      if (!customer) {
        throw new AppError(
          "Cliente não encontrado nesta loja.",
          404,
          "CUSTOMER_NOT_FOUND",
        );
      }
      customerMemory = await this.conversationRepo.getCustomerMemory(
        actorUserId,
        store.id,
        customer.id,
      );
    }

    const expirations = this.computeExpirations(store);
    const created = await this.conversationRepo.createConversation(
      actorUserId,
      {
        storeId: store.id,
        customerId: input.customerId ?? null,
        merchantUserId:
          input.channel === "central_whatsapp" ? actorUserId : null,
        channel: input.channel,
        contextExpiresAt: expirations.contextExpiresAt,
        retentionExpiresAt: expirations.retentionExpiresAt,
        memorySummary:
          input.initialNotes?.trim() || customerMemory?.notesSummary || "",
      },
    );

    await this.conversationRepo.appendMessage(actorUserId, {
      storeId: store.id,
      conversationId: created.id,
      direction: "outbound",
      senderType: "system",
      content:
        input.channel === "central_whatsapp"
          ? `Canal Central Edvânia aberto para a loja ${store.name}. Comandos de mutação exigem confirmação humana e permissão válida.`
          : `Conversa iniciada em modo ${input.channel} na loja ${store.name}.`,
    });

    await this.audit.record({
      actorUserId,
      storeId: store.id,
      action: "conversation.created",
      targetType: "conversation",
      targetId: created.id,
      metadata: {
        channel: input.channel,
        customerId: input.customerId ?? null,
      },
    });

    return this.getConversationDetail(actorUserId, store.id, created.id);
  }

  async processMessage(
    actorUserId: string,
    actorRole: StoreRole,
    store: StoreRecord,
    conversationId: string,
    input: {
      content: string;
      senderMode: "customer" | "merchant" | "central_command";
      simulateOffline?: boolean;
    },
  ): Promise<ProcessTurnResult> {
    const existingRaw = await this.conversationRepo.findById(
      actorUserId,
      store.id,
      conversationId,
    );
    if (!existingRaw) {
      throw new AppError(
        "Conversa não encontrada nesta loja.",
        404,
        "CONVERSATION_NOT_FOUND",
      );
    }
    if (existingRaw.status === "closed") {
      throw new AppError(
        "A conversa está encerrada. Reabra ou crie uma nova conversa.",
        409,
        "CONVERSATION_CLOSED",
      );
    }

    const existing = await this.expireContextIfNeeded(actorUserId, existingRaw);
    const normalized = normalizeInboundMessage(input.content);
    if (!normalized.text) {
      throw new AppError(
        "A mensagem após normalização está vazia.",
        400,
        "VALIDATION_ERROR",
      );
    }

    const now = new Date();
    const expirations = this.computeExpirations(store, now);

    // Resposta manual do comerciante / assunção de handoff humano
    if (input.senderMode === "merchant") {
      await this.conversationRepo.appendMessage(actorUserId, {
        storeId: store.id,
        conversationId: existing.id,
        direction: "outbound",
        senderType: "merchant",
        content: normalized.text,
      });

      await this.conversationRepo.updateState(actorUserId, {
        storeId: store.id,
        conversationId: existing.id,
        status: existing.pendingAction ? "awaiting_confirmation" : "open",
        handoffReason: null,
        contextExpiresAt: expirations.contextExpiresAt,
        retentionExpiresAt: expirations.retentionExpiresAt,
        lastMessageAt: now.toISOString(),
      });

      return {
        conversation: await this.getConversationDetail(
          actorUserId,
          store.id,
          existing.id,
        ),
        aiMeta: null,
      };
    }

    // Turno inbound de cliente ou comando no número central -> passa pelo AIProviderGateway
    await this.conversationRepo.appendMessage(actorUserId, {
      storeId: store.id,
      conversationId: existing.id,
      direction: "inbound",
      senderType: input.senderMode === "customer" ? "customer" : "merchant",
      content: normalized.text,
    });

    const [grounding, recentMessages, customerMemory] = await Promise.all([
      this.loadGroundingData(actorUserId, store),
      this.conversationRepo.listMessages(
        actorUserId,
        store.id,
        existing.id,
        12,
      ),
      existing.customerId
        ? this.conversationRepo.getCustomerMemory(
            actorUserId,
            store.id,
            existing.customerId,
          )
        : Promise.resolve(null),
    ]);

    const gatewayResult: AiGatewayResult = await this.aiGateway.processTurn({
      storeId: store.id,
      storeName: store.name,
      actorUserId,
      actorRole,
      channel: existing.channel,
      senderMode: input.senderMode,
      normalizedMessage: normalized.text,
      recentMessages: recentMessages.map((m) => ({
        direction: m.direction,
        senderType: m.senderType,
        content: m.content,
        createdAt: m.createdAt,
      })),
      activeContext: existing.activeContext,
      customerMemorySummary:
        customerMemory?.notesSummary || existing.memorySummary || "",
      catalog: grounding.catalog,
      recentOrders: grounding.recentOrders,
      simulateOffline: input.simulateOffline ?? false,
    });

    const decision = gatewayResult.decision;
    const catalogMap = new Map(grounding.catalog.map((c) => [c.variantId, c]));
    const orderMap = new Map(grounding.recentOrders.map((o) => [o.orderId, o]));

    let replyText = decision.reply;
    let pendingAction: PendingConversationProposal | null =
      existing.pendingAction;
    let nextStatus: ConversationStatus = "open";
    let handoffReason: string | null = existing.handoffReason;

    if (!gatewayResult.promptInjectionBlocked) {
      // Construção segura de propostas sujeitas a confirmação humana + D-022
      if (decision.proposedOrderItems.length > 0) {
        const proposalItems = [];
        let precisionError: string | null = null;
        let estimatedTotalAoa = 0;

        for (const item of decision.proposedOrderItems) {
          const cat = catalogMap.get(item.variantId);
          if (!cat?.isSellable) continue;
          if (!hasValidUnitPrecision(item.quantity, cat.unit)) {
            precisionError = `A unidade "${cat.unit}" de ${cat.productName} exige quantidade compatível.`;
            break;
          }
          const qty = roundQuantity(item.quantity);
          const subtotalAoa = roundAoa(cat.priceAoa * qty);
          estimatedTotalAoa = roundAoa(estimatedTotalAoa + subtotalAoa);
          proposalItems.push({
            variantId: cat.variantId,
            productName: cat.productName,
            variantLabel: cat.variantLabel,
            unit: cat.unit,
            quantity: qty,
            unitPriceAoa: cat.priceAoa,
            subtotalAoa,
          });
        }

        if (precisionError) {
          replyText = precisionError;
          pendingAction = null;
          nextStatus = "open";
        } else if (proposalItems.length > 0) {
          pendingAction = {
            kind: "create_pending_order",
            summary: `Criar encomenda pendente (${proposalItems.length} item(ns), ${formatAoa(estimatedTotalAoa)})`,
            customerId: existing.customerId,
            items: proposalItems,
            estimatedTotalAoa,
            createdAt: now.toISOString(),
          };
          nextStatus = "awaiting_confirmation";
        }
      } else if (decision.proposedInventoryMove) {
        if (!roleHasPermission(actorRole, "inventory:move")) {
          replyText =
            "Permissão insuficiente (D-022): o seu papel atual não pode movimentar stock.";
          pendingAction = null;
        } else {
          const cat = catalogMap.get(decision.proposedInventoryMove.variantId);
          if (cat) {
            const signedDelta =
              decision.proposedInventoryMove.movementType === "inbound"
                ? roundQuantity(decision.proposedInventoryMove.quantity)
                : -roundQuantity(decision.proposedInventoryMove.quantity);
            pendingAction = {
              kind: "inventory_movement",
              summary: `${decision.proposedInventoryMove.movementType === "inbound" ? "Entrada" : "Saída"} de ${Math.abs(signedDelta)} ${cat.unit} em ${cat.productName} (${cat.variantLabel})`,
              variantId: cat.variantId,
              productName: cat.productName,
              variantLabel: cat.variantLabel,
              unit: cat.unit,
              movementType: decision.proposedInventoryMove.movementType,
              quantityDelta: signedDelta,
              reason: decision.proposedInventoryMove.reason,
              createdAt: now.toISOString(),
            };
            nextStatus = "awaiting_confirmation";
          }
        }
      } else if (decision.proposedOrderDecision) {
        if (!roleHasPermission(actorRole, "orders:approve")) {
          replyText =
            "Permissão insuficiente (D-022): apenas Owner ou Manager podem aprovar ou rejeitar encomendas.";
          pendingAction = null;
        } else {
          const targetOrder = orderMap.get(
            decision.proposedOrderDecision.orderId,
          );
          if (targetOrder) {
            pendingAction = {
              kind: "order_decision",
              summary: `${decision.proposedOrderDecision.decision === "approve" ? "Aprovar" : "Rejeitar"} encomenda ${targetOrder.orderCode}`,
              orderId: targetOrder.orderId,
              orderCode: targetOrder.orderCode,
              decision: decision.proposedOrderDecision.decision,
              reason:
                decision.proposedOrderDecision.reason ??
                "Decisão assistida confirmada",
              createdAt: now.toISOString(),
            };
            nextStatus = "awaiting_confirmation";
          }
        }
      } else if (
        decision.intent === "handoff" ||
        (decision.confidence < 0.5 && !decision.needsClarification)
      ) {
        nextStatus = "handoff";
        handoffReason =
          "Pedido ambíguo ou fora do âmbito automático — encaminhado para revisão humana.";
        await this.audit.record({
          actorUserId,
          storeId: store.id,
          action: "conversation.handoff",
          targetType: "conversation",
          targetId: existing.id,
          metadata: { reason: handoffReason },
        });
      }
    }

    if (gatewayResult.quotaWarning && !gatewayResult.quotaExceeded) {
      replyText = `${replyText}\n\n[Aviso: ${gatewayResult.quotaWarning}]`;
    }

    await this.conversationRepo.appendMessage(actorUserId, {
      storeId: store.id,
      conversationId: existing.id,
      direction: "outbound",
      senderType: "ai",
      content: replyText,
      providerMessageId: `${gatewayResult.provider}:${gatewayResult.model}`,
    });

    const nextActiveContext: Record<string, unknown> = {
      ...existing.activeContext,
      lastIntent: decision.intent,
      referencedVariantIds: decision.referencedVariantIds,
      lastChannel: existing.channel,
      lastUpdatedAt: now.toISOString(),
    };

    const nextMemorySummary =
      decision.memorySummaryUpdate ?? existing.memorySummary;

    await this.conversationRepo.updateState(actorUserId, {
      storeId: store.id,
      conversationId: existing.id,
      status: nextStatus,
      activeContext: nextActiveContext,
      contextExpiresAt: expirations.contextExpiresAt,
      retentionExpiresAt: expirations.retentionExpiresAt,
      memorySummary: nextMemorySummary,
      pendingAction,
      handoffReason,
      lastMessageAt: now.toISOString(),
    });

    // Atualizar memória de 3.ª camada do cliente com IDs estáveis de variantes
    if (existing.customerId && decision.referencedVariantIds.length > 0) {
      const mergedVariants = Array.from(
        new Set([
          ...decision.referencedVariantIds,
          ...(customerMemory?.frequentVariantIds ?? []),
        ]),
      ).slice(0, 12);

      await this.conversationRepo.upsertCustomerMemory(actorUserId, {
        storeId: store.id,
        customerId: existing.customerId,
        frequentVariantIds: mergedVariants,
        notesSummary:
          decision.memorySummaryUpdate ?? customerMemory?.notesSummary ?? "",
      });
    }

    return {
      conversation: await this.getConversationDetail(
        actorUserId,
        store.id,
        existing.id,
      ),
      aiMeta: {
        provider: gatewayResult.provider,
        model: gatewayResult.model,
        usedFallback: gatewayResult.usedFallback,
        fallbackReason: gatewayResult.fallbackReason,
        promptInjectionBlocked: gatewayResult.promptInjectionBlocked,
        quotaWarning: gatewayResult.quotaWarning,
        quotaExceeded: gatewayResult.quotaExceeded,
        latencyMs: gatewayResult.latencyMs,
        intent: decision.intent,
        confidence: decision.confidence,
      },
    };
  }

  async confirmPendingAction(
    actorUserId: string,
    actorRole: StoreRole,
    store: StoreRecord,
    conversationId: string,
    input: { confirm: boolean; note?: string },
  ): Promise<ConversationDetailView> {
    const existingRaw = await this.conversationRepo.findById(
      actorUserId,
      store.id,
      conversationId,
    );
    if (!existingRaw) {
      throw new AppError(
        "Conversa não encontrada nesta loja.",
        404,
        "CONVERSATION_NOT_FOUND",
      );
    }

    if (this.isContextExpired(existingRaw)) {
      await this.expireContextIfNeeded(actorUserId, existingRaw);
      throw new AppError(
        "O contexto ativo da proposta expirou. Peça novamente ao cliente ou gere nova proposta.",
        409,
        "CONTEXT_EXPIRED",
      );
    }

    const proposal = existingRaw.pendingAction;
    if (!proposal) {
      throw new AppError(
        "Não existe nenhuma proposta pendente de confirmação nesta conversa.",
        409,
        "NO_PENDING_ACTION",
      );
    }

    if (!input.confirm) {
      await this.conversationRepo.updateState(actorUserId, {
        storeId: store.id,
        conversationId: existingRaw.id,
        pendingAction: null,
        status: "open",
      });
      await this.conversationRepo.appendMessage(actorUserId, {
        storeId: store.id,
        conversationId: existingRaw.id,
        direction: "outbound",
        senderType: "system",
        content: `Proposta cancelada sem efeitos comerciais.${input.note ? ` Nota: ${input.note}` : ""}`,
      });
      await this.audit.record({
        actorUserId,
        storeId: store.id,
        action: "conversation.proposal_rejected",
        targetType: "conversation",
        targetId: existingRaw.id,
        metadata: { kind: proposal.kind },
      });
      return this.getConversationDetail(actorUserId, store.id, existingRaw.id);
    }

    let executionMessage = "";

    if (proposal.kind === "create_pending_order") {
      if (!roleHasPermission(actorRole, "orders:create")) {
        throw new AppError(
          "Sem permissão para criar encomendas nesta loja.",
          403,
          "FORBIDDEN",
        );
      }

      const createdOrder = await this.orderService.createPendingOrder(
        actorUserId,
        store.id,
        {
          customerId: proposal.customerId,
          items: proposal.items.map((i) => ({
            variantId: i.variantId,
            quantity: i.quantity,
          })),
          notes:
            input.note?.trim() ||
            `Criada via conversa (${existingRaw.channel}) — aguarda aprovação`,
        },
      );

      const warningText =
        createdOrder.stockWarnings.length > 0
          ? ` Avisos de stock: ${createdOrder.stockWarnings.map((w) => `${w.productName} (disp. ${w.availableQuantity})`).join(", ")}.`
          : "";

      executionMessage = `Encomenda ${createdOrder.order.orderCode} criada em estado "pending" (${formatAoa(createdOrder.order.totalAoa)}). Aguarda aprovação de Owner/Manager.${warningText}`;

      if (existingRaw.customerId) {
        const mem = await this.conversationRepo.getCustomerMemory(
          actorUserId,
          store.id,
          existingRaw.customerId,
        );
        const merged = Array.from(
          new Set([
            ...proposal.items.map((i) => i.variantId),
            ...(mem?.frequentVariantIds ?? []),
          ]),
        ).slice(0, 12);
        await this.conversationRepo.upsertCustomerMemory(actorUserId, {
          storeId: store.id,
          customerId: existingRaw.customerId,
          frequentVariantIds: merged,
          notesSummary: `Última encomenda solicitada: ${createdOrder.order.orderCode}`,
        });
      }
    } else if (proposal.kind === "inventory_movement") {
      if (!roleHasPermission(actorRole, "inventory:move")) {
        throw new AppError(
          "Sem permissão para movimentar inventário nesta loja.",
          403,
          "FORBIDDEN",
        );
      }

      const movementResult = await this.inventoryService.recordMovement(
        actorUserId,
        store,
        {
          variantId: proposal.variantId,
          movementType: proposal.movementType,
          quantityDelta: proposal.quantityDelta,
          reason: input.note?.trim() || proposal.reason,
          confirmed: true,
        },
      );

      executionMessage = `Movimento de stock registado no ledger: ${proposal.productName} (${proposal.variantLabel}) — novo saldo ${movementResult.balance.quantityOnHand} ${proposal.unit}.`;
    } else if (proposal.kind === "order_decision") {
      if (!roleHasPermission(actorRole, "orders:approve")) {
        throw new AppError(
          "Permissão insuficiente (D-022): apenas Owner ou Manager podem aprovar/rejeitar encomendas.",
          403,
          "FORBIDDEN",
        );
      }

      if (proposal.decision === "approve") {
        const updatedOrder = await this.orderService.approveOrder(
          actorUserId,
          store.id,
          proposal.orderId,
          input.note?.trim() || proposal.reason,
        );
        executionMessage = `Encomenda ${updatedOrder.orderCode} aprovada e stock reservado.`;
      } else {
        const updatedOrder = await this.orderService.rejectOrder(
          actorUserId,
          store.id,
          proposal.orderId,
          input.note?.trim() || proposal.reason,
        );
        executionMessage = `Encomenda ${updatedOrder.orderCode} rejeitada.`;
      }
    }

    const expirations = this.computeExpirations(store);
    await this.conversationRepo.updateState(actorUserId, {
      storeId: store.id,
      conversationId: existingRaw.id,
      pendingAction: null,
      status: "open",
      contextExpiresAt: expirations.contextExpiresAt,
      retentionExpiresAt: expirations.retentionExpiresAt,
      lastMessageAt: new Date().toISOString(),
    });

    await this.conversationRepo.appendMessage(actorUserId, {
      storeId: store.id,
      conversationId: existingRaw.id,
      direction: "outbound",
      senderType: "system",
      content: executionMessage,
    });

    await this.audit.record({
      actorUserId,
      storeId: store.id,
      action: "conversation.proposal_confirmed",
      targetType: "conversation",
      targetId: existingRaw.id,
      metadata: { kind: proposal.kind },
    });

    return this.getConversationDetail(actorUserId, store.id, existingRaw.id);
  }

  async setHandoff(
    actorUserId: string,
    storeId: string,
    conversationId: string,
    reason?: string,
  ): Promise<ConversationDetailView> {
    const existing = await this.conversationRepo.findById(
      actorUserId,
      storeId,
      conversationId,
    );
    if (!existing) {
      throw new AppError(
        "Conversa não encontrada nesta loja.",
        404,
        "CONVERSATION_NOT_FOUND",
      );
    }

    const finalReason = reason?.trim() || "Encaminhamento manual para humano";
    await this.conversationRepo.updateState(actorUserId, {
      storeId,
      conversationId,
      status: "handoff",
      handoffReason: finalReason,
    });
    await this.conversationRepo.appendMessage(actorUserId, {
      storeId,
      conversationId,
      direction: "outbound",
      senderType: "system",
      content: `Conversa colocada em atendimento humano (handoff): ${finalReason}.`,
    });
    await this.audit.record({
      actorUserId,
      storeId,
      action: "conversation.handoff",
      targetType: "conversation",
      targetId: conversationId,
      metadata: { reason: finalReason },
    });

    return this.getConversationDetail(actorUserId, storeId, conversationId);
  }

  async closeConversation(
    actorUserId: string,
    storeId: string,
    conversationId: string,
  ): Promise<ConversationDetailView> {
    const existing = await this.conversationRepo.findById(
      actorUserId,
      storeId,
      conversationId,
    );
    if (!existing) {
      throw new AppError(
        "Conversa não encontrada nesta loja.",
        404,
        "CONVERSATION_NOT_FOUND",
      );
    }

    await this.conversationRepo.updateState(actorUserId, {
      storeId,
      conversationId,
      status: "closed",
      pendingAction: null,
    });
    await this.conversationRepo.appendMessage(actorUserId, {
      storeId,
      conversationId,
      direction: "outbound",
      senderType: "system",
      content: "Conversa encerrada.",
    });
    await this.audit.record({
      actorUserId,
      storeId,
      action: "conversation.closed",
      targetType: "conversation",
      targetId: conversationId,
    });

    return this.getConversationDetail(actorUserId, storeId, conversationId);
  }

  async runCentralReadQuery(
    actorUserId: string,
    actorRole: StoreRole,
    store: StoreRecord,
    input: { content: string; simulateOffline?: boolean },
  ): Promise<CentralReadQueryResult> {
    const normalized = normalizeInboundMessage(input.content);
    if (!normalized.text) {
      throw new AppError(
        "Consulta após normalização está vazia.",
        400,
        "VALIDATION_ERROR",
      );
    }

    const grounding = await this.loadGroundingData(actorUserId, store);
    const gatewayResult = await this.aiGateway.processTurn({
      storeId: store.id,
      storeName: store.name,
      actorUserId,
      actorRole,
      channel: "central_whatsapp",
      senderMode: "central_command",
      normalizedMessage: normalized.text,
      recentMessages: [],
      activeContext: {},
      customerMemorySummary: "",
      catalog: grounding.catalog,
      recentOrders: grounding.recentOrders,
      simulateOffline: input.simulateOffline ?? false,
    });

    const decision = gatewayResult.decision;
    const isMutationProposal =
      decision.proposedOrderItems.length > 0 ||
      decision.proposedInventoryMove !== null ||
      decision.proposedOrderDecision !== null;

    const reply =
      actorRole === "viewer" && isMutationProposal
        ? "Modo apenas leitura (Viewer — D-022): pode consultar catálogo, stock e estado de encomendas, mas não pode executar ou propor alterações comerciais."
        : decision.reply;

    return {
      reply,
      aiMeta: {
        provider: gatewayResult.provider,
        model: gatewayResult.model,
        usedFallback: gatewayResult.usedFallback,
        fallbackReason: gatewayResult.fallbackReason,
        promptInjectionBlocked: gatewayResult.promptInjectionBlocked,
        quotaWarning: gatewayResult.quotaWarning,
        quotaExceeded: gatewayResult.quotaExceeded,
        latencyMs: gatewayResult.latencyMs,
        intent: decision.intent,
        confidence: decision.confidence,
      },
    };
  }

  async purgeExpiredRetention(
    actorUserId: string,
    storeId: string,
  ): Promise<{ purgedConversations: number }> {
    const purgedConversations =
      await this.conversationRepo.purgeExpiredRetention(actorUserId, storeId);

    await this.audit.record({
      actorUserId,
      storeId,
      action: "conversation.retention_purged",
      targetType: "conversation",
      metadata: { purgedConversations },
    });

    return { purgedConversations };
  }

  async getAiUsageSummary(
    actorUserId: string,
    storeId: string,
  ): Promise<{
    activeProvider: { provider: string; model: string; mode: string };
    periods: { daily: string; monthly: string };
    quotas: UsageQuotaRecord[];
    recentLogs: AiUsageLogRecord[];
  }> {
    const periods = getCurrentQuotaPeriods();
    const [quotas, recentLogs] = await Promise.all([
      this.aiUsageRepo.listQuotas(actorUserId, storeId, periods),
      this.aiUsageRepo.listUsageLogs(actorUserId, storeId, 30),
    ]);
    return {
      activeProvider: this.aiGateway.getActiveProviderInfo(),
      periods,
      quotas,
      recentLogs,
    };
  }

  async updateAiQuota(
    actorUserId: string,
    storeId: string,
    input: { metric: AiQuotaMetric; softLimit: number; hardLimit: number },
  ): Promise<UsageQuotaRecord> {
    const periods = getCurrentQuotaPeriods();
    const period =
      input.metric === "ai_requests_daily" ? periods.daily : periods.monthly;

    const updated = await this.aiUsageRepo.updateQuota(actorUserId, {
      storeId,
      metric: input.metric,
      period,
      softLimit: input.softLimit,
      hardLimit: input.hardLimit,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "ai.quota_updated",
      targetType: "usage_quota",
      targetId: updated.id,
      metadata: {
        metric: input.metric,
        period,
        softLimit: input.softLimit,
        hardLimit: input.hardLimit,
      },
    });

    return updated;
  }
}
