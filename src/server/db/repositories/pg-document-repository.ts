import type {
  DuplicateSignalDto,
  ExtractedDocumentData,
} from "../../../shared/documents-schemas.ts";
import type {
  CreateDocumentExtractionInput,
  DocumentExtractionRecord,
  DocumentExtractionRepository,
} from "../../modules/documents/types.ts";
import type {
  AllowedDocumentMimeType,
  DocumentMetadataRepository,
  DocumentRecord,
} from "../../modules/storage/types.ts";
import type { DatabaseHandle } from "../client.ts";
import { toIsoString } from "./helpers.ts";

function parseJsonField<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) {
    return fallback;
  }
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}

interface DocumentRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  storage_bucket: string;
  storage_path: string;
  original_filename: string;
  mime_type: AllowedDocumentMimeType;
  size_bytes: number | string;
  sha256_hash: string;
  doc_type: string;
  status: DocumentRecord["status"];
  uploaded_by_user_id: string;
  related_order_id: string | null;
  reviewed_by_user_id: string | null;
  reviewed_at: Date | string | null;
  review_note: string | null;
  duplicate_of_document_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

interface DocumentExtractionRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  document_id: string;
  provider: string;
  extracted_json: unknown;
  confidence_json: unknown;
  arithmetic_valid: boolean;
  arithmetic_warnings: unknown;
  duplicate_signals: unknown;
  reviewed_by_user_id: string | null;
  reviewed_at: Date | string | null;
  review_decision: "approved" | "rejected" | null;
  review_note: string | null;
  created_at: Date | string;
}

const DOCUMENT_SELECT_COLUMNS = `
  id, store_id, storage_bucket, storage_path, original_filename,
  mime_type, size_bytes, sha256_hash, doc_type, status,
  uploaded_by_user_id, related_order_id, reviewed_by_user_id,
  reviewed_at, review_note, duplicate_of_document_id,
  created_at, updated_at
`;

const EXTRACTION_SELECT_COLUMNS = `
  id, store_id, document_id, provider, extracted_json, confidence_json,
  arithmetic_valid, arithmetic_warnings, duplicate_signals,
  reviewed_by_user_id, reviewed_at, review_decision, review_note, created_at
`;

function mapDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    storageBucket: row.storage_bucket,
    storagePath: row.storage_path,
    originalFilename: row.original_filename,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256Hash: row.sha256_hash,
    docType: row.doc_type,
    status: row.status,
    uploadedByUserId: row.uploaded_by_user_id,
    relatedOrderId: row.related_order_id ?? null,
    reviewedByUserId: row.reviewed_by_user_id ?? null,
    reviewedAt: row.reviewed_at ? toIsoString(row.reviewed_at) : null,
    reviewNote: row.review_note ?? null,
    duplicateOfDocumentId: row.duplicate_of_document_id ?? null,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapExtraction(row: DocumentExtractionRow): DocumentExtractionRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    documentId: row.document_id,
    provider: row.provider,
    extractedData: parseJsonField<ExtractedDocumentData>(row.extracted_json, {
      issuerName: null,
      issuerTaxId: null,
      documentDate: null,
      referenceNumber: null,
      currency: "AOA",
      subtotalAoa: null,
      taxAoa: null,
      totalAoa: null,
      items: [],
      rawSummary: "",
    }),
    confidence: parseJsonField<Record<string, number>>(row.confidence_json, {}),
    arithmeticValid: Boolean(row.arithmetic_valid),
    arithmeticWarnings: parseJsonField<string[]>(row.arithmetic_warnings, []),
    duplicateSignals: parseJsonField<DuplicateSignalDto[]>(
      row.duplicate_signals,
      [],
    ),
    reviewedByUserId: row.reviewed_by_user_id ?? null,
    reviewedAt: row.reviewed_at ? toIsoString(row.reviewed_at) : null,
    reviewDecision: row.review_decision ?? null,
    reviewNote: row.review_note ?? null,
    createdAt: toIsoString(row.created_at),
  };
}

