import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import type {
  AllowedDocumentMimeType,
  DocumentMetadataRepository,
  DocumentRecord,
  ObjectStorageBackend,
} from "./types.ts";

export const STORE_DOCUMENTS_BUCKET = "store-documents";
export const MAX_DOCUMENT_SIZE_BYTES = 10 * 1024 * 1024; // 10 MiB

const MIME_TO_EXTENSIONS: Record<AllowedDocumentMimeType, readonly string[]> = {
  "application/pdf": [".pdf"],
  "image/png": [".png"],
  "image/jpeg": [".jpg", ".jpeg"],
  "image/webp": [".webp"],
};

export function sanitizeOriginalFilename(rawName: string): string {
  const base = path.basename(rawName).replaceAll(/[\r\n\0]/g, "");
  const cleaned = base.replaceAll(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  return cleaned || "documento";
}

export function detectMimeFromMagicBytes(
  buffer: Buffer,
): AllowedDocumentMimeType | null {
  if (buffer.length >= 5) {
    if (
      buffer[0] === 0x25 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x44 &&
      buffer[3] === 0x46 &&
      buffer[4] === 0x2d
    ) {
      return "application/pdf";
    }
  }

  if (buffer.length >= 8) {
    if (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return "image/png";
    }
  }

  if (buffer.length >= 3) {
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return "image/jpeg";
    }
  }

  if (buffer.length >= 12) {
    const riff = buffer.subarray(0, 4).toString("ascii");
    const webp = buffer.subarray(8, 12).toString("ascii");
    if (riff === "RIFF" && webp === "WEBP") {
      return "image/webp";
    }
  }

  return null;
}

export function validateDocumentUpload(input: {
  originalFilename: string;
  declaredMimeType: string;
  content: Buffer;
}): {
  mimeType: AllowedDocumentMimeType;
  extension: string;
  sanitizedFilename: string;
  sha256Hash: string;
} {
  if (input.content.length === 0) {
    throw new AppError("O ficheiro está vazio.", 400, "EMPTY_FILE");
  }
  if (input.content.length > MAX_DOCUMENT_SIZE_BYTES) {
    throw new AppError(
      "O ficheiro excede o limite máximo de 10 MB.",
      413,
      "FILE_TOO_LARGE",
    );
  }

  const declared = input.declaredMimeType.trim().toLowerCase();
  if (!(declared in MIME_TO_EXTENSIONS)) {
    throw new AppError(
      "Tipo MIME não permitido para documentos privados.",
      400,
      "INVALID_FILE_TYPE",
    );
  }

  const mimeType = declared as AllowedDocumentMimeType;
  const sanitizedFilename = sanitizeOriginalFilename(input.originalFilename);
  const ext = path.extname(sanitizedFilename).toLowerCase();
  const allowedExts = MIME_TO_EXTENSIONS[mimeType];
  if (!allowedExts.includes(ext)) {
    throw new AppError(
      "A extensão do ficheiro não corresponde ao tipo MIME declarado.",
      400,
      "INVALID_FILE_EXTENSION",
    );
  }

  const detectedMime = detectMimeFromMagicBytes(input.content);
  if (detectedMime !== mimeType) {
    throw new AppError(
      "A assinatura binária do ficheiro não corresponde ao formato declarado.",
      400,
      "FILE_SIGNATURE_MISMATCH",
    );
  }

  const sha256Hash = crypto
    .createHash("sha256")
    .update(input.content)
    .digest("hex");

  return {
    mimeType,
    extension: allowedExts[0],
    sanitizedFilename,
    sha256Hash,
  };
}

interface SignedDownloadClaims {
  storeId: string;
  documentId: string;
  objectKey: string;
  exp: number;
}

export class SignedUrlSigner {
  private readonly secret: Buffer;

  constructor(secretValue?: string) {
    this.secret = secretValue
      ? Buffer.from(secretValue, "utf8")
      : crypto.randomBytes(32);
  }

