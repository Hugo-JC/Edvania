import { roundAoa } from "../../../shared/catalog-inventory-schemas.ts";
import {
  type ExtractedDocumentData,
  type ExtractedDocumentItem,
  extractedDocumentDataSchema,
} from "../../../shared/documents-schemas.ts";
import type {
  OCRProvider,
  OCRProviderInput,
  OCRProviderResult,
} from "./types.ts";
import { sanitizeOcrText } from "./validation.ts";

function parseNumberSafe(raw: string | undefined): number | null {
  if (!raw) return null;
  const normalized = raw.replace(/\s+/g, "").replace(",", ".");
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return roundAoa(parsed);
}

function extractReadableText(content: Buffer): string {
  // Decodifica texto UTF-8 legível presente em PDFs/meta-marcadores sintéticos de teste
  return (
    content
      .toString("utf8")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: strip binary control bytes while preserving newline for line parsing
      .replace(/[\u0000-\u0009\u000B-\u001F\u007F-\u009F]+/g, " ")
  );
}

export class MockOCRProvider implements OCRProvider {
  readonly name = "mock-ocr";

  async extract(input: OCRProviderInput): Promise<OCRProviderResult> {
    const text = extractReadableText(input.content);
    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    let issuerName: string | null = null;
    let issuerTaxId: string | null = null;
    let documentDate: string | null = null;
    let referenceNumber: string | null = null;
    let subtotalAoa: number | null = null;
    let taxAoa: number | null = null;
    let totalAoa: number | null = null;
    const items: ExtractedDocumentItem[] = [];
    let matchedStructuredMarkers = 0;

    for (const line of lines) {
      if (line.toUpperCase().startsWith("ISSUER:")) {
        issuerName = sanitizeOcrText(line.slice("ISSUER:".length), 140) || null;
        matchedStructuredMarkers += 1;
      } else if (line.toUpperCase().startsWith("NIF:")) {
        issuerTaxId = sanitizeOcrText(line.slice("NIF:".length), 40) || null;
        matchedStructuredMarkers += 1;
      } else if (line.toUpperCase().startsWith("DATE:")) {
        documentDate = sanitizeOcrText(line.slice("DATE:".length), 32) || null;
        matchedStructuredMarkers += 1;
      } else if (line.toUpperCase().startsWith("REF:")) {
        referenceNumber =
          sanitizeOcrText(line.slice("REF:".length), 64) || null;
        matchedStructuredMarkers += 1;
      } else if (line.toUpperCase().startsWith("SUBTOTAL:")) {
        subtotalAoa = parseNumberSafe(line.slice("SUBTOTAL:".length));
        matchedStructuredMarkers += 1;
      } else if (line.toUpperCase().startsWith("TAX:")) {
        taxAoa = parseNumberSafe(line.slice("TAX:".length));
        matchedStructuredMarkers += 1;
      } else if (line.toUpperCase().startsWith("TOTAL:")) {
        totalAoa = parseNumberSafe(line.slice("TOTAL:".length));
        matchedStructuredMarkers += 1;
      } else if (line.toUpperCase().startsWith("ITEM:")) {
        const parts = line
          .slice("ITEM:".length)
          .split("|")
          .map((p) => p.trim());
        const desc = sanitizeOcrText(parts[0] ?? "", 140);
        const qty = Number((parts[1] ?? "").replace(",", "."));
        const unitPrice = parseNumberSafe(parts[2]);
        const lineTotal = parseNumberSafe(parts[3]);
        if (
          desc.length > 0 &&
          Number.isFinite(qty) &&
          qty > 0 &&
          unitPrice !== null &&
          lineTotal !== null
        ) {
          items.push({
            description: desc,
            quantity: qty,
            unitPriceAoa: unitPrice,
            lineTotalAoa: lineTotal,
          });
          matchedStructuredMarkers += 1;
        }
      }
    }

    if (input.hints?.issuer && !issuerName) {
      issuerName = sanitizeOcrText(input.hints.issuer, 140) || null;
    }
    if (input.hints?.referenceNumber && !referenceNumber) {
      referenceNumber =
        sanitizeOcrText(input.hints.referenceNumber, 64) || null;
    }
    if (input.hints?.totalAoa !== undefined && totalAoa === null) {
      totalAoa = roundAoa(input.hints.totalAoa);
    }

    if (matchedStructuredMarkers === 0) {
      // Fallback determinístico baseado em metadados para imagens binárias sem marcadores textuais
      const shortSeed = input.document.sha256Hash.slice(0, 6).toUpperCase();
      if (input.document.docType === "payment_proof") {
        issuerName = issuerName ?? "Transferência Bancária (Mock OCR)";
        referenceNumber = referenceNumber ?? `TRF-${shortSeed}`;
        documentDate = documentDate ?? input.document.createdAt.slice(0, 10);
        const base = totalAoa ?? 24500;
        subtotalAoa = base;
        taxAoa = 0;
        totalAoa = base;
      } else {
        issuerName = issuerName ?? "Fornecedor Comercial Angola (Mock OCR)";
        issuerTaxId = issuerTaxId ?? "5410009988";
        referenceNumber = referenceNumber ?? `FT-${shortSeed}`;
        documentDate = documentDate ?? input.document.createdAt.slice(0, 10);
        const unitPrice = totalAoa ?? 12500;
        items.push({
          description: sanitizeOcrText(
            `Mercadoria (${input.document.originalFilename})`,
            120,
          ),
          quantity: 1,
          unitPriceAoa: unitPrice,
          lineTotalAoa: unitPrice,
        });
        subtotalAoa = unitPrice;
        taxAoa = 0;
        totalAoa = unitPrice;
      }
    }

    const rawSummary = sanitizeOcrText(
      `OCR (${this.name}) — ${issuerName ?? "Emitente desconhecido"} · Ref: ${referenceNumber ?? "N/D"} · Total: ${totalAoa !== null ? `${totalAoa.toFixed(2)} Kz` : "N/D"}`,
      480,
    );

    const validatedData: ExtractedDocumentData =
      extractedDocumentDataSchema.parse({
        issuerName,
        issuerTaxId,
        documentDate,
        referenceNumber,
        currency: "AOA",
        subtotalAoa,
        taxAoa,
        totalAoa,
        items,
        rawSummary,
      });

    const baseConf = matchedStructuredMarkers > 0 ? 0.94 : 0.78;
    return {
      provider: this.name,
      extractedData: validatedData,
      confidence: {
        issuerName: validatedData.issuerName ? baseConf : 0.2,
        referenceNumber: validatedData.referenceNumber ? baseConf : 0.25,
        totalAoa: validatedData.totalAoa !== null ? baseConf : 0.15,
        items: validatedData.items.length > 0 ? baseConf : 0.5,
      },
    };
  }
}