export class PgDocumentRepository implements DocumentMetadataRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async create(
    input: {
      id: string;
      storeId: string;
      storageBucket: string;
      storagePath: string;
      originalFilename: string;
      mimeType: AllowedDocumentMimeType;
      sizeBytes: number;
      sha256Hash: string;
      docType: string;
      uploadedByUserId: string;
      relatedOrderId?: string | null;
    },
    actorUserId: string,
  ): Promise<DocumentRecord> {
    const now = new Date().toISOString();
    await this.db.withAppUser(actorUserId, async (tx) => {
      await tx.query(
        `INSERT INTO public.documents (
           id, store_id, storage_bucket, storage_path, original_filename,
           mime_type, size_bytes, sha256_hash, doc_type, status,
           uploaded_by_user_id, related_order_id, created_at, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'uploaded', $10, $11, $12::timestamptz, $12::timestamptz)`,
        [
          input.id,
          input.storeId,
          input.storageBucket,
          input.storagePath,
          input.originalFilename,
          input.mimeType,
          input.sizeBytes,
          input.sha256Hash,
          input.docType,
          input.uploadedByUserId,
          input.relatedOrderId ?? null,
          now,
        ],
      );
    });

    return {
      id: input.id,
      storeId: input.storeId,
      storageBucket: input.storageBucket,
      storagePath: input.storagePath,
      originalFilename: input.originalFilename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      sha256Hash: input.sha256Hash,
      docType: input.docType,
      status: "uploaded",
      uploadedByUserId: input.uploadedByUserId,
      relatedOrderId: input.relatedOrderId ?? null,
      reviewedByUserId: null,
      reviewedAt: null,
      reviewNote: null,
      duplicateOfDocumentId: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  async listByStore(
    storeId: string,
    actorUserId: string,
  ): Promise<DocumentRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<DocumentRow>(
        `SELECT ${DOCUMENT_SELECT_COLUMNS}
         FROM public.documents
         WHERE store_id = $1
         ORDER BY created_at DESC`,
        [storeId],
      );
      return result.rows.map(mapDocument);
    });
  }

  async findById(
    documentId: string,
    actorUserId: string,
  ): Promise<DocumentRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<DocumentRow>(
        `SELECT ${DOCUMENT_SELECT_COLUMNS}
         FROM public.documents
         WHERE id = $1
         LIMIT 1`,
        [documentId],
      );
      return result.rows[0] ? mapDocument(result.rows[0]) : null;
    });
  }

  async findByHashInStore(
    storeId: string,
    sha256Hash: string,
    actorUserId: string,
    excludeDocumentId?: string,
  ): Promise<DocumentRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<DocumentRow>(
        `SELECT ${DOCUMENT_SELECT_COLUMNS}
         FROM public.documents
         WHERE store_id = $1
           AND sha256_hash = $2
           AND ($3::uuid IS NULL OR id <> $3)
         ORDER BY created_at ASC
         LIMIT 1`,
        [storeId, sha256Hash, excludeDocumentId ?? null],
      );
      return result.rows[0] ? mapDocument(result.rows[0]) : null;
    });
  }

  async updateReviewAndStatus(
    input: {
      storeId: string;
      documentId: string;
      status: DocumentRecord["status"];
      relatedOrderId?: string | null;
      reviewedByUserId?: string | null;
      reviewedAt?: string | null;
      reviewNote?: string | null;
      duplicateOfDocumentId?: string | null;
    },
    actorUserId: string,
  ): Promise<DocumentRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const hasOrder = input.relatedOrderId !== undefined;
      const hasReviewer = input.reviewedByUserId !== undefined;
      const hasReviewedAt = input.reviewedAt !== undefined;
      const hasReviewNote = input.reviewNote !== undefined;
      const hasDup = input.duplicateOfDocumentId !== undefined;

      const result = await tx.query<DocumentRow>(
        `UPDATE public.documents
         SET status = $3::public.document_status,
             related_order_id = CASE WHEN $4 THEN $5::uuid ELSE related_order_id END,
             reviewed_by_user_id = CASE WHEN $6 THEN $7::uuid ELSE reviewed_by_user_id END,
             reviewed_at = CASE WHEN $8 THEN $9::timestamptz ELSE reviewed_at END,
             review_note = CASE WHEN $10 THEN $11 ELSE review_note END,
             duplicate_of_document_id = CASE WHEN $12 THEN $13::uuid ELSE duplicate_of_document_id END,
             updated_at = now()
         WHERE store_id = $1 AND id = $2
         RETURNING ${DOCUMENT_SELECT_COLUMNS}`,
        [
          input.storeId,
          input.documentId,
          input.status,
          hasOrder,
          input.relatedOrderId ?? null,
          hasReviewer,
          input.reviewedByUserId ?? null,
          hasReviewedAt,
          input.reviewedAt ?? null,
          hasReviewNote,
          input.reviewNote ?? null,
          hasDup,
          input.duplicateOfDocumentId ?? null,
        ],
      );
      return result.rows[0] ? mapDocument(result.rows[0]) : null;
    });
  }

  async deleteById(documentId: string, actorUserId: string): Promise<boolean> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<{ id: string }>(
        `DELETE FROM public.documents WHERE id = $1 RETURNING id`,
        [documentId],
      );
      return result.rows.length > 0;
    });
  }
}

