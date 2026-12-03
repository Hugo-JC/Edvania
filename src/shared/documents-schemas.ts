import { z } from "zod";
import {
  type DocumentStatus,
  DOCUMENT_TYPES,
  type DocumentType,
} from "./constants.ts";

export const uploadDocumentBodySchema = z.object({
  originalFilename: z.string().trim().min(1).max(160),
  mimeType: z.string().trim().min(3).max(80),
  docType: z.enum(DOCUMENT_TYPES).default("invoice"),
  relatedOrderId: z.string().uuid().optional().nullable(),
  contentBase64: z
    .string()
    .min(1)
    .max(15 * 1024 * 1024),
});

export const extractDocumentBodySchema = z.object({
  hintIssuer: z.string().trim().max(120).optional(),
  hintReferenceNumber: z.string().trim().max(80).optional(),
  hintTotalAoa: z.coerce
    .number()
    .finite()
    .nonnegative()
    .max(1_000_000_000)
    .optional(),
});

export const extractedDocumentItemSchema = z.object({
  description: z.string().trim().min(1).max(160),
  quantity: z.number().finite().positive().max(1_000_000),
  unitPriceAoa: z.number().finite().nonnegative().max(1_000_000_000),
  lineTotalAoa: z.number().finite().nonnegative().max(1_000_000_000),
});

export const extractedDocumentDataSchema = z.object({
  issuerName: z.string().trim().max(160).nullable(),
  issuerTaxId: z.string().trim().max(64).nullable(),
  documentDate: z.string().trim().max(40).nullable(),
  referenceNumber: z.string().trim().max(80).nullable(),
  currency: z.string().trim().min(3).max(8).default("AOA"),
  subtotalAoa: z.number().finite().nonnegative().nullable(),
  taxAoa: z.number().finite().nonnegative().nullable(),
  totalAoa: z.number().finite().nonnegative().nullable(),
  items: z.array(extractedDocumentItemSchema).max(50),
  rawSummary: z.string().trim().max(500),
});

export const reviewDocumentBodySchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    note: z.string().trim().max(400).optional(),
    relatedOrderId: z.string().uuid().optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (
      data.decision === "rejected" &&
      (!data.note || data.note.trim().length < 3)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Indique o motivo da rejeição (mínimo 3 caracteres).",
        path: ["note"],
      });
    }
  });

export const commercialHistoryQuerySchema = z.object({
  type: z
    .enum(["all", "order", "inventory", "document", "audit"])
    .default("all"),
  search: z.string().trim().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type ExtractedDocumentItem = z.infer<typeof extractedDocumentItemSchema>;
export type ExtractedDocumentData = z.infer<typeof extractedDocumentDataSchema>;

export interface DuplicateSignalDto {
  kind: "exact_file_hash" | "reference_and_total";
  matchedDocumentId: string;
  matchedFilename: string;
  matchedCreatedAt: string;
  message: string;
}

export interface DocumentExtractionDto {
  id: string;
  storeId: string;
  documentId: string;
  provider: string;
  extractedData: ExtractedDocumentData;
  confidence: Record<string, number>;
  arithmeticValid: boolean;
  arithmeticWarnings: string[];
  duplicateSignals: DuplicateSignalDto[];
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  reviewDecision: "approved" | "rejected" | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface DocumentSummaryDto {
  id: string;
  storeId: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash: string;
  docType: DocumentType | string;
  status: DocumentStatus;
  uploadedByUserId: string;
  relatedOrderId: string | null;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  duplicateOfDocumentId: string | null;
  latestExtraction: DocumentExtractionDto | null;
  createdAt: string;
  updatedAt: string;
}

export type CommercialHistoryEntryType =
  | "order"
  | "inventory"
  | "document"
  | "audit";

export interface CommercialHistoryEntryDto {
  id: string;
  entryType: CommercialHistoryEntryType;
  occurredAt: string;
  title: string;
  subtitle: string;
  status: string;
  amountAoa: number | null;
  referenceId: string;
  referenceCode: string | null;
  actorUserId: string | null;
  metadata: Record<string, string | number | boolean | null>;
}
