import crypto from "node:crypto";
import type { DocumentStatus } from "../../../shared/constants.ts";
import {
  type CommercialHistoryEntryDto,
  type CommercialHistoryEntryType,
  type DocumentSummaryDto,
  extractedDocumentDataSchema,
} from "../../../shared/documents-schemas.ts";
import type { Permission } from "../../../shared/permissions.ts";
import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import type { InventoryRepository } from "../inventory/types.ts";
import type { OrderRepository } from "../orders/types.ts";
import type {
  DocumentMetadataRepository,
  DocumentRecord,
  ObjectStorageBackend,
} from "../storage/types.ts";
import type {
  DocumentExtractionRecord,
  DocumentExtractionRepository,
  OCRProvider,
} from "./types.ts";
import {
  detectExtractionDuplicates,
  validateExtractionArithmetic,
} from "./validation.ts";

function toDocumentSummary(
  doc: DocumentRecord,
  latestExtraction: DocumentExtractionRecord | null,
): DocumentSummaryDto {
  return {
    id: doc.id,
    storeId: doc.storeId,
    originalFilename: doc.originalFilename,
    mimeType: doc.mimeType,
    sizeBytes: doc.sizeBytes,
    sha256Hash: doc.sha256Hash,
    docType: doc.docType,
    status: doc.status,
    uploadedByUserId: doc.uploadedByUserId,
    relatedOrderId: doc.relatedOrderId,
    reviewedByUserId: doc.reviewedByUserId,
    reviewedAt: doc.reviewedAt,
    reviewNote: doc.reviewNote,
    duplicateOfDocumentId: doc.duplicateOfDocumentId,
    latestExtraction,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class DocumentWorkflowService {
  constructor(
    private readonly documentRepo: DocumentMetadataRepository,
    private readonly extractionRepo: DocumentExtractionRepository,
    private readonly storageBackend: ObjectStorageBackend,
    private readonly ocrProvider: OCRProvider,
    private readonly orderRepo: OrderRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly audit: AuditService,
  ) {}

  async listDocuments(
    storeId: string,
    actorUserId: string,
  ): Promise<DocumentSummaryDto[]> {
    const [docs, latestMap] = await Promise.all([
      this.documentRepo.listByStore(storeId, actorUserId),
      this.extractionRepo.listLatestByStore(storeId, actorUserId),
    ]);

    return docs.map((doc) =>
      toDocumentSummary(doc, latestMap.get(doc.id) ?? null),
    );
  }

  async getDocumentDetail(input: {
    storeId: string;
    documentId: string;
    actorUserId: string;
  }): Promise<{
    document: DocumentSummaryDto;
    extractions: DocumentExtractionRecord[];
  }> {
    const doc = await this.documentRepo.findById(
      input.documentId,
      input.actorUserId,
    );
    if (doc?.storeId !== input.storeId) {
      throw new AppError(
        "Documento não encontrado nesta loja.",
        404,
        "DOCUMENT_NOT_FOUND",
      );
    }

    const extractions = await this.extractionRepo.listByDocument(
      input.storeId,
      doc.id,
      input.actorUserId,
    );

    return {
      document: toDocumentSummary(doc, extractions[0] ?? null),
      extractions,
    };
  }

  async extractDocument(input: {
    storeId: string;
    documentId: string;
    actorUserId: string;
    hints?: {
      issuer?: string;
      referenceNumber?: string;
      totalAoa?: number;
    };
  }): Promise<{
    document: DocumentSummaryDto;
    extraction: DocumentExtractionRecord;
  }> {
    const doc = await this.documentRepo.findById(
      input.documentId,
      input.actorUserId,
    );
    if (doc?.storeId !== input.storeId) {
      throw new AppError(
        "Documento não encontrado nesta loja.",
        404,
        "DOCUMENT_NOT_FOUND",
      );
    }

    const content = await this.storageBackend.getObject({
      bucket: doc.storageBucket,
      objectKey: doc.storagePath,
    });

    const rawResult = await this.ocrProvider.extract({
      document: doc,
      content,
      hints: input.hints,
    });

    const parsedData = extractedDocumentDataSchema.safeParse(
      rawResult.extractedData,
    );
    if (!parsedData.success) {
      throw new AppError(
        "O fornecedor OCR devolveu uma estrutura inválida.",
        502,
        "INVALID_OCR_OUTPUT",
      );
    }

    const arithmetic = validateExtractionArithmetic(parsedData.data);
    const [existingDocs, existingExtractions] = await Promise.all([
      this.documentRepo.listByStore(input.storeId, input.actorUserId),
      this.extractionRepo.listLatestByStore(input.storeId, input.actorUserId),
    ]);

    const duplicateSignals = detectExtractionDuplicates({
      currentDoc: doc,
      existingDocs,
      existingExtractions,
      extractedData: parsedData.data,
    });

    const extraction = await this.extractionRepo.create(
      {
        id: crypto.randomUUID(),
        storeId: input.storeId,
        documentId: doc.id,
        provider: rawResult.provider,
        extractedData: parsedData.data,
        confidence: rawResult.confidence,
        arithmeticValid: arithmetic.arithmeticValid,
        arithmeticWarnings: arithmetic.arithmeticWarnings,
        duplicateSignals,
      },
      input.actorUserId,
    );

    // D-014: OCR nunca aprova automaticamente nem altera stock ou confirma pagamento.
    const nextStatus: DocumentStatus =
      !arithmetic.arithmeticValid || duplicateSignals.length > 0
        ? "pending_review"
        : "extracted";

    const duplicateOfDocumentId =
      duplicateSignals[0]?.matchedDocumentId ?? doc.duplicateOfDocumentId;

    const updatedDoc = await this.documentRepo.updateReviewAndStatus(
      {
        storeId: input.storeId,
        documentId: doc.id,
        status: nextStatus,
        duplicateOfDocumentId,
      },
      input.actorUserId,
    );

    await this.audit.record({
      actorUserId: input.actorUserId,
      storeId: input.storeId,
      action: "document.extracted",
      targetType: "document",
      targetId: doc.id,
      metadata: {
        extractionId: extraction.id,
        provider: extraction.provider,
        arithmeticValid: extraction.arithmeticValid,
        duplicateCount: duplicateSignals.length,
        resultingStatus: nextStatus,
      },
    });

    if (duplicateSignals.length > 0) {
      await this.audit.record({
        actorUserId: input.actorUserId,
        storeId: input.storeId,
        action: "document.duplicate_detected",
        targetType: "document",
        targetId: doc.id,
        metadata: {
          matchedDocumentId: duplicateSignals[0].matchedDocumentId,
          kind: duplicateSignals[0].kind,
        },
      });
    }

    return {
      document: toDocumentSummary(updatedDoc ?? doc, extraction),
      extraction,
    };
  }

  async reviewDocument(input: {
    storeId: string;
    documentId: string;
    actorUserId: string;
    decision: "approved" | "rejected";
    note?: string;
    relatedOrderId?: string | null;
  }): Promise<{
    document: DocumentSummaryDto;
    orderPaymentUpdatedToPendingReview: boolean;
  }> {
    const doc = await this.documentRepo.findById(
      input.documentId,
      input.actorUserId,
    );
    if (doc?.storeId !== input.storeId) {
      throw new AppError(
        "Documento não encontrado nesta loja.",
        404,
        "DOCUMENT_NOT_FOUND",
      );
    }

    const effectiveOrderId =
      input.relatedOrderId !== undefined
        ? input.relatedOrderId
        : doc.relatedOrderId;

    let linkedOrderPaymentStatus: string | null = null;
    if (effectiveOrderId) {
      const orderFound = await this.orderRepo.findById(
        input.actorUserId,
        input.storeId,
        effectiveOrderId,
      );
      if (!orderFound) {
        throw new AppError(
          "Encomenda associada não encontrada nesta loja.",
          404,
          "ORDER_NOT_FOUND",
        );
      }
      linkedOrderPaymentStatus = orderFound.order.paymentStatus;
    }

    const cleanNote = input.note?.trim() ? input.note.trim() : null;
    const reviewedAt = new Date().toISOString();
    const updatedDoc = await this.documentRepo.updateReviewAndStatus(
      {
        storeId: input.storeId,
        documentId: doc.id,
        status: input.decision,
        relatedOrderId: effectiveOrderId ?? null,
        reviewedByUserId: input.actorUserId,
        reviewedAt,
        reviewNote: cleanNote,
      },
      input.actorUserId,
    );

    if (!updatedDoc) {
      throw new AppError(
        "Não foi possível atualizar a revisão do documento.",
        404,
        "DOCUMENT_NOT_FOUND",
      );
    }

    const extractions = await this.extractionRepo.listByDocument(
      input.storeId,
      doc.id,
      input.actorUserId,
    );
    let latestExtraction = extractions[0] ?? null;
    if (latestExtraction) {
      latestExtraction =
        (await this.extractionRepo.markReviewed(
          {
            storeId: input.storeId,
            extractionId: latestExtraction.id,
            reviewerUserId: input.actorUserId,
            decision: input.decision,
            note: cleanNote,
          },
          input.actorUserId,
        )) ?? latestExtraction;
    }

    // D-014 estrito: aprovar um comprovativo de pagamento NUNCA confirma o pagamento ('confirmed')
    // nem movimenta stock; no máximo sinaliza a encomenda de 'unpaid' para 'pending_review'.
    let orderPaymentUpdatedToPendingReview = false;
    if (
      input.decision === "approved" &&
      doc.docType === "payment_proof" &&
      effectiveOrderId &&
      linkedOrderPaymentStatus === "unpaid"
    ) {
      orderPaymentUpdatedToPendingReview =
        await this.orderRepo.markPaymentPendingReview(
          input.actorUserId,
          input.storeId,
          effectiveOrderId,
        );
    }

    await this.audit.record({
      actorUserId: input.actorUserId,
      storeId: input.storeId,
      action:
        input.decision === "approved"
          ? "document.review_approved"
          : "document.review_rejected",
      targetType: "document",
      targetId: doc.id,
      metadata: {
        relatedOrderId: effectiveOrderId ?? null,
        orderPaymentUpdatedToPendingReview,
        note: cleanNote,
      },
    });

    return {
      document: toDocumentSummary(updatedDoc, latestExtraction),
      orderPaymentUpdatedToPendingReview,
    };
  }

  async getCommercialHistory(input: {
    storeId: string;
    actorUserId: string;
    permissions: Permission[];
    type: "all" | CommercialHistoryEntryType;
    search?: string;
    limit: number;
  }): Promise<CommercialHistoryEntryDto[]> {
    const entries: CommercialHistoryEntryDto[] = [];
    const canReadOrders = input.permissions.includes("orders:read");
    const canReadInventory = input.permissions.includes("inventory:read");
    const canReadFinancialDocs = input.permissions.includes(
      "documents:read_financial",
    );
    const canReadAudit = input.permissions.includes("audit:read");

    if (canReadOrders && (input.type === "all" || input.type === "order")) {
      const { orders, itemsByOrderId } = await this.orderRepo.listByStore(
        input.actorUserId,
        input.storeId,
      );
      for (const order of orders) {
        const items = itemsByOrderId.get(order.id) ?? [];
        entries.push({
          id: `order:${order.id}`,
          entryType: "order",
          occurredAt: order.updatedAt,
          title: `Encomenda ${order.orderCode}`,
          subtitle: `${items.length} item(ns) · Pagamento: ${order.paymentStatus}`,
          status: order.status,
          amountAoa: order.totalAoa,
          referenceId: order.id,
          referenceCode: order.orderCode,
          actorUserId: order.approvedByUserId ?? order.createdByUserId,
          metadata: {
            paymentStatus: order.paymentStatus,
            itemCount: items.length,
          },
        });
      }
    }

    if (
      canReadInventory &&
      (input.type === "all" || input.type === "inventory")
    ) {
      const movements = await this.inventoryRepo.listMovements(
        input.actorUserId,
        input.storeId,
        { limit: input.limit },
      );
      for (const mov of movements) {
        entries.push({
          id: `inventory:${mov.id}`,
          entryType: "inventory",
          occurredAt: mov.createdAt,
          title: `Stock (${mov.movementType}): ${mov.quantityDelta > 0 ? `+${mov.quantityDelta}` : mov.quantityDelta}`,
          subtitle: `${mov.reason} · Saldo: ${mov.previousBalance} → ${mov.newBalance}`,
          status: mov.movementType,
          amountAoa: null,
          referenceId: mov.id,
          referenceCode: mov.referenceId,
          actorUserId: mov.operatorUserId,
          metadata: {
            variantId: mov.variantId,
            previousBalance: mov.previousBalance,
            newBalance: mov.newBalance,
          },
        });
      }
    }

    // D-022: documentos financeiros e respetivo OCR nunca aparecem para Staff/Viewer
    if (
      canReadFinancialDocs &&
      (input.type === "all" || input.type === "document")
    ) {
      const docs = await this.listDocuments(input.storeId, input.actorUserId);
      for (const doc of docs) {
        const total = doc.latestExtraction?.extractedData.totalAoa ?? null;
        const ref = doc.latestExtraction?.extractedData.referenceNumber ?? null;
        entries.push({
          id: `document:${doc.id}`,
          entryType: "document",
          occurredAt: doc.reviewedAt ?? doc.updatedAt,
          title: `${doc.originalFilename} (${doc.docType})`,
          subtitle: doc.latestExtraction
            ? doc.latestExtraction.extractedData.rawSummary
            : "Documento privado carregado sem extração OCR",
          status: doc.status,
          amountAoa: total,
          referenceId: doc.id,
          referenceCode: ref,
          actorUserId: doc.reviewedByUserId ?? doc.uploadedByUserId,
          metadata: {
            docType: doc.docType,
            relatedOrderId: doc.relatedOrderId,
            arithmeticValid: doc.latestExtraction?.arithmeticValid ?? null,
            duplicateCount: doc.latestExtraction?.duplicateSignals.length ?? 0,
          },
        });
      }
    }

    if (canReadAudit && (input.type === "all" || input.type === "audit")) {
      const events = await this.audit.listStoreEvents(input.storeId);
      for (const evt of events) {
        entries.push({
          id: `audit:${evt.id}`,
          entryType: "audit",
          occurredAt: evt.createdAt,
          title: evt.action,
          subtitle: `Alvo: ${evt.targetType}${evt.targetId ? ` (${evt.targetId.slice(0, 8)})` : ""}`,
          status: "recorded",
          amountAoa: null,
          referenceId: evt.id,
          referenceCode: evt.targetId,
          actorUserId: evt.actorUserId,
          metadata: evt.metadata,
        });
      }
    }

    const search = input.search?.trim().toLowerCase() ?? "";
    const filtered = search
      ? entries.filter(
          (entry) =>
            entry.title.toLowerCase().includes(search) ||
            entry.subtitle.toLowerCase().includes(search) ||
            (entry.referenceCode?.toLowerCase().includes(search) ?? false),
        )
      : entries;

    return filtered
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .slice(0, input.limit);
  }
}
