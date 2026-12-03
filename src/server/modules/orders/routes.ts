import express, { type Request, type Response } from "express";
import { ORDER_STATUSES, type OrderStatus } from "../../../shared/constants.ts";
import {
  createOrderSchema,
  optionalOrderDecisionSchema,
  requiredReasonOrderDecisionSchema,
} from "../../../shared/customers-orders-schemas.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { OrderService } from "./service.ts";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseOrderId(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!UUID_REGEX.test(value)) {
    throw new AppError(
      "Identificador de encomenda inválido.",
      400,
      "VALIDATION_ERROR",
    );
  }
  return value;
}

export function createOrdersRouter(deps: {
  orderService: OrderService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth, deps.guards.requireStoreMembership);

  router.get(
    "/",
    deps.guards.requirePermission("orders:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const rawStatus =
        typeof req.query.status === "string" ? req.query.status.trim() : "";
      const status = (ORDER_STATUSES as readonly string[]).includes(rawStatus)
        ? (rawStatus as OrderStatus)
        : undefined;
      const customerId =
        typeof req.query.customerId === "string" &&
        UUID_REGEX.test(req.query.customerId.trim())
          ? req.query.customerId.trim()
          : undefined;
      const search =
        typeof req.query.search === "string"
          ? req.query.search.trim().slice(0, 120)
          : undefined;

      const orders = await deps.orderService.listOrders(
        auth.user.id,
        storeContext.store.id,
        { status, customerId, search },
      );
      res.status(200).json({ orders });
    }),
  );

  router.get(
    "/:orderId",
    deps.guards.requirePermission("orders:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const order = await deps.orderService.getOrder(
        auth.user.id,
        storeContext.store.id,
        parseOrderId(req.params.orderId),
      );
      res.status(200).json({ order });
    }),
  );

  router.post(
    "/",
    requireCsrf,
    deps.guards.requirePermission("orders:create"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = createOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados da encomenda inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const result = await deps.orderService.createPendingOrder(
        auth.user.id,
        storeContext.store.id,
        parsed.data,
      );
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    }),
  );

  router.post(
    "/:orderId/approve",
    requireCsrf,
    deps.guards.requirePermission("orders:approve"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = optionalOrderDecisionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const order = await deps.orderService.approveOrder(
        auth.user.id,
        storeContext.store.id,
        parseOrderId(req.params.orderId),
        parsed.data.reason,
      );
      res.status(200).json({ order });
    }),
  );

  router.post(
    "/:orderId/reject",
    requireCsrf,
    deps.guards.requirePermission("orders:approve"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = requiredReasonOrderDecisionSchema.safeParse(
        req.body ?? {},
      );
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Motivo inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const order = await deps.orderService.rejectOrder(
        auth.user.id,
        storeContext.store.id,
        parseOrderId(req.params.orderId),
        parsed.data.reason,
      );
      res.status(200).json({ order });
    }),
  );

  router.post(
    "/:orderId/complete",
    requireCsrf,
    deps.guards.requirePermission("orders:complete"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = optionalOrderDecisionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const order = await deps.orderService.completeOrder(
        auth.user.id,
        storeContext.store.id,
        parseOrderId(req.params.orderId),
        parsed.data.reason,
      );
      res.status(200).json({ order });
    }),
  );

  router.post(
    "/:orderId/cancel",
    requireCsrf,
    deps.guards.requirePermission("orders:approve"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = requiredReasonOrderDecisionSchema.safeParse(
        req.body ?? {},
      );
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Motivo inválido.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const order = await deps.orderService.cancelOrder(
        auth.user.id,
        storeContext.store.id,
        parseOrderId(req.params.orderId),
        parsed.data.reason,
      );
      res.status(200).json({ order });
    }),
  );

  return router;
}
