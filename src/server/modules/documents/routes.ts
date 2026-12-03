import express, { type Request, type Response } from "express";
import { commercialHistoryQuerySchema } from "../../../shared/documents-schemas.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { DocumentWorkflowService } from "./service.ts";

export function createCommercialHistoryRouter(deps: {
  documentWorkflow: DocumentWorkflowService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth);
  router.use(deps.guards.requireStoreMembership);

  router.get(
    "/",
    deps.guards.requirePermission("orders:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = commercialHistoryQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Filtros de histórico inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      if (
        parsed.data.type === "document" &&
        !storeContext.permissions.includes("documents:read_financial")
      ) {
        throw new AppError(
          "Sem permissão para consultar documentos financeiros no histórico.",
          403,
          "FORBIDDEN",
        );
      }

      if (
        parsed.data.type === "audit" &&
        !storeContext.permissions.includes("audit:read")
      ) {
        throw new AppError(
          "Sem permissão para consultar eventos de auditoria no histórico.",
          403,
          "FORBIDDEN",
        );
      }

      const entries = await deps.documentWorkflow.getCommercialHistory({
        storeId: storeContext.store.id,
        actorUserId: auth.user.id,
        permissions: storeContext.permissions,
        type: parsed.data.type,
        search: parsed.data.search,
        limit: parsed.data.limit,
      });

      res.status(200).json({ entries });
    }),
  );

  return router;
}
