import express, { type Request, type Response } from "express";
import { z } from "zod";
import {
  extractDocumentBodySchema,
  reviewDocumentBodySchema,
  uploadDocumentBodySchema,
} from "../../../shared/documents-schemas.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import type { DocumentWorkflowService } from "../documents/service.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { PrivateStorageService } from "./service.ts";

const signedUrlBodySchema = z.object({
  expiresInSeconds: z.coerce.number().int().min(10).max(300).optional(),
});

export function createStoreDocumentsRouter(deps: {
  storageService: PrivateStorageService;
  documentWorkflow: DocumentWorkflowService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth);

  router.get(
    "/",
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("documents:read_financial"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const documents = await deps.documentWorkflow.listDocuments(
        storeContext.store.id,
        auth.user.id,
      );
      res.status(200).json({ documents });
    }),
  );

  router.post(
    "/",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("documents:upload"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = uploadDocumentBodySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Payload de documento inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const cleanedBase64 = parsed.data.contentBase64.replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleanedBase64)) {
        throw new AppError("Conteúdo base64 inválido.", 400, "INVALID_BASE64");
      }
      const content = Buffer.from(cleanedBase64, "base64");

      const canReadFinancial = storeContext.permissions.includes(
        "documents:read_financial",
      );

      // Staff não pode vincular nem enumerar encomendas financeiras via upload sem permissão
      const relatedOrderId = canReadFinancial
        ? (parsed.data.relatedOrderId ?? null)
        : null;

      const document = await deps.storageService.uploadStoreDocument({
        storeId: storeContext.store.id,
        actorUserId: auth.user.id,
        originalFilename: parsed.data.originalFilename,
        declaredMimeType: parsed.data.mimeType,
        docType: parsed.data.docType,
        relatedOrderId,
        canInspectDuplicates: canReadFinancial,
        content,
      });

      res.status(201).json({
        document: {
          ...document,
          latestExtraction: null,
        },
      });
    }),
  );

  router.get(
    "/download",
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("documents:read_financial"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const token =
        typeof req.query.token === "string" ? req.query.token.trim() : "";
      if (!token) {
        throw new AppError(
          "Token de descarga obrigatório.",
          400,
          "TOKEN_REQUIRED",
        );
      }

      const { document, content } =
        await deps.storageService.downloadWithSignedToken({
          storeId: storeContext.store.id,
          actorUserId: auth.user.id,
          token,
        });

      res.setHeader("Content-Type", document.mimeType);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${document.originalFilename}"`,
      );
      res.status(200).send(content);
    }),
  );

  router.get(
    "/:documentId",
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("documents:read_financial"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const documentId =
        typeof req.params.documentId === "string"
          ? req.params.documentId.trim()
          : "";
      if (!documentId) {
        throw new AppError(
          "Identificador do documento obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const detail = await deps.documentWorkflow.getDocumentDetail({
        storeId: storeContext.store.id,
        documentId,
        actorUserId: auth.user.id,
      });
      res.status(200).json(detail);
    }),
  );

  router.post(
    "/:documentId/extract",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("documents:review"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const documentId =
        typeof req.params.documentId === "string"
          ? req.params.documentId.trim()
          : "";
      if (!documentId) {
        throw new AppError(
          "Identificador do documento obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const parsed = extractDocumentBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ??
            "Parâmetros de extração inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const result = await deps.documentWorkflow.extractDocument({
        storeId: storeContext.store.id,
        documentId,
        actorUserId: auth.user.id,
        hints: {
          issuer: parsed.data.hintIssuer,
          referenceNumber: parsed.data.hintReferenceNumber,
          totalAoa: parsed.data.hintTotalAoa,
        },
      });
      res.status(200).json(result);
    }),
  );

  router.post(
    "/:documentId/review",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("documents:review"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const documentId =
        typeof req.params.documentId === "string"
          ? req.params.documentId.trim()
          : "";
      if (!documentId) {
        throw new AppError(
          "Identificador do documento obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const parsed = reviewDocumentBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de revisão inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const result = await deps.documentWorkflow.reviewDocument({
        storeId: storeContext.store.id,
        documentId,
        actorUserId: auth.user.id,
        decision: parsed.data.decision,
        note: parsed.data.note,
        relatedOrderId: parsed.data.relatedOrderId,
      });
      res.status(200).json(result);
    }),
  );

  router.post(
    "/:documentId/signed-url",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("documents:read_financial"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const documentId =
        typeof req.params.documentId === "string"
          ? req.params.documentId.trim()
          : "";
      if (!documentId) {
        throw new AppError(
          "Identificador do documento obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const parsed = signedUrlBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError("Parâmetros inválidos.", 400, "VALIDATION_ERROR");
      }

      const signed = await deps.storageService.createSignedDownloadUrl({
        storeId: storeContext.store.id,
        documentId,
        actorUserId: auth.user.id,
        expiresInSeconds: parsed.data.expiresInSeconds,
      });

      res.status(200).json(signed);
    }),
  );

  router.delete(
    "/:documentId",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("store:archive"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const documentId =
        typeof req.params.documentId === "string"
          ? req.params.documentId.trim()
          : "";
      if (!documentId) {
        throw new AppError(
          "Identificador do documento obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      await deps.storageService.deleteStoreDocument({
        storeId: storeContext.store.id,
        documentId,
        actorUserId: auth.user.id,
      });

      res.status(200).json({ ok: true });
    }),
  );

  return router;
}
