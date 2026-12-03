import express, { type Request, type Response } from "express";
import {
  activeStoreSchema,
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetRequestSchema,
  registerSchema,
} from "../../../shared/auth-schemas.ts";
import { AppError } from "../../app.ts";
import type { ServerEnv } from "../../config/env.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import {
  clearSessionCookie,
  serializeSessionCookie,
} from "../../middleware/cookies.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import { createRateLimiter } from "../../middleware/rate-limit.ts";
import type { createAuthGuards } from "./middleware.ts";
import { type IdentityService, SESSION_TTL_SECONDS } from "./service.ts";

export function createAuthRouter(deps: {
  env: ServerEnv;
  identityService: IdentityService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router();
  const isProduction = deps.env.NODE_ENV === "production";

  const authRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: deps.env.NODE_ENV === "test" ? 200 : 30,
  });

  const strictRateLimiter = createRateLimiter({
    windowMs: 60_000,
    maxRequests: 20,
  });

  router.post(
    "/register",
    authRateLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de registo inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const { payload, session } = await deps.identityService.register(
        parsed.data,
      );

      res.setHeader(
        "Set-Cookie",
        serializeSessionCookie(session.id, {
          isProduction,
          maxAgeSeconds: SESSION_TTL_SECONDS,
        }),
      );
      res.status(201).json(payload);
    }),
  );

  router.post(
    "/login",
    strictRateLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de login inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const { payload, session } = await deps.identityService.login(
        parsed.data,
      );

      res.setHeader(
        "Set-Cookie",
        serializeSessionCookie(session.id, {
          isProduction,
          maxAgeSeconds: SESSION_TTL_SECONDS,
        }),
      );
      res.status(200).json(payload);
    }),
  );

  router.post(
    "/logout",
    deps.guards.requireAuth,
    requireCsrf,
    asyncHandler(async (req: Request, res: Response) => {
      if (req.auth) {
        await deps.identityService.logout(req.auth.session);
      }
      res.setHeader("Set-Cookie", clearSessionCookie(isProduction));
      res.status(200).json({ ok: true });
    }),
  );

  router.post(
    "/password-reset/request",
    strictRateLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = passwordResetRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Email inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      await deps.identityService.requestPasswordReset(parsed.data.email);
      res.status(200).json({
        message:
          "Se o email estiver registado, o pedido de recuperação foi processado.",
      });
    }),
  );

  router.post(
    "/password-reset/confirm",
    strictRateLimiter,
    asyncHandler(async (req: Request, res: Response) => {
      const parsed = passwordResetConfirmSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      await deps.identityService.confirmPasswordReset(parsed.data);
      res.setHeader("Set-Cookie", clearSessionCookie(isProduction));
      res.status(200).json({ ok: true });
    }),
  );

  router.get(
    "/me",
    deps.guards.requireAuth,
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      if (!auth) {
        throw new AppError("Autenticação obrigatória.", 401, "UNAUTHORIZED");
      }
      const payload = await deps.identityService.getMe(auth.user, auth.session);
      res.status(200).json(payload);
    }),
  );

  router.post(
    "/active-store",
    deps.guards.requireAuth,
    requireCsrf,
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      if (!auth) {
        throw new AppError("Autenticação obrigatória.", 401, "UNAUTHORIZED");
      }

      const parsed = activeStoreSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Identificador de loja inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const payload = await deps.identityService.switchActiveStore(
        auth.user,
        auth.session,
        parsed.data.storeId,
      );
      res.status(200).json(payload);
    }),
  );

  return router;
}
