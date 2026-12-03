import type {
  CreateDocumentExtractionInput,
  DocumentExtractionRecord,
  DocumentExtractionRepository,
} from "./types.ts";

function cloneExtraction(
  record: DocumentExtractionRecord,
): DocumentExtractionRecord {
  return {
    ...record,
    extractedData: {
      ...record.extractedData,
      items: record.extractedData.items.map((item) => ({ ...item })),
    },
    confidence: { ...record.confidence },
    arithmeticWarnings: [...record.arithmeticWarnings],
    duplicateSignals: record.duplicateSignals.map((sig) => ({ ...sig })),
  };
}

export class InMemoryDocumentExtractionRepository
  implements DocumentExtractionRepository
{
  private readonly extractions = new Map<string, DocumentExtractionRecord>();

  async create(
    input: CreateDocumentExtractionInput,
    _actorUserId: string,
  ): Promise<DocumentExtractionRecord> {
    const record: DocumentExtractionRecord = {
      id: input.id,
      storeId: input.storeId,
      documentId: input.documentId,
      provider: input.provider,
      extractedData: {
        ...input.extractedData,
        items: input.extractedData.items.map((item) => ({ ...item })),
      },
      confidence: { ...input.confidence },
      arithmeticValid: input.arithmeticValid,
      arithmeticWarnings: [...input.arithmeticWarnings],
      duplicateSignals: input.duplicateSignals.map((sig) => ({ ...sig })),
      reviewedByUserId: null,
      reviewedAt: null,
      reviewDecision: null,
      reviewNote: null,
      createdAt: new Date().toISOString(),
    };
    this.extractions.set(record.id, record);
    return cloneExtraction(record);
  }

  async listByDocument(
    storeId: string,
    documentId: string,
    _actorUserId: string,
  ): Promise<DocumentExtractionRecord[]> {
    return [...this.extractions.values()]
      .filter((ext) => ext.storeId === storeId && ext.documentId === documentId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(cloneExtraction);
  }

  async listLatestByStore(
    storeId: string,
    _actorUserId: string,
  ): Promise<Map<string, DocumentExtractionRecord>> {
    const latest = new Map<string, DocumentExtractionRecord>();
    const ordered = [...this.extractions.values()]
      .filter((ext) => ext.storeId === storeId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    for (const ext of ordered) {
      if (!latest.has(ext.documentId)) {
        latest.set(ext.documentId, cloneExtraction(ext));
      }
    }
    return latest;
  }

  async markReviewed(
    input: {
      storeId: string;
      extractionId: string;
      reviewerUserId: string;
      decision: "approved" | "rejected";
      note: string | null;
    },
    _actorUserId: string,
  ): Promise<DocumentExtractionRecord | null> {
    const existing = this.extractions.get(input.extractionId);
    if (!existing || existing.storeId !== input.storeId) {
      return null;
    }

    const updated: DocumentExtractionRecord = {
      ...existing,
      reviewedByUserId: input.reviewerUserId,
      reviewedAt: new Date().toISOString(),
      reviewDecision: input.decision,
      reviewNote: input.note,
    };
    this.extractions.set(updated.id, updated);
    return cloneExtraction(updated);
  }
}
