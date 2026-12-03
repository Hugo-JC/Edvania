import type {
  DocumentExtractionDto,
  DuplicateSignalDto,
  ExtractedDocumentData,
} from "../../../shared/documents-schemas.ts";
import type { DocumentRecord } from "../storage/types.ts";

export interface DocumentExtractionRecord extends DocumentExtractionDto {}

export interface OCRProviderInput {
  document: DocumentRecord;
  content: Buffer;
  hints?: {
    issuer?: string;
    referenceNumber?: string;
    totalAoa?: number;
  };
}

export interface OCRProviderResult {
  provider: string;
  extractedData: ExtractedDocumentData;
  confidence: Record<string, number>;
}

export interface OCRProvider {
  readonly name: string;
  extract(input: OCRProviderInput): Promise<OCRProviderResult>;
}

export interface CreateDocumentExtractionInput {
  id: string;
  storeId: string;
  documentId: string;
  provider: string;
  extractedData: ExtractedDocumentData;
  confidence: Record<string, number>;
  arithmeticValid: boolean;
  arithmeticWarnings: string[];
  duplicateSignals: DuplicateSignalDto[];
}

export interface DocumentExtractionRepository {
  create(
    input: CreateDocumentExtractionInput,
    actorUserId: string,
  ): Promise<DocumentExtractionRecord>;
  listByDocument(
    storeId: string,
    documentId: string,
    actorUserId: string,
  ): Promise<DocumentExtractionRecord[]>;
  listLatestByStore(
    storeId: string,
    actorUserId: string,
  ): Promise<Map<string, DocumentExtractionRecord>>;
  markReviewed(
    input: {
      storeId: string;
      extractionId: string;
      reviewerUserId: string;
      decision: "approved" | "rejected";
      note: string | null;
    },
    actorUserId: string,
  ): Promise<DocumentExtractionRecord | null>;
}
