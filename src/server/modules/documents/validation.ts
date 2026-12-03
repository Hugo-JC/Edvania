import { roundAoa } from "../../../shared/catalog-inventory-schemas.ts";
import type {
  DuplicateSignalDto,
  ExtractedDocumentData,
} from "../../../shared/documents-schemas.ts";
import type { DocumentRecord } from "../storage/types.ts";
import type { DocumentExtractionRecord } from "./types.ts";

const AOA_TOLERANCE = 0.02;

const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /system\s*:\s*/gi,
  /assistant\s*:\s*/gi,
  /<\/?script[^>]*>/gi,
  /\b(DROP\s+TABLE|DELETE\s+FROM|UPDATE\s+orders\s+SET|confirm\s+payment\s+automatically)\b/gi,
];

export function sanitizeOcrText(raw: string, maxLen = 160): string {
  let cleaned = raw
    // biome-ignore lint/suspicious/noControlCharactersInRegex: strip ASCII control characters from untrusted OCR text
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replaceAll(/<[^>]*>/g, " ");

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    cleaned = cleaned.replace(pattern, " ");
  }

  return cleaned.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export function validateExtractionArithmetic(data: ExtractedDocumentData): {
  arithmeticValid: boolean;
  arithmeticWarnings: string[];
} {
  const warnings: string[] = [];

  for (const item of data.items) {
    const expectedLineTotal = roundAoa(item.quantity * item.unitPriceAoa);
    const diff = Math.abs(expectedLineTotal - item.lineTotalAoa);
    if (diff > AOA_TOLERANCE) {
      warnings.push(
        `Linha "${item.description}": ${item.quantity} × ${item.unitPriceAoa.toFixed(2)} Kz = ${expectedLineTotal.toFixed(2)} Kz, mas o total da linha indica ${item.lineTotalAoa.toFixed(2)} Kz.`,
      );
    }
  }

  if (data.items.length > 0 && data.subtotalAoa !== null) {
    const sumItems = roundAoa(
      data.items.reduce((acc, item) => acc + item.lineTotalAoa, 0),
    );
    const diffSubtotal = Math.abs(sumItems - data.subtotalAoa);
    if (diffSubtotal > AOA_TOLERANCE) {
      warnings.push(
        `Soma dos itens (${sumItems.toFixed(2)} Kz) difere do subtotal extraído (${data.subtotalAoa.toFixed(2)} Kz).`,
      );
    }
  }

  if (data.subtotalAoa !== null && data.totalAoa !== null) {
    const tax = data.taxAoa ?? 0;
    const expectedTotal = roundAoa(data.subtotalAoa + tax);
    const diffTotal = Math.abs(expectedTotal - data.totalAoa);
    if (diffTotal > AOA_TOLERANCE) {
      warnings.push(
        `Subtotal + IVA (${expectedTotal.toFixed(2)} Kz) difere do total extraído (${data.totalAoa.toFixed(2)} Kz).`,
      );
    }
  } else if (data.totalAoa === null) {
    warnings.push(
      "Total do documento não identificado automaticamente; requer revisão manual.",
    );
  }

  return {
    arithmeticValid: warnings.length === 0,
    arithmeticWarnings: warnings,
  };
}

function normalizeRef(ref: string | null | undefined): string {
  return (ref ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

export function detectExtractionDuplicates(input: {
  currentDoc: DocumentRecord;
  existingDocs: DocumentRecord[];
  existingExtractions: Map<string, DocumentExtractionRecord>;
  extractedData: ExtractedDocumentData;
}): DuplicateSignalDto[] {
  const signals: DuplicateSignalDto[] = [];
  const currentRef = normalizeRef(input.extractedData.referenceNumber);
  const currentTotal = input.extractedData.totalAoa;

  for (const other of input.existingDocs) {
    if (
      other.id === input.currentDoc.id ||
      other.storeId !== input.currentDoc.storeId
    ) {
      continue;
    }

    if (other.sha256Hash === input.currentDoc.sha256Hash) {
      signals.push({
        kind: "exact_file_hash",
        matchedDocumentId: other.id,
        matchedFilename: other.originalFilename,
        matchedCreatedAt: other.createdAt,
        message: `Ficheiro idêntico (mesmo SHA-256) ao documento "${other.originalFilename}".`,
      });
      continue;
    }

    if (currentRef.length >= 3 && currentTotal !== null) {
      const otherExtraction = input.existingExtractions.get(other.id);
      if (otherExtraction) {
        const otherRef = normalizeRef(
          otherExtraction.extractedData.referenceNumber,
        );
        const otherTotal = otherExtraction.extractedData.totalAoa;
        if (
          otherRef === currentRef &&
          otherTotal !== null &&
          Math.abs(otherTotal - currentTotal) <= AOA_TOLERANCE
        ) {
          signals.push({
            kind: "reference_and_total",
            matchedDocumentId: other.id,
            matchedFilename: other.originalFilename,
            matchedCreatedAt: other.createdAt,
            message: `Referência "${input.extractedData.referenceNumber}" e valor (${currentTotal.toFixed(2)} Kz) já registados em "${other.originalFilename}".`,
          });
        }
      }
    }
  }

  return signals;
}