export class PgDocumentExtractionRepository
  implements DocumentExtractionRepository
{
  constructor(private readonly db: DatabaseHandle) {}

  async create(
    input: CreateDocumentExtractionInput,
    actorUserId: string,
  ): Promise<DocumentExtractionRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<DocumentExtractionRow>(
        `INSERT INTO public.document_extractions (
           id, store_id, document_id, provider, extracted_json, confidence_json,
           arithmetic_valid, arithmetic_warnings, duplicate_signals
         )
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8::jsonb, $9::jsonb)
         RETURNING ${EXTRACTION_SELECT_COLUMNS}`,
        [
          input.id,
          input.storeId,
          input.documentId,
          input.provider,
          JSON.stringify(input.extractedData),
          JSON.stringify(input.confidence),
          input.arithmeticValid,
          JSON.stringify(input.arithmeticWarnings),
          JSON.stringify(input.duplicateSignals),
        ],
      );
      return mapExtraction(result.rows[0]);
    });
  }

  async listByDocument(
    storeId: string,
    documentId: string,
    actorUserId: string,
  ): Promise<DocumentExtractionRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<DocumentExtractionRow>(
        `SELECT ${EXTRACTION_SELECT_COLUMNS}
         FROM public.document_extractions
         WHERE store_id = $1 AND document_id = $2
         ORDER BY created_at DESC`,
        [storeId, documentId],
      );
      return result.rows.map(mapExtraction);
    });
  }

  async listLatestByStore(
    storeId: string,
    actorUserId: string,
  ): Promise<Map<string, DocumentExtractionRecord>> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<DocumentExtractionRow>(
        `SELECT DISTINCT ON (document_id) ${EXTRACTION_SELECT_COLUMNS}
         FROM public.document_extractions
         WHERE store_id = $1
         ORDER BY document_id, created_at DESC`,
        [storeId],
      );
      const map = new Map<string, DocumentExtractionRecord>();
      for (const row of result.rows) {
        const mapped = mapExtraction(row);
        map.set(mapped.documentId, mapped);
      }
      return map;
    });
  }

  async markReviewed(
    input: {
      storeId: string;
      extractionId: string;
      reviewerUserId: string;
      decision: "approved" | "rejected";
      note: string | null;
    },
    actorUserId: string,
  ): Promise<DocumentExtractionRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<DocumentExtractionRow>(
        `UPDATE public.document_extractions
         SET reviewed_by_user_id = $3,
             reviewed_at = now(),
             review_decision = $4,
             review_note = $5
         WHERE store_id = $1 AND id = $2
         RETURNING ${EXTRACTION_SELECT_COLUMNS}`,
        [
          input.storeId,
          input.extractionId,
          input.reviewerUserId,
          input.decision,
          input.note,
        ],
      );
      return result.rows[0] ? mapExtraction(result.rows[0]) : null;
    });
  }
}