  sign(claims: SignedDownloadClaims): string {
    const payload = Buffer.from(JSON.stringify(claims), "utf8").toString(
      "base64url",
    );
    const sig = crypto
      .createHmac("sha256", this.secret)
      .update(payload)
      .digest("base64url");
    return `${payload}.${sig}`;
  }

  verify(token: string): SignedDownloadClaims {
    const parts = token.split(".");
    if (parts.length !== 2) {
      throw new AppError("Token de descarga inválido.", 403, "INVALID_TOKEN");
    }
    const [payload, sig] = parts;
    if (!payload || !sig) {
      throw new AppError("Token de descarga inválido.", 403, "INVALID_TOKEN");
    }

    const expectedSig = crypto
      .createHmac("sha256", this.secret)
      .update(payload)
      .digest("base64url");
    const sigBuf = Buffer.from(sig, "utf8");
    const expectedBuf = Buffer.from(expectedSig, "utf8");

    if (
      sigBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(sigBuf, expectedBuf)
    ) {
      throw new AppError(
        "Assinatura do token de descarga inválida.",
        403,
        "INVALID_TOKEN",
      );
    }

    let parsed: SignedDownloadClaims;
    try {
      parsed = JSON.parse(
        Buffer.from(payload, "base64url").toString("utf8"),
      ) as SignedDownloadClaims;
    } catch {
      throw new AppError("Token de descarga malformado.", 403, "INVALID_TOKEN");
    }

    if (
      typeof parsed.storeId !== "string" ||
      typeof parsed.documentId !== "string" ||
      typeof parsed.objectKey !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      throw new AppError("Token de descarga incompleto.", 403, "INVALID_TOKEN");
    }

    if (Date.now() > parsed.exp) {
      throw new AppError("URL assinado expirado.", 403, "SIGNED_URL_EXPIRED");
    }

    return parsed;
  }
}

export class LocalPrivateObjectStorage implements ObjectStorageBackend {
  readonly driver = "local" as const;
  private readonly baseDir: string;
  private readonly signer: SignedUrlSigner;

  constructor(rootDir: string, signingSecret?: string) {
    this.baseDir = path.resolve(rootDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
    this.signer = new SignedUrlSigner(signingSecret);
  }

  private resolveSafePath(bucket: string, objectKey: string): string {
    if (bucket !== STORE_DOCUMENTS_BUCKET) {
      throw new AppError("Bucket inválido.", 403, "INVALID_BUCKET");
    }
    if (
      !objectKey.startsWith("stores/") ||
      objectKey.includes("..") ||
      objectKey.includes("\\")
    ) {
      throw new AppError(
        "Caminho de objeto inválido.",
        403,
        "PATH_TRAVERSAL_BLOCKED",
      );
    }

    const bucketRoot = path.resolve(this.baseDir, bucket);
    fs.mkdirSync(bucketRoot, { recursive: true });
    const resolved = path.resolve(bucketRoot, objectKey);
    if (!resolved.startsWith(bucketRoot + path.sep)) {
      throw new AppError(
        "Acesso fora do diretório confinado bloqueado.",
        403,
        "PATH_TRAVERSAL_BLOCKED",
      );
    }
    return resolved;
  }

  async putObject(input: {
    bucket: string;
    objectKey: string;
    content: Buffer;
    mimeType: AllowedDocumentMimeType;
  }): Promise<void> {
    const targetPath = this.resolveSafePath(input.bucket, input.objectKey);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, input.content);
  }

  async getObject(input: {
    bucket: string;
    objectKey: string;
  }): Promise<Buffer> {
    const targetPath = this.resolveSafePath(input.bucket, input.objectKey);
    if (!fs.existsSync(targetPath)) {
      throw new AppError(
        "Objeto não encontrado no storage privado.",
        404,
        "OBJECT_NOT_FOUND",
      );
    }
    return fs.readFileSync(targetPath);
  }

