import type { NextFunction, Request, Response } from "express";
import {
  getPermissionsForRole,
  type Permission,
  roleHasPermission,
} from "../../../shared/permissions.ts";
import { parseCookies, SESSION_COOKIE_NAME } from "../../middleware/cookies.ts";
import type { AuditService } from "../audit/service.ts";
import type { StoreRepository } from "../stores/repository.ts";
import type { MembershipRepository } from "./repository.ts";
import type { IdentityService } from "./service.ts";

export function createAuthGuards(deps: {
  identityService: IdentityService;
  membershipRepo: MembershipRepository;
  storeRepo: StoreRepository;
  audit: AuditService;
}) {
  const requireAuth = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const cookies = parseCookies(req.headers.cookie);
      const sessionId = cookies[SESSION_COOKIE_NAME];

      if (!sessionId) {
        res.status(401).json({
          error: {
            code: "UNAUTHORIZED",
            message: "Autenticação obrigatória.",
          },
        });
        return;
      }

      const auth = await deps.identityService.authenticateSessionId(sessionId);
      if (!auth) {
        res.status(401).json({
          error: {
            code: "SESSION_EXPIRED",
            message: "Sessão inválida ou expirada.",
          },
        });
        return;
      }

      req.auth = auth;
      next();
    } catch (err) {
      next(err);
    }
  };

  const requireStoreMembership = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const auth = req.auth;
      if (!auth) {
        res.status(401).json({
          error: {
            code: "UNAUTHORIZED",
            message: "Autenticação obrigatória.",
          },
        });
        return;
      }

      // Never trust store_id in body, query, or user_metadata: resolve strictly from route param.
      const rawStoreId = req.params.storeId;
      const storeId = typeof rawStoreId === "string" ? rawStoreId.trim() : "";
      if (!storeId) {
        res.status(400).json({
          error: {
            code: "STORE_ID_REQUIRED",
            message: "Identificador de loja obrigatório.",
          },
        });
        return;
      }

      const membership = await deps.membershipRepo.findActive(
        auth.user.id,
        storeId,
      );
      if (!membership) {
        await deps.audit.record({
          actorUserId: auth.user.id,
          storeId,
          action: "auth.cross_tenant_denied",
          targetType: "store",
          targetId: storeId,
          metadata: {
            method: req.method,
            path: req.path,
          },
        });
        res.status(403).json({
          error: {
            code: "FORBIDDEN",
            message: "Sem permissão para aceder a esta loja.",
          },
        });
        return;
      }

      const store = await deps.storeRepo.findById(storeId);
      if (store?.status !== "active") {
        res.status(404).json({
          error: {
            code: "STORE_NOT_FOUND",
            message: "Loja não encontrada.",
          },
        });
        return;
      }

      req.storeContext = {
        store,
        membership,
        permissions: getPermissionsForRole(membership.role),
      };
      next();
    } catch (err) {
      next(err);
    }
  };

  const requirePermission = (permission: Permission) => {
    return async (
      req: Request,
      res: Response,
      next: NextFunction,
    ): Promise<void> => {
      try {
        const auth = req.auth;
        const storeContext = req.storeContext;

        if (!auth || !storeContext) {
          res.status(403).json({
            error: {
              code: "FORBIDDEN",
              message: "Contexto de loja ou sessão não validado.",
            },
          });
          return;
        }

        if (!roleHasPermission(storeContext.membership.role, permission)) {
          await deps.audit.record({
            actorUserId: auth.user.id,
            storeId: storeContext.store.id,
            action: "auth.permission_denied",
            targetType: "permission",
            targetId: permission,
            metadata: { role: storeContext.membership.role },
          });
          res.status(403).json({
            error: {
              code: "FORBIDDEN",
              message: "O seu papel nesta loja não permite esta operação.",
            },
          });
          return;
        }

        next();
      } catch (err) {
        next(err);
      }
    };
  };

  return {
    requireAuth,
    requireStoreMembership,
    requirePermission,
  };
}
