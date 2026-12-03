import {
  roundAoa,
  roundQuantity,
} from "../../../shared/catalog-inventory-schemas.ts";
import {
  CURRENCY_SYMBOL,
  isDiscreteProductUnit,
} from "../../../shared/constants.ts";
import type { AiStructuredDecision } from "../../../shared/conversations-ai-schemas.ts";
import { stripAccentsLower } from "./normalization.ts";
import type { AiGatewayRequest, CatalogGroundingItem } from "./types.ts";

function formatAoa(amount: number): string {
  return `${new Intl.NumberFormat("pt-AO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} ${CURRENCY_SYMBOL}`;
}

function findCatalogMatches(
  text: string,
  catalog: CatalogGroundingItem[],
): CatalogGroundingItem[] {
  const normalized = stripAccentsLower(text);
  const tokens = normalized
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3);

  const exactOrPhrase: CatalogGroundingItem[] = [];
  for (const item of catalog) {
    if (!item.isSellable) continue;
    const prod = stripAccentsLower(item.productName);
    const label = stripAccentsLower(item.variantLabel);
    const sku = item.sku ? stripAccentsLower(item.sku) : "";
    if (
      normalized.includes(prod) ||
      (sku && normalized.includes(sku)) ||
      (label !== "padrao" &&
        normalized.includes(prod) &&
        normalized.includes(label))
    ) {
      exactOrPhrase.push(item);
    }
  }

  if (exactOrPhrase.length > 0) {
    return exactOrPhrase;
  }

  const scored: Array<{ item: CatalogGroundingItem; score: number }> = [];
  for (const item of catalog) {
    if (!item.isSellable) continue;
    const haystack = stripAccentsLower(
      `${item.productName} ${item.variantLabel} ${item.sku ?? ""}`,
    );
    let score = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) {
        score += 1;
      }
    }
    if (score > 0) {
      scored.push({ item, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.item);
}

function extractLeadingQuantity(text: string): number {
  const match = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!match) {
    return 1;
  }
  const parsed = Number(match[1].replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? roundQuantity(parsed) : 1;
}

function parseOrderItemsFromText(
  text: string,
  catalog: CatalogGroundingItem[],
): {
  items: Array<{ item: CatalogGroundingItem; quantity: number }>;
  ambiguousMatches: CatalogGroundingItem[];
} {
  const normalized = stripAccentsLower(text);
  const sellable = catalog.filter((c) => c.isSellable);

  // Tentar correspondência exata de variante quando existem várias variantes para o mesmo produto
  const segments = normalized
    .split(/\s*(?:,|;|\be\b)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const items: Array<{ item: CatalogGroundingItem; quantity: number }> = [];
  const ambiguousMatches: CatalogGroundingItem[] = [];
  const seenVariantIds = new Set<string>();

  for (const segment of segments.length > 0 ? segments : [normalized]) {
    const matches = findCatalogMatches(segment, sellable);
    if (matches.length === 0) {
      continue;
    }

    // Se várias variantes do mesmo produto correspondem sem distinguir o rótulo
    const distinctProducts = new Set(matches.map((m) => m.productId));
    if (matches.length > 1 && distinctProducts.size === 1) {
      const explicitLabelMatch = matches.filter((m) =>
        segment.includes(stripAccentsLower(m.variantLabel)),
      );
      if (explicitLabelMatch.length === 1) {
        const picked = explicitLabelMatch[0];
        if (!seenVariantIds.has(picked.variantId)) {
          seenVariantIds.add(picked.variantId);
          items.push({
            item: picked,
            quantity: extractLeadingQuantity(segment),
          });
        }
        continue;
      }
      for (const m of matches) {
        ambiguousMatches.push(m);
      }
      continue;
    }

    const picked = matches[0];
    if (!seenVariantIds.has(picked.variantId)) {
      seenVariantIds.add(picked.variantId);
      items.push({
        item: picked,
        quantity: extractLeadingQuantity(segment),
      });
    }
  }

  return { items, ambiguousMatches };
}

export function buildDeterministicFallbackDecision(
  req: AiGatewayRequest,
  fallbackNotice?: string,
): AiStructuredDecision {
  const normalized = stripAccentsLower(req.normalizedMessage);
  const prefix = fallbackNotice ? `${fallbackNotice} ` : "";

  if (req.senderMode === "central_command" || req.senderMode === "merchant") {
    // 1. Resumo / stock baixo
    if (
      /\b(stock\s*baixo|baixo\s*stock|alerta|resumo|catalogo|encomendas\s*pendentes)\b/.test(
        normalized,
      )
    ) {
      const pendingOrders = req.recentOrders.filter(
        (o) => o.status === "pending",
      );
      const lowItems = req.catalog
        .filter((c) => c.isSellable && c.availableQuantity <= 5)
        .slice(0, 5);
      const catalogCount = req.catalog.filter((c) => c.isSellable).length;
      const summaryParts = [
        `${prefix}Resumo atual da loja ${req.storeName}:`,
        `${catalogCount} variante(s) ativas no catálogo`,
        `${pendingOrders.length} encomenda(s) pendente(s) de aprovação`,
      ];
      if (lowItems.length > 0) {
        summaryParts.push(
          `stock baixo em: ${lowItems.map((i) => `${i.productName} (${i.availableQuantity} ${i.unit})`).join(", ")}`,
        );
      }
      return {
        intent: "merchant_command",
        confidence: 0.9,
        reply: `${summaryParts.join("; ")}.`,
        needsClarification: false,
        clarificationQuestion: null,
        referencedVariantIds: lowItems.map((i) => i.variantId),
        proposedOrderItems: [],
        proposedInventoryMove: null,
        proposedOrderDecision: null,
        memorySummaryUpdate: null,
      };
    }

    // 2. Comando de entrada/saída de stock (gera proposta sujeita a confirmação humana)
    if (
      /\b(entrada|adicionar\s+stock|repor|saida|retirar)\b/.test(normalized)
    ) {
      const isInbound = /\b(entrada|adicionar\s+stock|repor)\b/.test(
        normalized,
      );
      const matches = findCatalogMatches(req.normalizedMessage, req.catalog);
      if (matches.length === 1) {
        const target = matches[0];
        const qty = extractLeadingQuantity(req.normalizedMessage);
        if (isDiscreteProductUnit(target.unit) && !Number.isInteger(qty)) {
          return {
            intent: "clarification",
            confidence: 0.6,
            reply: `${prefix}A unidade "${target.unit}" de ${target.productName} aceita apenas quantidades inteiras. Indique a quantidade exata.`,
            needsClarification: true,
            clarificationQuestion: `Que quantidade inteira de ${target.productName} (${target.variantLabel}) pretende movimentar?`,
            referencedVariantIds: [target.variantId],
            proposedOrderItems: [],
            proposedInventoryMove: null,
            proposedOrderDecision: null,
            memorySummaryUpdate: null,
          };
        }
        return {
          intent: "merchant_command",
          confidence: 0.88,
          reply: `${prefix}Proposta preparada: ${isInbound ? "entrada" : "saída"} de ${qty} ${target.unit} em ${target.productName} (${target.variantLabel}). Saldo disponível atual: ${target.availableQuantity} ${target.unit}. Confirme para gravar no ledger.`,
          needsClarification: false,
          clarificationQuestion: null,
          referencedVariantIds: [target.variantId],
          proposedOrderItems: [],
          proposedInventoryMove: {
            variantId: target.variantId,
            movementType: isInbound ? "inbound" : "outbound",
            quantity: qty,
            reason: `Comando assistido via canal ${req.channel}`,
          },
          proposedOrderDecision: null,
          memorySummaryUpdate: null,
        };
      }
      if (matches.length > 1) {
        return {
          intent: "clarification",
          confidence: 0.55,
          reply: `${prefix}Encontrei mais do que uma variante para esse produto: ${matches
            .slice(0, 4)
            .map((m) => `${m.productName} (${m.variantLabel})`)
            .join(", ")}. Qual delas pretende atualizar?`,
          needsClarification: true,
          clarificationQuestion:
            "Indique o nome completo da variante ou SKU antes de propor o movimento.",
          referencedVariantIds: matches.slice(0, 4).map((m) => m.variantId),
          proposedOrderItems: [],
          proposedInventoryMove: null,
          proposedOrderDecision: null,
          memorySummaryUpdate: null,
        };
      }
    }

    // 3. Comando de aprovação/rejeição de encomenda por código ENC-
    const codeMatch = req.normalizedMessage.match(/\b(ENC-[A-Z0-9-]+)\b/i);
    if (
      codeMatch &&
      /\b(aprovar|aprova|rejeitar|rejeita|recusar)\b/.test(normalized)
    ) {
      const code = codeMatch[1].toUpperCase();
      const order = req.recentOrders.find(
        (o) => o.orderCode.toUpperCase() === code,
      );
      if (order) {
        const decision = /\b(rejeitar|rejeita|recusar)\b/.test(normalized)
          ? "reject"
          : "approve";
        return {
          intent: "merchant_command",
          confidence: 0.9,
          reply: `${prefix}Proposta para ${decision === "approve" ? "aprovar" : "rejeitar"} a encomenda ${order.orderCode} (${formatAoa(order.totalAoa)}). Confirme esta ação para executar.`,
          needsClarification: false,
          clarificationQuestion: null,
          referencedVariantIds: [],
          proposedOrderItems: [],
          proposedInventoryMove: null,
          proposedOrderDecision: {
            orderId: order.orderId,
            decision,
            reason:
              decision === "approve"
                ? "Aprovação assistida confirmada pelo comerciante"
                : "Rejeição assistida confirmada pelo comerciante",
          },
          memorySummaryUpdate: null,
        };
      }
    }
  }

  // Consulta de estado de encomenda
  const orderCodeMatch = req.normalizedMessage.match(/\b(ENC-[A-Z0-9-]+)\b/i);
  if (
    orderCodeMatch ||
    /\b(encomenda|pedido|estado\s+da\s+minha)\b/.test(normalized)
  ) {
    if (orderCodeMatch) {
      const code = orderCodeMatch[1].toUpperCase();
      const order = req.recentOrders.find(
        (o) => o.orderCode.toUpperCase() === code,
      );
      if (order) {
        return {
          intent: "order_status",
          confidence: 0.92,
          reply: `${prefix}A encomenda ${order.orderCode} encontra-se no estado "${order.status}" (pagamento: ${order.paymentStatus}), no valor total de ${formatAoa(order.totalAoa)}.`,
          needsClarification: false,
          clarificationQuestion: null,
          referencedVariantIds: [],
          proposedOrderItems: [],
          proposedInventoryMove: null,
          proposedOrderDecision: null,
          memorySummaryUpdate: null,
        };
      }
    }
    if (req.recentOrders.length > 0) {
      const latest = req.recentOrders[0];
      return {
        intent: "order_status",
        confidence: 0.78,
        reply: `${prefix}A encomenda mais recente registada é ${latest.orderCode} (${latest.status}, ${formatAoa(latest.totalAoa)}). Se procura outro código, indique o número ENC-...`,
        needsClarification: false,
        clarificationQuestion: null,
        referencedVariantIds: [],
        proposedOrderItems: [],
        proposedInventoryMove: null,
        proposedOrderDecision: null,
        memorySummaryUpdate: null,
      };
    }
  }

  // Intenção de compra/encomenda (gera proposta pendente, nunca aprova)
  if (
    /\b(quero|encomendar|comprar|pedir|manda|enviar|reservar)\b/.test(
      normalized,
    )
  ) {
    const parsed = parseOrderItemsFromText(req.normalizedMessage, req.catalog);
    if (parsed.ambiguousMatches.length > 1) {
      return {
        intent: "clarification",
        confidence: 0.55,
        reply: `${prefix}Para preparar a sua encomenda, confirme qual das opções prefere: ${parsed.ambiguousMatches
          .slice(0, 4)
          .map(
            (m) =>
              `${m.productName} (${m.variantLabel}) — ${formatAoa(m.priceAoa)}`,
          )
          .join("; ")}.`,
        needsClarification: true,
        clarificationQuestion: "Qual das variantes pretende encomendar?",
        referencedVariantIds: parsed.ambiguousMatches
          .slice(0, 4)
          .map((m) => m.variantId),
        proposedOrderItems: [],
        proposedInventoryMove: null,
        proposedOrderDecision: null,
        memorySummaryUpdate: null,
      };
    }

    if (parsed.items.length > 0) {
      const estimatedTotal = roundAoa(
        parsed.items.reduce(
          (acc, line) => acc + line.item.priceAoa * line.quantity,
          0,
        ),
      );
      const summaryLines = parsed.items.map(
        (line) =>
          `${line.quantity} ${line.item.unit} de ${line.item.productName} (${line.item.variantLabel}) a ${formatAoa(line.item.priceAoa)}`,
      );
      return {
        intent: "order_intent",
        confidence: 0.88,
        reply: `${prefix}Preparei o rascunho da encomenda (sujeita a aprovação da loja): ${summaryLines.join(" + ")}. Total estimado: ${formatAoa(estimatedTotal)}. Confirma o envio deste pedido como pendente?`,
        needsClarification: false,
        clarificationQuestion: null,
        referencedVariantIds: parsed.items.map((l) => l.item.variantId),
        proposedOrderItems: parsed.items.map((l) => ({
          variantId: l.item.variantId,
          quantity: l.quantity,
        })),
        proposedInventoryMove: null,
        proposedOrderDecision: null,
        memorySummaryUpdate: `Interesse recente em: ${parsed.items.map((l) => l.item.productName).join(", ")}`,
      };
    }
  }

  // Consulta de catálogo / preço / stock
  const matches = findCatalogMatches(req.normalizedMessage, req.catalog);
  if (matches.length > 0) {
    const top = matches.slice(0, 4);
    const lines = top.map(
      (item) =>
        `${item.productName} (${item.variantLabel}): ${formatAoa(item.priceAoa)} · disponível ${item.availableQuantity} ${item.unit}`,
    );
    return {
      intent: /\b(stock|tem|disponivel|quantidade)\b/.test(normalized)
        ? "stock_check"
        : "catalog_query",
      confidence: 0.86,
      reply: `${prefix}Consultei o catálogo atual de ${req.storeName}: ${lines.join(" | ")}.`,
      needsClarification: false,
      clarificationQuestion: null,
      referencedVariantIds: top.map((m) => m.variantId),
      proposedOrderItems: [],
      proposedInventoryMove: null,
      proposedOrderDecision: null,
      memorySummaryUpdate: `Consultou: ${top.map((m) => m.productName).join(", ")}`,
    };
  }

  if (/\b(catalogo|produtos|lista|preco|precos|o que tem)\b/.test(normalized)) {
    const top = req.catalog.filter((c) => c.isSellable).slice(0, 5);
    if (top.length === 0) {
      return {
        intent: "catalog_query",
        confidence: 0.75,
        reply: `${prefix}Ainda não existem produtos ativos publicados no catálogo da loja ${req.storeName}.`,
        needsClarification: false,
        clarificationQuestion: null,
        referencedVariantIds: [],
        proposedOrderItems: [],
        proposedInventoryMove: null,
        proposedOrderDecision: null,
        memorySummaryUpdate: null,
      };
    }
    return {
      intent: "catalog_query",
      confidence: 0.85,
      reply: `${prefix}Produtos disponíveis em ${req.storeName}: ${top
        .map(
          (i) =>
            `${i.productName} (${i.variantLabel}) — ${formatAoa(i.priceAoa)} (stock: ${i.availableQuantity} ${i.unit})`,
        )
        .join("; ")}.`,
      needsClarification: false,
      clarificationQuestion: null,
      referencedVariantIds: top.map((m) => m.variantId),
      proposedOrderItems: [],
      proposedInventoryMove: null,
      proposedOrderDecision: null,
      memorySummaryUpdate: null,
    };
  }

  // Baixa confiança / fora do âmbito -> clarificação ou handoff humano
  return {
    intent: "handoff",
    confidence: 0.35,
    reply: `${prefix}Não tenho certeza suficiente para responder com exatidão. Pode indicar o nome do produto ou código da encomenda, ou aguardar atendimento humano da loja ${req.storeName}?`,
    needsClarification: true,
    clarificationQuestion:
      "Qual produto, quantidade ou código de encomenda pretende consultar?",
    referencedVariantIds: [],
    proposedOrderItems: [],
    proposedInventoryMove: null,
    proposedOrderDecision: null,
    memorySummaryUpdate: null,
  };
}
