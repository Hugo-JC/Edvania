import express, { type Request, type Response } from "express";
import { inventoryMovementRequestSchema } from "../../../shared/catalog-inventory-schemas.ts";
import {
  ALL_INVENTORY_MOVEMENT_TYPES,
  type InventoryMovementType,
} from "../../../shared/constants.ts";
import { roleHasPermission } from "../../../shared/permissions.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { InventoryService } from "./service.ts";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createInventoryRouter(deps: {
  inventoryService: InventoryService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth, deps.guards.requireStoreMembership);

  router.get(
    "/",
    deps.guards.requirePermission("inventory:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const search =
        typeof req.query.search === "string"
          ? req.query.search.trim().slice(0, 120)
          : undefined;
      const lowStockOnly = req.query.lowStockOnly === "true";

      const balances = await deps.inventoryService.listBalances(
        auth.user.id,
        storeContext.store,
        { search, lowStockOnly },
      );
      res.status(200).json({ balances });
    }),
  );

  router.get(
    "/movements",
    deps.guards.requirePermission("inventory:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const variantId =
        typeof req.query.variantId === "string" &&
        UUID_REGEX.test(req.query.variantId.trim())
          ? req.query.variantId.trim()
          : undefined;
      const rawType =
        typeof req.query.movementType === "string"
          ? req.query.movementType.trim()
          : "";
      const movementType = (
        ALL_INVENTORY_MOVEMENT_TYPES as readonly string[]
      ).includes(rawType)
        ? (rawType as InventoryMovementType)
        : undefined;
      const rawLimit =
        typeof req.query.limit === "string"
          ? Number.parseInt(req.query.limit, 10)
          : undefined;

      const movements = await deps.inventoryService.listMovements(
        auth.user.id,
        storeContext.store.id,
        {
          variantId,
          movementType,
          limit: Number.isFinite(rawLimit) ? rawLimit : undefined,
        },
      );
      res.status(200).json({ movements });
    }),
  );

  router.post(
    "/movements/preview",
    requireCsrf,
    deps.guards.requirePermission("inventory:move"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = inventoryMovementRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados do movimento inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      if (
        (parsed.data.movementType === "adjustment" ||
          parsed.data.movementType === "correction") &&
        !roleHasPermission(storeContext.membership.role, "inventory:adjust")
      ) {
        throw new AppError(
          "O seu papel nesta loja não permite ajustes ou correções de inventário.",
          403,
          "FORBIDDEN",
        );
      }

      const preview = await deps.inventoryService.previewMovement(
        auth.user.id,
        storeContext.store,
        parsed.data,
      );
      res.status(200).json({ preview });
    }),
  );

  router.post(
    "/movements",
    requireCsrf,
    deps.guards.requirePermission("inventory:move"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = inventoryMovementRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados do movimento inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      if (
        (parsed.data.movementType === "adjustment" ||
          parsed.data.movementType === "correction") &&
        !roleHasPermission(storeContext.membership.role, "inventory:adjust")
      ) {
        throw new AppError(
          "O seu papel nesta loja não permite ajustes ou correções de inventário.",
          403,
          "FORBIDDEN",
        );
      }

      const result = await deps.inventoryService.recordMovement(
        auth.user.id,
        storeContext.store,
        parsed.data,
      );
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    }),
  );

  return router;
}