  async deleteObject(input: {
    bucket: string;
    objectKey: string;
  }): Promise<void> {
    const targetPath = this.resolveSafePath(input.bucket, input.objectKey);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  }

  async createSignedDownloadUrl(input: {
    bucket: string;
    objectKey: string;
    storeId: string;
    documentId: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; expiresAt: string }> {
    this.resolveSafePath(input.bucket, input.objectKey);
    const exp = Date.now() + input.expiresInSeconds * 1000;
    const token = this.signer.sign({
      storeId: input.storeId,
      documentId: input.documentId,
      objectKey: input.objectKey,
      exp,
    });
    return {
      url: `/api/stores/${input.storeId}/documents/download?token=${encodeURIComponent(token)}`,
      expiresAt: new Date(exp).toISOString(),
    };
  }

  verifySignedToken(token: string): SignedDownloadClaims {
    return this.signer.verify(token);
  }
}

export class SupabasePrivateObjectStorage implements ObjectStorageBackend {
  readonly driver = "supabase" as const;
  private readonly client: SupabaseClient;

  constructor(supabaseUrl: string, serviceRoleKey: string) {
    this.client = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async putObject(input: {
    bucket: string;
    objectKey: string;
    content: Buffer;
    mimeType: AllowedDocumentMimeType;
  }): Promise<void> {
    const { error } = await this.client.storage
      .from(input.bucket)
      .upload(input.objectKey, input.content, {
        contentType: input.mimeType,
        upsert: false,
      });
    if (error) {
      throw new AppError(
        "Falha ao gravar objeto no Supabase Storage.",
        502,
        "STORAGE_UPLOAD_FAILED",
      );
    }
  }

  async getObject(input: {
    bucket: string;
    objectKey: string;
  }): Promise<Buffer> {
    const { data, error } = await this.client.storage
      .from(input.bucket)
      .download(input.objectKey);
    if (error || !data) {
      throw new AppError(
        "Objeto não encontrado no Supabase Storage.",
        404,
        "OBJECT_NOT_FOUND",
      );
    }
    return Buffer.from(await data.arrayBuffer());
  }

  async deleteObject(input: {
    bucket: string;
    objectKey: string;
  }): Promise<void> {
    const { error } = await this.client.storage
      .from(input.bucket)
      .remove([input.objectKey]);
    if (error) {
      throw new AppError(
        "Falha ao remover objeto do Supabase Storage.",
        502,
        "STORAGE_DELETE_FAILED",
      );
    }
  }

  async createSignedDownloadUrl(input: {
    bucket: string;
    objectKey: string;
    storeId: string;
    documentId: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; expiresAt: string }> {
    const { data, error } = await this.client.storage
      .from(input.bucket)
      .createSignedUrl(input.objectKey, input.expiresInSeconds);
    if (error || !data?.signedUrl) {
      throw new AppError(
        "Falha ao gerar URL assinado no Supabase Storage.",
        502,
        "STORAGE_SIGNED_URL_FAILED",
      );
    }
    return {
      url: data.signedUrl,
      expiresAt: new Date(
        Date.now() + input.expiresInSeconds * 1000,
      ).toISOString(),
    };
  }
}

export class InMemoryDocumentRepository implements DocumentMetadataRepository {
  private readonly records = new Map<string, DocumentRecord>();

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
    _actorUserId: string,
  ): Promise<DocumentRecord> {
    const now = new Date().toISOString();
    const record: DocumentRecord = {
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
    this.records.set(record.id, record);
    return { ...record };
  }

  async listByStore(
    storeId: string,
    _actorUserId: string,
  ): Promise<DocumentRecord[]> {
    return [...this.records.values()]
      .filter((doc) => doc.storeId === storeId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((doc) => ({ ...doc }));
  }

  async findById(
    documentId: string,
    _actorUserId: string,
  ): Promise<DocumentRecord | null> {
    const found = this.records.get(documentId);
    return found ? { ...found } : null;
  }

  async findByHashInStore(
    storeId: string,
    sha256Hash: string,
    _actorUserId: string,
    excludeDocumentId?: string,
  ): Promise<DocumentRecord | null> {
    const found = [...this.records.values()].find(
      (doc) =>
        doc.storeId === storeId &&
        doc.sha256Hash === sha256Hash &&
        doc.id !== excludeDocumentId,
    );
    return found ? { ...found } : null;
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
    _actorUserId: string,
  ): Promise<DocumentRecord | null> {
    const existing = this.records.get(input.documentId);
    if (!existing || existing.storeId !== input.storeId) {
      return null;
    }

    const updated: DocumentRecord = {
      ...existing,
      status: input.status,
      relatedOrderId:
        input.relatedOrderId !== undefined
          ? input.relatedOrderId
          : existing.relatedOrderId,
      reviewedByUserId:
        input.reviewedByUserId !== undefined
          ? input.reviewedByUserId
          : existing.reviewedByUserId,
      reviewedAt:
        input.reviewedAt !== undefined ? input.reviewedAt : existing.reviewedAt,
      reviewNote:
        input.reviewNote !== undefined ? input.reviewNote : existing.reviewNote,
      duplicateOfDocumentId:
        input.duplicateOfDocumentId !== undefined
          ? input.duplicateOfDocumentId
          : existing.duplicateOfDocumentId,
      updatedAt: new Date().toISOString(),
    };
    this.records.set(updated.id, updated);
    return { ...updated };
  }

  async deleteById(documentId: string, _actorUserId: string): Promise<boolean> {
    return this.records.delete(documentId);
  }
}

export class PrivateStorageService {
  constructor(
    private readonly metadataRepo: DocumentMetadataRepository,
    private readonly storageBackend: ObjectStorageBackend,
    private readonly audit: AuditService,
  ) {}

  async uploadStoreDocument(input: {
    storeId: string;
    actorUserId: string;
    originalFilename: string;
    declaredMimeType: string;
    docType: string;
    relatedOrderId?: string | null;
    canInspectDuplicates?: boolean;
    content: Buffer;
  }): Promise<DocumentRecord> {
    const validated = validateDocumentUpload({
      originalFilename: input.originalFilename,
      declaredMimeType: input.declaredMimeType,
      content: input.content,
    });

    const documentId = crypto.randomUUID();
    const objectKey = `stores/${input.storeId}/documents/${documentId}${validated.extension}`;

    await this.storageBackend.putObject({
      bucket: STORE_DOCUMENTS_BUCKET,
      objectKey,
      content: input.content,
      mimeType: validated.mimeType,
    });

    try {
      const created = await this.metadataRepo.create(
        {
          id: documentId,
          storeId: input.storeId,
          storageBucket: STORE_DOCUMENTS_BUCKET,
          storagePath: objectKey,
          originalFilename: validated.sanitizedFilename,
          mimeType: validated.mimeType,
          sizeBytes: input.content.length,
          sha256Hash: validated.sha256Hash,
          docType: input.docType.trim(),
          uploadedByUserId: input.actorUserId,
          relatedOrderId: input.relatedOrderId ?? null,
        },
        input.actorUserId,
      );

      let finalRecord = created;
      if (input.canInspectDuplicates !== false) {
        const existingSameHash = await this.metadataRepo.findByHashInStore(
          input.storeId,
          validated.sha256Hash,
          input.actorUserId,
          created.id,
        );

        if (existingSameHash) {
          const updated = await this.metadataRepo.updateReviewAndStatus(
            {
              storeId: input.storeId,
              documentId: created.id,
              status: "pending_review",
              duplicateOfDocumentId: existingSameHash.id,
            },
            input.actorUserId,
          );
          if (updated) {
            finalRecord = updated;
          }
          await this.audit.record({
            actorUserId: input.actorUserId,
            storeId: input.storeId,
            action: "document.duplicate_detected",
            targetType: "document",
            targetId: finalRecord.id,
            metadata: {
              matchedDocumentId: existingSameHash.id,
              kind: "exact_file_hash",
            },
          });
        }
      }

      await this.audit.record({
        actorUserId: input.actorUserId,
        storeId: input.storeId,
        action: "document.uploaded",
        targetType: "document",
        targetId: finalRecord.id,
        metadata: {
          mimeType: finalRecord.mimeType,
          sizeBytes: finalRecord.sizeBytes,
          docType: finalRecord.docType,
          relatedOrderId: finalRecord.relatedOrderId,
        },
      });

      return finalRecord;
    } catch (error) {
      await this.storageBackend
        .deleteObject({
          bucket: STORE_DOCUMENTS_BUCKET,
          objectKey,
        })
        .catch(() => undefined);
      throw error;
    }
  }

  async listStoreDocuments(
    storeId: string,
    actorUserId: string,
  ): Promise<DocumentRecord[]> {
    return this.metadataRepo.listByStore(storeId, actorUserId);
  }

  async createSignedDownloadUrl(input: {
    storeId: string;
    documentId: string;
    actorUserId: string;
    expiresInSeconds?: number;
  }): Promise<{ url: string; expiresAt: string }> {
    const doc = await this.metadataRepo.findById(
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

    const ttl = Math.min(Math.max(input.expiresInSeconds ?? 60, 10), 300);
    const signed = await this.storageBackend.createSignedDownloadUrl({
      bucket: doc.storageBucket,
      objectKey: doc.storagePath,
      storeId: doc.storeId,
      documentId: doc.id,
      expiresInSeconds: ttl,
    });

    await this.audit.record({
      actorUserId: input.actorUserId,
      storeId: input.storeId,
      action: "document.signed_url_issued",
      targetType: "document",
      targetId: doc.id,
    });

    return signed;
  }

  async downloadWithSignedToken(input: {
    storeId: string;
    actorUserId: string;
    token: string;
  }): Promise<{ document: DocumentRecord; content: Buffer }> {
    if (!(this.storageBackend instanceof LocalPrivateObjectStorage)) {
      throw new AppError(
        "Descarga direta disponível apenas no driver local.",
        400,
        "UNSUPPORTED_STORAGE_DRIVER",
      );
    }

    const claims = this.storageBackend.verifySignedToken(input.token);
    if (claims.storeId !== input.storeId) {
      throw new AppError(
        "Token de descarga não pertence à loja solicitada.",
        403,
        "CROSS_TENANT_STORAGE_DENIED",
      );
    }

    const doc = await this.metadataRepo.findById(
      claims.documentId,
      input.actorUserId,
    );
    if (
      doc?.storeId !== input.storeId ||
      doc.storagePath !== claims.objectKey
    ) {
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

    await this.audit.record({
      actorUserId: input.actorUserId,
      storeId: input.storeId,
      action: "document.downloaded",
      targetType: "document",
      targetId: doc.id,
    });

    return { document: doc, content };
  }

  async deleteStoreDocument(input: {
    storeId: string;
    documentId: string;
    actorUserId: string;
  }): Promise<void> {
    const doc = await this.metadataRepo.findById(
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

    const deleted = await this.metadataRepo.deleteById(
      doc.id,
      input.actorUserId,
    );
    if (!deleted) {
      throw new AppError(
        "Documento não encontrado nesta loja.",
        404,
        "DOCUMENT_NOT_FOUND",
      );
    }

    await this.storageBackend.deleteObject({
      bucket: doc.storageBucket,
      objectKey: doc.storagePath,
    });

    await this.audit.record({
      actorUserId: input.actorUserId,
      storeId: input.storeId,
      action: "document.deleted",
      targetType: "document",
      targetId: doc.id,
    });
  }
}
