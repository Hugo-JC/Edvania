import crypto from "node:crypto";
import { roundAoa } from "../../../shared/catalog-inventory-schemas.ts";
import type { ProductStatus, ProductUnit } from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type {
  CatalogRepository,
  CategoryRecord,
  CreateVariantInput,
  ProductRecord,
  ProductVariantRecord,
  UpdateVariantPatch,
} from "../../modules/catalog/types.ts";
import type { DatabaseHandle, SqlClient } from "../client.ts";
import { toIsoString } from "./helpers.ts";

interface CategoryRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  name: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface ProductRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  category_id: string | null;
  name: string;
  description: string;
  status: ProductStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

interface VariantRow extends Record<string, unknown> {
  id: string;
  store_id: string;
  product_id: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  price_aoa: string | number;
  low_stock_threshold: string | number | null;
  is_active: boolean;
  created_at: Date | string;
  updated_at: Date | string;
}

function mapCategory(row: CategoryRow): CategoryRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    name: row.name,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapProduct(row: ProductRow): ProductRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    categoryId: row.category_id,
    name: row.name,
    description: row.description,
    status: row.status,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapVariant(row: VariantRow): ProductVariantRecord {
  return {
    id: row.id,
    storeId: row.store_id,
    productId: row.product_id,
    label: row.label,
    sku: row.sku,
    barcode: row.barcode,
    unit: row.unit,
    priceAoa: roundAoa(Number(row.price_aoa)),
    lowStockThreshold:
      row.low_stock_threshold === null || row.low_stock_threshold === undefined
        ? null
        : Number(row.low_stock_threshold),
    isActive: Boolean(row.is_active),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapUniqueConstraintError(err: unknown): never {
  const pgErr = err as { code?: string; constraint?: string; message?: string };
  if (pgErr?.code === "23505") {
    const constraint = `${pgErr.constraint ?? ""} ${pgErr.message ?? ""}`;
    if (constraint.includes("uq_categories_store_name")) {
      throw new AppError(
        "Já existe uma categoria com este nome nesta loja.",
        409,
        "DUPLICATE_CATEGORY",
      );
    }
    if (constraint.includes("uq_variants_store_sku")) {
      throw new AppError(
        "Já existe uma variante com este SKU nesta loja.",
        409,
        "DUPLICATE_SKU",
      );
    }
    if (constraint.includes("uq_variants_store_barcode")) {
      throw new AppError(
        "Já existe uma variante com este código de barras nesta loja.",
        409,
        "DUPLICATE_BARCODE",
      );
    }
  }
  throw err;
}

async function insertVariantInTx(
  tx: SqlClient,
  input: { storeId: string; productId: string } & CreateVariantInput,
): Promise<ProductVariantRecord> {
  const variantId = crypto.randomUUID();
  try {
    const result = await tx.query<VariantRow>(
      `INSERT INTO public.product_variants (
         id, store_id, product_id, label, sku, barcode, unit, price_aoa, low_stock_threshold, is_active
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, store_id, product_id, label, sku, barcode, unit, price_aoa, low_stock_threshold, is_active, created_at, updated_at`,
      [
        variantId,
        input.storeId,
        input.productId,
        input.label.trim(),
        input.sku,
        input.barcode,
        input.unit,
        roundAoa(input.priceAoa),
        input.lowStockThreshold,
        input.isActive,
      ],
    );

    await tx.query(
      `INSERT INTO public.inventory_balances (id, store_id, variant_id, quantity_on_hand, quantity_reserved)
       VALUES ($1, $2, $3, 0, 0)
       ON CONFLICT (store_id, variant_id) DO NOTHING`,
      [crypto.randomUUID(), input.storeId, variantId],
    );

    return mapVariant(result.rows[0]);
  } catch (err) {
    mapUniqueConstraintError(err);
  }
}

export class PgCatalogRepository implements CatalogRepository {
  constructor(private readonly db: DatabaseHandle) {}

  async listCategories(
    actorUserId: string,
    storeId: string,
  ): Promise<CategoryRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<CategoryRow>(
        `SELECT id, store_id, name, created_at, updated_at
         FROM public.categories
         WHERE store_id = $1
         ORDER BY lower(name) ASC`,
        [storeId],
      );
      return result.rows.map(mapCategory);
    });
  }

  async findCategoryById(
    actorUserId: string,
    storeId: string,
    categoryId: string,
  ): Promise<CategoryRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<CategoryRow>(
        `SELECT id, store_id, name, created_at, updated_at
         FROM public.categories
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [storeId, categoryId],
      );
      return result.rows[0] ? mapCategory(result.rows[0]) : null;
    });
  }

  async createCategory(
    actorUserId: string,
    input: { storeId: string; name: string },
  ): Promise<CategoryRecord> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      try {
        const result = await tx.query<CategoryRow>(
          `INSERT INTO public.categories (id, store_id, name)
           VALUES ($1, $2, $3)
           RETURNING id, store_id, name, created_at, updated_at`,
          [crypto.randomUUID(), input.storeId, input.name.trim()],
        );
        return mapCategory(result.rows[0]);
      } catch (err) {
        mapUniqueConstraintError(err);
      }
    });
  }

  async updateCategory(
    actorUserId: string,
    input: { storeId: string; categoryId: string; name: string },
  ): Promise<CategoryRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      try {
        const result = await tx.query<CategoryRow>(
          `UPDATE public.categories
           SET name = $3, updated_at = now()
           WHERE store_id = $1 AND id = $2
           RETURNING id, store_id, name, created_at, updated_at`,
          [input.storeId, input.categoryId, input.name.trim()],
        );
        return result.rows[0] ? mapCategory(result.rows[0]) : null;
      } catch (err) {
        mapUniqueConstraintError(err);
      }
    });
  }

  async deleteCategory(
    actorUserId: string,
    storeId: string,
    categoryId: string,
  ): Promise<boolean> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<{ id: string }>(
        `DELETE FROM public.categories
         WHERE store_id = $1 AND id = $2
         RETURNING id`,
        [storeId, categoryId],
      );
      return result.rows.length > 0;
    });
  }

  async listProducts(
    actorUserId: string,
    storeId: string,
    filter?: { search?: string; categoryId?: string; status?: ProductStatus },
  ): Promise<ProductRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const clauses: string[] = ["p.store_id = $1"];
      const params: unknown[] = [storeId];

      if (filter?.categoryId) {
        params.push(filter.categoryId);
        clauses.push(`p.category_id = $${params.length}`);
      }
      if (filter?.status) {
        params.push(filter.status);
        clauses.push(`p.status = $${params.length}::public.product_status`);
      }
      if (filter?.search && filter.search.trim().length > 0) {
        params.push(`%${filter.search.trim().toLowerCase()}%`);
        const idx = params.length;
        clauses.push(`(
          lower(p.name) LIKE $${idx}
          OR lower(p.description) LIKE $${idx}
          OR EXISTS (
            SELECT 1
            FROM public.product_variants pv
            WHERE pv.product_id = p.id
              AND pv.store_id = p.store_id
              AND (
                lower(pv.label) LIKE $${idx}
                OR lower(COALESCE(pv.sku, '')) LIKE $${idx}
                OR lower(COALESCE(pv.barcode, '')) LIKE $${idx}
              )
          )
        )`);
      }

      const result = await tx.query<ProductRow>(
        `SELECT p.id, p.store_id, p.category_id, p.name, p.description, p.status, p.created_at, p.updated_at
         FROM public.products p
         WHERE ${clauses.join(" AND ")}
         ORDER BY lower(p.name) ASC`,
        params,
      );
      return result.rows.map(mapProduct);
    });
  }

  async findProductById(
    actorUserId: string,
    storeId: string,
    productId: string,
  ): Promise<ProductRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<ProductRow>(
        `SELECT id, store_id, category_id, name, description, status, created_at, updated_at
         FROM public.products
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [storeId, productId],
      );
      return result.rows[0] ? mapProduct(result.rows[0]) : null;
    });
  }

  async createProduct(
    actorUserId: string,
    input: {
      storeId: string;
      categoryId: string | null;
      name: string;
      description: string;
      status: ProductStatus;
      initialVariant?: CreateVariantInput;
    },
  ): Promise<{
    product: ProductRecord;
    initialVariant: ProductVariantRecord | null;
  }> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const productRes = await tx.query<ProductRow>(
        `INSERT INTO public.products (id, store_id, category_id, name, description, status)
         VALUES ($1, $2, $3, $4, $5, $6::public.product_status)
         RETURNING id, store_id, category_id, name, description, status, created_at, updated_at`,
        [
          crypto.randomUUID(),
          input.storeId,
          input.categoryId,
          input.name.trim(),
          input.description.trim(),
          input.status,
        ],
      );

      const product = mapProduct(productRes.rows[0]);
      let initialVariant: ProductVariantRecord | null = null;
      if (input.initialVariant) {
        initialVariant = await insertVariantInTx(tx, {
          storeId: input.storeId,
          productId: product.id,
          ...input.initialVariant,
        });
      }

      return { product, initialVariant };
    });
  }

  async updateProduct(
    actorUserId: string,
    input: {
      storeId: string;
      productId: string;
      categoryId?: string | null;
      name?: string;
      description?: string;
      status?: ProductStatus;
    },
  ): Promise<ProductRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const existingRes = await tx.query<ProductRow>(
        `SELECT id, store_id, category_id, name, description, status, created_at, updated_at
         FROM public.products
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [input.storeId, input.productId],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return null;
      }

      const result = await tx.query<ProductRow>(
        `UPDATE public.products
         SET category_id = $3,
             name = $4,
             description = $5,
             status = $6::public.product_status,
             updated_at = now()
         WHERE store_id = $1 AND id = $2
         RETURNING id, store_id, category_id, name, description, status, created_at, updated_at`,
        [
          input.storeId,
          input.productId,
          input.categoryId !== undefined
            ? input.categoryId
            : existing.category_id,
          input.name !== undefined ? input.name.trim() : existing.name,
          input.description !== undefined
            ? input.description.trim()
            : existing.description,
          input.status !== undefined ? input.status : existing.status,
        ],
      );
      return result.rows[0] ? mapProduct(result.rows[0]) : null;
    });
  }

  async listVariantsByStore(
    actorUserId: string,
    storeId: string,
  ): Promise<ProductVariantRecord[]> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<VariantRow>(
        `SELECT id, store_id, product_id, label, sku, barcode, unit, price_aoa, low_stock_threshold, is_active, created_at, updated_at
         FROM public.product_variants
         WHERE store_id = $1
         ORDER BY created_at ASC`,
        [storeId],
      );
      return result.rows.map(mapVariant);
    });
  }

  async findVariantById(
    actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<ProductVariantRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const result = await tx.query<VariantRow>(
        `SELECT id, store_id, product_id, label, sku, barcode, unit, price_aoa, low_stock_threshold, is_active, created_at, updated_at
         FROM public.product_variants
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [storeId, variantId],
      );
      return result.rows[0] ? mapVariant(result.rows[0]) : null;
    });
  }

  async createVariant(
    actorUserId: string,
    input: { storeId: string; productId: string } & CreateVariantInput,
  ): Promise<ProductVariantRecord> {
    return this.db.withAppUser(actorUserId, (tx) =>
      insertVariantInTx(tx, input),
    );
  }

  async updateVariant(
    actorUserId: string,
    input: {
      storeId: string;
      variantId: string;
      patch: UpdateVariantPatch;
    },
  ): Promise<ProductVariantRecord | null> {
    return this.db.withAppUser(actorUserId, async (tx) => {
      const existingRes = await tx.query<VariantRow>(
        `SELECT id, store_id, product_id, label, sku, barcode, unit, price_aoa, low_stock_threshold, is_active, created_at, updated_at
         FROM public.product_variants
         WHERE store_id = $1 AND id = $2
         LIMIT 1`,
        [input.storeId, input.variantId],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        return null;
      }

      try {
        const result = await tx.query<VariantRow>(
          `UPDATE public.product_variants
           SET label = $3,
               sku = $4,
               barcode = $5,
               unit = $6,
               price_aoa = $7,
               low_stock_threshold = $8,
               is_active = $9,
               updated_at = now()
           WHERE store_id = $1 AND id = $2
           RETURNING id, store_id, product_id, label, sku, barcode, unit, price_aoa, low_stock_threshold, is_active, created_at, updated_at`,
          [
            input.storeId,
            input.variantId,
            input.patch.label !== undefined
              ? input.patch.label.trim()
              : existing.label,
            input.patch.sku !== undefined ? input.patch.sku : existing.sku,
            input.patch.barcode !== undefined
              ? input.patch.barcode
              : existing.barcode,
            input.patch.unit !== undefined ? input.patch.unit : existing.unit,
            input.patch.priceAoa !== undefined
              ? roundAoa(input.patch.priceAoa)
              : Number(existing.price_aoa),
            input.patch.lowStockThreshold !== undefined
              ? input.patch.lowStockThreshold
              : existing.low_stock_threshold,
            input.patch.isActive !== undefined
              ? input.patch.isActive
              : existing.is_active,
          ],
        );
        return result.rows[0] ? mapVariant(result.rows[0]) : null;
      } catch (err) {
        mapUniqueConstraintError(err);
      }
    });
  }
}
