import express, { type Request, type Response } from "express";
import {
  createCategorySchema,
  createProductSchema,
  updateCategorySchema,
  updateProductSchema,
  updateVariantSchema,
  variantDraftSchema,
} from "../../../shared/catalog-inventory-schemas.ts";
import {
  PRODUCT_STATUSES,
  type ProductStatus,
} from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import { asyncHandler } from "../../middleware/async-handler.ts";
import { requireCsrf } from "../../middleware/csrf.ts";
import type { createAuthGuards } from "../identity/middleware.ts";
import type { CatalogService } from "./service.ts";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseUuidParam(raw: unknown, label: string): string {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!UUID_REGEX.test(value)) {
    throw new AppError(`${label} inválido.`, 400, "VALIDATION_ERROR");
  }
  return value;
}

export function createCatalogRouter(deps: {
  catalogService: CatalogService;
  guards: ReturnType<typeof createAuthGuards>;
}) {
  const router = express.Router({ mergeParams: true });

  router.use(deps.guards.requireAuth, deps.guards.requireStoreMembership);

  router.get(
    "/",
    deps.guards.requirePermission("catalog:read"),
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
      const categoryId =
        typeof req.query.categoryId === "string" &&
        UUID_REGEX.test(req.query.categoryId.trim())
          ? req.query.categoryId.trim()
          : undefined;
      const rawStatus =
        typeof req.query.status === "string" ? req.query.status.trim() : "";
      const status = (PRODUCT_STATUSES as readonly string[]).includes(rawStatus)
        ? (rawStatus as ProductStatus)
        : undefined;

      const data = await deps.catalogService.listCatalog(
        auth.user.id,
        storeContext.store.id,
        { search, categoryId, status },
      );
      res.status(200).json(data);
    }),
  );

  router.get(
    "/categories",
    deps.guards.requirePermission("catalog:read"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const categories = await deps.catalogService.listCategories(
        auth.user.id,
        storeContext.store.id,
      );
      res.status(200).json({ categories });
    }),
  );

  router.post(
    "/categories",
    requireCsrf,
    deps.guards.requirePermission("catalog:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = createCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Categoria inválida.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const category = await deps.catalogService.createCategory(
        auth.user.id,
        storeContext.store.id,
        parsed.data.name,
      );
      res.status(201).json({ category });
    }),
  );

  router.patch(
    "/categories/:categoryId",
    requireCsrf,
    deps.guards.requirePermission("catalog:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const categoryId = parseUuidParam(
        req.params.categoryId,
        "Identificador de categoria",
      );
      const parsed = updateCategorySchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Categoria inválida.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const category = await deps.catalogService.updateCategory(
        auth.user.id,
        storeContext.store.id,
        categoryId,
        parsed.data.name,
      );
      res.status(200).json({ category });
    }),
  );

  router.delete(
    "/categories/:categoryId",
    requireCsrf,
    deps.guards.requirePermission("catalog:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const categoryId = parseUuidParam(
        req.params.categoryId,
        "Identificador de categoria",
      );
      await deps.catalogService.deleteCategory(
        auth.user.id,
        storeContext.store.id,
        categoryId,
      );
      res.status(200).json({ ok: true });
    }),
  );

  router.post(
    "/products",
    requireCsrf,
    deps.guards.requirePermission("catalog:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const parsed = createProductSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados do produto inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const result = await deps.catalogService.createProduct(
        auth.user.id,
        storeContext.store.id,
        parsed.data,
      );
      res.status(201).json(result);
    }),
  );

  router.patch(
    "/products/:productId",
    requireCsrf,
    deps.guards.requirePermission("catalog:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const productId = parseUuidParam(
        req.params.productId,
        "Identificador de produto",
      );
      const parsed = updateProductSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados de atualização inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const product = await deps.catalogService.updateProduct(
        auth.user.id,
        storeContext.store.id,
        productId,
        parsed.data,
      );
      res.status(200).json({ product });
    }),
  );

  router.post(
    "/products/:productId/variants",
    requireCsrf,
    deps.guards.requirePermission("catalog:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const productId = parseUuidParam(
        req.params.productId,
        "Identificador de produto",
      );
      const parsed = variantDraftSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados da variante inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const variant = await deps.catalogService.createVariant(
        auth.user.id,
        storeContext.store.id,
        productId,
        parsed.data,
      );
      res.status(201).json({ variant });
    }),
  );

  router.patch(
    "/variants/:variantId",
    requireCsrf,
    deps.guards.requirePermission("catalog:write"),
    asyncHandler(async (req: Request, res: Response) => {
      const auth = req.auth;
      const storeContext = req.storeContext;
      if (!auth || !storeContext) {
        throw new AppError("Contexto inválido.", 403, "FORBIDDEN");
      }

      const variantId = parseUuidParam(
        req.params.variantId,
        "Identificador de variante",
      );
      const parsed = updateVariantSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          parsed.error.issues[0]?.message ?? "Dados da variante inválidos.",
          400,
          "VALIDATION_ERROR",
        );
      }

      const variant = await deps.catalogService.updateVariant(
        auth.user.id,
        storeContext.store.id,
        variantId,
        parsed.data,
      );
      res.status(200).json({ variant });
    }),
  );

  return router;
}
