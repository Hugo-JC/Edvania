import express, { type Request, type Response } from "express";
import {
  centralReadQuerySchema,
  confirmPendingActionSchema,
  conversationFilterSchema,
  createConversationSchema,
  handoffConversationSchema,
  sendConversationMessageSchema,
  updateQuotaSchema,
} from "../../../shared/conversations-ai-schemas.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { ConversationEngine } from "./service.ts";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseConversationId(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!UUID_REGEX.test(value)) {
    throw new AppError(
      "Identificador de conversa inválido.",
      400,
      "VALIDATION_ERROR",
    );
  }
  return value;
}

export function createConversationsRouter(deps: {
  conversationEngine: ConversationEngine;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth, deps.guards.requireStoreMembership);

  router.get(
    "/",
    deps.guards.requirePermission("conversations:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = conversationFilterSchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Filtro de conversas inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const conversations = await deps.conversationEngine.listConversations(
        auth.user.id,
        storeContext.store.id,
        parsed.data,
      );
      res.status(200).json({ conversations });
    }),
  );

  router.post(
    "/",
    requireCsrf,
    deps.guards.requirePermission("conversations:reply"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = createConversationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de conversa inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const conversation = await deps.conversationEngine.createConversation(
        auth.user.id,
        storeContext.store,
        parsed.data,
      );
      res.status(201).json({ conversation });
    }),
  );

  router.post(
    "/central-query",
    requireCsrf,
    deps.guards.requirePermission("conversations:central_command"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = centralReadQuerySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Consulta central inválida.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const result = await deps.conversationEngine.runCentralReadQuery(
        auth.user.id,
        storeContext.membership.role,
        storeContext.store,
        parsed.data,
      );
      res.status(200).json(result);
    }),
  );

  router.post(
    "/retention/purge",
    requireCsrf,
    deps.guards.requirePermission("customers:export_delete"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const result = await deps.conversationEngine.purgeExpiredRetention(
        auth.user.id,
        storeContext.store.id,
      );
      res.status(200).json(result);
    }),
  );

  router.get(
    "/:conversationId",
    deps.guards.requirePermission("conversations:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const conversationId = parseConversationId(req.params.conversationId);
      const conversation = await deps.conversationEngine.getConversationDetail(
        auth.user.id,
        storeContext.store.id,
        conversationId,
      );
      res.status(200).json({ conversation });
    }),
  );

  router.post(
    "/:conversationId/messages",
    requireCsrf,
    deps.guards.requirePermission("conversations:reply"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = sendConversationMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Mensagem inválida.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const conversationId = parseConversationId(req.params.conversationId);
      const result = await deps.conversationEngine.processMessage(
        auth.user.id,
        storeContext.membership.role,
        storeContext.store,
        conversationId,
        parsed.data,
      );
      res.status(200).json(result);
    }),
  );

  router.post(
    "/:conversationId/confirm",
    requireCsrf,
    deps.guards.requirePermission("conversations:reply"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = confirmPendingActionSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Confirmação inválida.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const conversationId = parseConversationId(req.params.conversationId);
      const conversation = await deps.conversationEngine.confirmPendingAction(
        auth.user.id,
        storeContext.membership.role,
        storeContext.store,
        conversationId,
        parsed.data,
      );
      res.status(200).json({ conversation });
    }),
  );

  router.post(
    "/:conversationId/handoff",
    requireCsrf,
    deps.guards.requirePermission("conversations:reply"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = handoffConversationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Motivo de handoff inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const conversationId = parseConversationId(req.params.conversationId);
      const conversation = await deps.conversationEngine.setHandoff(
        auth.user.id,
        storeContext.store.id,
        conversationId,
        parsed.data.reason,
      );
      res.status(200).json({ conversation });
    }),
  );

  router.post(
    "/:conversationId/close",
    requireCsrf,
    deps.guards.requirePermission("conversations:reply"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const conversationId = parseConversationId(req.params.conversationId);
      const conversation = await deps.conversationEngine.closeConversation(
        auth.user.id,
        storeContext.store.id,
        conversationId,
      );
      res.status(200).json({ conversation });
    }),
  );

  return router;
}

export function createAiUsageRouter(deps: {
  conversationEngine: ConversationEngine;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth, deps.guards.requireStoreMembership);

  router.get(
    "/",
    deps.guards.requirePermission("usage:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const summary = await deps.conversationEngine.getAiUsageSummary(
        auth.user.id,
        storeContext.store.id,
      );
      res.status(200).json(summary);
    }),
  );

  router.put(
    "/quotas",
    requireCsrf,
    deps.guards.requirePermission("store:update"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = updateQuotaSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Configuração de quota inválida.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const quota = await deps.conversationEngine.updateAiQuota(
        auth.user.id,
        storeContext.store.id,
        parsed.data,
      );
      res.status(200).json({ quota });
    }),
  );

  return router;
}
