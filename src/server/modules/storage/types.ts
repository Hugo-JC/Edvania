export type AllowedDocumentMimeType =
  | "application/pdf"
  | "image/png"
  | "image/jpeg"
  | "image/webp";

export interface DocumentRecord {
  id: string;
  storeId: string;
  storageBucket: string;
  storagePath: string;
  originalFilename: string;
  mimeType: AllowedDocumentMimeType;
  sizeBytes: number;
  sha256Hash: string;
  docType: string;
  status: "uploaded" | "extracted" | "pending_review" | "approved" | "rejected";
  uploadedByUserId: string;
  relatedOrderId: string | null;
  reviewedByUserId: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  duplicateOfDocumentId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentMetadataRepository {
  create(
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
  ): Promise<DocumentRecord>;
  listByStore(storeId: string, actorUserId: string): Promise<DocumentRecord[]>;
  findById(
    documentId: string,
    actorUserId: string,
  ): Promise<DocumentRecord | null>;
  findByHashInStore(
    storeId: string,
    sha256Hash: string,
    actorUserId: string,
    excludeDocumentId?: string,
  ): Promise<DocumentRecord | null>;
  updateReviewAndStatus(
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
  ): Promise<DocumentRecord | null>;
  deleteById(documentId: string, actorUserId: string): Promise<boolean>;
}

export interface ObjectStorageBackend {
  readonly driver: "local" | "supabase";
  putObject(input: {
    bucket: string;
    objectKey: string;
    content: Buffer;
    mimeType: AllowedDocumentMimeType;
  }): Promise<void>;
  getObject(input: { bucket: string; objectKey: string }): Promise<Buffer>;
  deleteObject(input: { bucket: string; objectKey: string }): Promise<void>;
  createSignedDownloadUrl(input: {
    bucket: string;
    objectKey: string;
    storeId: string;
    documentId: string;
    expiresInSeconds: number;
  }): Promise<{ url: string; expiresAt: string }>;
}
