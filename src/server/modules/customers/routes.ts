import express, { type Request, type Response } from "express";
import {
  createCustomerSchema,
  updateCustomerSchema,
} from "../../../shared/customers-orders-schemas.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { CustomerService } from "./service.ts";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseCustomerId(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!UUID_REGEX.test(value)) {
    throw new AppError(
      "Identificador de cliente inválido.",
      400,
      "VALIDATION_ERROR",
    );
  }
  return value;
}

export function createCustomersRouter(deps: {
  customerService: CustomerService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth, deps.guards.requireStoreMembership);

  router.get(
    "/",
    deps.guards.requirePermission("customers:read"),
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

      const customers = await deps.customerService.listCustomers(
        auth.user.id,
        storeContext.store.id,
        { search },
      );
      res.status(200).json({ customers });
    }),
  );

  router.get(
    "/:customerId",
    deps.guards.requirePermission("customers:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const customer = await deps.customerService.getCustomer(
        auth.user.id,
        storeContext.store.id,
        parseCustomerId(req.params.customerId),
      );
      res.status(200).json({ customer });
    }),
  );

  router.post(
    "/",
    requireCsrf,
    deps.guards.requirePermission("customers:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = createCustomerSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de cliente inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const customer = await deps.customerService.createCustomer(
        auth.user.id,
        storeContext.store.id,
        parsed.data,
      );
      res.status(201).json({ customer });
    }),
  );

  router.patch(
    "/:customerId",
    requireCsrf,
    deps.guards.requirePermission("customers:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = updateCustomerSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de atualização inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const customer = await deps.customerService.updateCustomer(
        auth.user.id,
        storeContext.store.id,
        parseCustomerId(req.params.customerId),
        parsed.data,
      );
      res.status(200).json({ customer });
    }),
  );

  router.delete(
    "/:customerId",
    requireCsrf,
    deps.guards.requirePermission("customers:export_delete"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      await deps.customerService.deleteCustomer(
        auth.user.id,
        storeContext.store.id,
        parseCustomerId(req.params.customerId),
      );
      res.status(200).json({ ok: true });
    }),
  );

  return router;
}
