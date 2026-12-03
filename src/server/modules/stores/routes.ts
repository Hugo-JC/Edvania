import express, { type Request, type Response } from "express";
import {
  acceptInvitationSchema,
  createStoreSchema,
  inviteMemberSchema,
  updateMemberRoleSchema,
  updateStoreSchema,
} from "../../../shared/auth-schemas.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { StoreService } from "./service.ts";

export function createStoresRouter(deps: {
  storeService: StoreService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router();

  router.use(deps.guards.requireAuth);

  router.get(
    "/",
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      if (!auth) {
        throw new AppError("Autenticação obrigatória.", 401, "UNAUTHORIZED");
      }
      const stores = await deps.storeService.listUserStores(auth.user.id);
      res.status(200).json({ stores });
    }),
  );

  router.post(
    "/",
    requireCsrf,
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      if (!auth) {
        throw new AppError("Autenticação obrigatória.", 401, "UNAUTHORIZED");
      }

      const parsed = createStoreSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados da loja inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const store = await deps.storeService.createStore(
        auth.user,
        auth.session,
        parsed.data,
      );
      res.status(201).json({ store });
    }),
  );

  router.get(
    "/invitations/pending",
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      if (!auth) {
        throw new AppError("Autenticação obrigatória.", 401, "UNAUTHORIZED");
      }
      const invitations = await deps.storeService.listPendingInvitationsForUser(
        auth.user,
      );
      res.status(200).json({ invitations });
    }),
  );

  router.post(
    "/invitations/accept",
    requireCsrf,
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      if (!auth) {
        throw new AppError("Autenticação obrigatória.", 401, "UNAUTHORIZED");
      }

      const parsed = acceptInvitationSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Token de convite inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const result = await deps.storeService.acceptInvitationByToken(
        parsed.data.token,
        auth.user,
      );
      res.status(200).json(result);
    }),
  );

  router.post(
    "/invitations/:invitationId/accept",
    requireCsrf,
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      if (!auth) {
        throw new AppError("Autenticação obrigatória.", 401, "UNAUTHORIZED");
      }

      const invitationId =
        typeof req.params.invitationId === "string"
          ? req.params.invitationId.trim()
          : "";
      if (!invitationId) {
        throw new AppError(
          "Identificador de convite obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const result = await deps.storeService.acceptInvitationById(
        invitationId,
        auth.user,
      );
      res.status(200).json(result);
    }),
  );

  router.get(
    "/:storeId",
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("store:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const storeContext = req.storeContext;
      if (!storeContext) {
        throw new AppError("Loja não encontrada.", 404, "STORE_NOT_FOUND");
      }
      res.status(200).json({
        store: storeContext.store,
        role: storeContext.membership.role,
        permissions: storeContext.permissions,
      });
    }),
  );

  router.patch(
    "/:storeId",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("store:update"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = updateStoreSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de atualização inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const store = await deps.storeService.updateStore(
        storeContext.store.id,
        auth.user.id,
        parsed.data,
      );
      res.status(200).json({ store });
    }),
  );

  router.get(
    "/:storeId/members",
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("members:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const storeContext = req.storeContext;
      if (!storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }
      const data = await deps.storeService.listMembers(storeContext.store.id);
      res.status(200).json(data);
    }),
  );

  router.post(
    "/:storeId/invitations",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("members:manage"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = inviteMemberSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de convite inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const invitation = await deps.storeService.inviteMember(
        storeContext.store,
        auth.user.id,
        parsed.data,
      );
      res.status(201).json({ invitation });
    }),
  );

  router.patch(
    "/:storeId/members/:userId/role",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("members:manage"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const targetUserId =
        typeof req.params.userId === "string" ? req.params.userId.trim() : "";
      if (!targetUserId) {
        throw new AppError(
          "Identificador de utilizador obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const parsed = updateMemberRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Papel inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const membership = await deps.storeService.updateMemberRole(
        storeContext.store.id,
        auth.user.id,
        targetUserId,
        parsed.data.role,
      );
      res.status(200).json({ membership });
    }),
  );

  router.delete(
    "/:storeId/members/:userId",
    requireCsrf,
    deps.guards.requireStoreMembership,
    deps.guards.requirePermission("members:manage"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const targetUserId =
        typeof req.params.userId === "string" ? req.params.userId.trim() : "";
      if (!targetUserId) {
        throw new AppError(
          "Identificador de utilizador obrigatório.",
          400,
          "VALIDATION_ERROR",
        );
      }

      await deps.storeService.removeMember(
        storeContext.store.id,
        auth.user.id,
        targetUserId,
      );
      res.status(200).json({ ok: true });
    }),
  );

  return router;
}
