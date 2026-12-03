import {
  hasValidUnitPrecision,
  normalizeOptionalCode,
  roundAoa,
  roundQuantity,
} from "../../../shared/catalog-inventory-schemas.ts";
import {
  isDiscreteProductUnit,
  type ProductStatus,
  type ProductUnit,
} from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type { AuditService } from "../audit/service.ts";
import type {
  CatalogProductView,
  CatalogRepository,
  CategoryRecord,
  ProductRecord,
  ProductVariantRecord,
} from "./types.ts";

export class CatalogService {
  constructor(
    private readonly catalogRepo: CatalogRepository,
    private readonly audit: AuditService,
  ) {}

  async listCategories(
    actorUserId: string,
    storeId: string,
  ): Promise<CategoryRecord[]> {
    return this.catalogRepo.listCategories(actorUserId, storeId);
  }

  async createCategory(
    actorUserId: string,
    storeId: string,
    name: string,
  ): Promise<CategoryRecord> {
    const category = await this.catalogRepo.createCategory(actorUserId, {
      storeId,
      name,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "catalog.category_created",
      targetType: "category",
      targetId: category.id,
      metadata: { name: category.name },
    });

    return category;
  }

  async updateCategory(
    actorUserId: string,
    storeId: string,
    categoryId: string,
    name: string,
  ): Promise<CategoryRecord> {
    const updated = await this.catalogRepo.updateCategory(actorUserId, {
      storeId,
      categoryId,
      name,
    });
    if (!updated) {
      throw new AppError(
        "Categoria não encontrada.",
        404,
        "CATEGORY_NOT_FOUND",
      );
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: "catalog.category_updated",
      targetType: "category",
      targetId: categoryId,
      metadata: { name: updated.name },
    });

    return updated;
  }

  async deleteCategory(
    actorUserId: string,
    storeId: string,
    categoryId: string,
  ): Promise<void> {
    const deleted = await this.catalogRepo.deleteCategory(
      actorUserId,
      storeId,
      categoryId,
    );
    if (!deleted) {
      throw new AppError(
        "Categoria não encontrada.",
        404,
        "CATEGORY_NOT_FOUND",
      );
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: "catalog.category_deleted",
      targetType: "category",
      targetId: categoryId,
    });
  }

  async listCatalog(
    actorUserId: string,
    storeId: string,
    filter?: { search?: string; categoryId?: string; status?: ProductStatus },
  ): Promise<{
    categories: CategoryRecord[];
    products: CatalogProductView[];
  }> {
    const [categories, products, variants] = await Promise.all([
      this.catalogRepo.listCategories(actorUserId, storeId),
      this.catalogRepo.listProducts(actorUserId, storeId, filter),
      this.catalogRepo.listVariantsByStore(actorUserId, storeId),
    ]);

    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
    const variantsByProduct = new Map<string, ProductVariantRecord[]>();
    for (const variant of variants) {
      const list = variantsByProduct.get(variant.productId) ?? [];
      list.push(variant);
      variantsByProduct.set(variant.productId, list);
    }

    const enrichedProducts: CatalogProductView[] = products.map((product) => ({
      ...product,
      categoryName: product.categoryId
        ? (categoryMap.get(product.categoryId) ?? null)
        : null,
      variants: variantsByProduct.get(product.id) ?? [],
    }));

    return {
      categories,
      products: enrichedProducts,
    };
  }

  async createProduct(
    actorUserId: string,
    storeId: string,
    input: {
      categoryId?: string | null;
      name: string;
      description: string;
      status: ProductStatus;
      initialVariant?: {
        label: string;
        sku?: string | null;
        barcode?: string | null;
        unit: ProductUnit;
        priceAoa: number;
        lowStockThreshold?: number | null;
        isActive: boolean;
      };
    },
  ): Promise<{
    product: ProductRecord;
    initialVariant: ProductVariantRecord | null;
  }> {
    const categoryId = input.categoryId ?? null;
    if (categoryId) {
      const category = await this.catalogRepo.findCategoryById(
        actorUserId,
        storeId,
        categoryId,
      );
      if (!category) {
        throw new AppError(
          "Categoria não encontrada nesta loja.",
          404,
          "CATEGORY_NOT_FOUND",
        );
      }
    }

    const normalizedVariant = input.initialVariant
      ? {
          label: input.initialVariant.label.trim(),
          sku: normalizeOptionalCode(input.initialVariant.sku),
          barcode: normalizeOptionalCode(input.initialVariant.barcode),
          unit: input.initialVariant.unit,
          priceAoa: roundAoa(input.initialVariant.priceAoa),
          lowStockThreshold:
            input.initialVariant.lowStockThreshold !== undefined &&
            input.initialVariant.lowStockThreshold !== null
              ? roundQuantity(input.initialVariant.lowStockThreshold)
              : null,
          isActive: input.initialVariant.isActive,
        }
      : undefined;

    const result = await this.catalogRepo.createProduct(actorUserId, {
      storeId,
      categoryId,
      name: input.name,
      description: input.description,
      status: input.status,
      initialVariant: normalizedVariant,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "catalog.product_created",
      targetType: "product",
      targetId: result.product.id,
      metadata: {
        name: result.product.name,
        status: result.product.status,
        hasInitialVariant: result.initialVariant !== null,
      },
    });

    if (result.initialVariant) {
      await this.audit.record({
        actorUserId,
        storeId,
        action: "catalog.variant_created",
        targetType: "product_variant",
        targetId: result.initialVariant.id,
        metadata: {
          productId: result.product.id,
          unit: result.initialVariant.unit,
          priceAoa: result.initialVariant.priceAoa,
        },
      });
    }

    return result;
  }

  async updateProduct(
    actorUserId: string,
    storeId: string,
    productId: string,
    patch: {
      categoryId?: string | null;
      name?: string;
      description?: string;
      status?: ProductStatus;
    },
  ): Promise<ProductRecord> {
    if (patch.categoryId) {
      const category = await this.catalogRepo.findCategoryById(
        actorUserId,
        storeId,
        patch.categoryId,
      );
      if (!category) {
        throw new AppError(
          "Categoria não encontrada nesta loja.",
          404,
          "CATEGORY_NOT_FOUND",
        );
      }
    }

    const updated = await this.catalogRepo.updateProduct(actorUserId, {
      storeId,
      productId,
      ...patch,
    });
    if (!updated) {
      throw new AppError("Produto não encontrado.", 404, "PRODUCT_NOT_FOUND");
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: "catalog.product_updated",
      targetType: "product",
      targetId: productId,
      metadata: { status: updated.status },
    });

    return updated;
  }

  async createVariant(
    actorUserId: string,
    storeId: string,
    productId: string,
    input: {
      label: string;
      sku?: string | null;
      barcode?: string | null;
      unit: ProductUnit;
      priceAoa: number;
      lowStockThreshold?: number | null;
      isActive: boolean;
    },
  ): Promise<ProductVariantRecord> {
    const product = await this.catalogRepo.findProductById(
      actorUserId,
      storeId,
      productId,
    );
    if (!product) {
      throw new AppError("Produto não encontrado.", 404, "PRODUCT_NOT_FOUND");
    }

    const variant = await this.catalogRepo.createVariant(actorUserId, {
      storeId,
      productId,
      label: input.label,
      sku: normalizeOptionalCode(input.sku),
      barcode: normalizeOptionalCode(input.barcode),
      unit: input.unit,
      priceAoa: roundAoa(input.priceAoa),
      lowStockThreshold:
        input.lowStockThreshold !== undefined &&
        input.lowStockThreshold !== null
          ? roundQuantity(input.lowStockThreshold)
          : null,
      isActive: input.isActive,
    });

    await this.audit.record({
      actorUserId,
      storeId,
      action: "catalog.variant_created",
      targetType: "product_variant",
      targetId: variant.id,
      metadata: {
        productId,
        unit: variant.unit,
        priceAoa: variant.priceAoa,
      },
    });

    return variant;
  }

  async updateVariant(
    actorUserId: string,
    storeId: string,
    variantId: string,
    patch: {
      label?: string;
      sku?: string | null;
      barcode?: string | null;
      unit?: ProductUnit;
      priceAoa?: number;
      lowStockThreshold?: number | null;
      isActive?: boolean;
    },
  ): Promise<ProductVariantRecord> {
    const existing = await this.catalogRepo.findVariantById(
      actorUserId,
      storeId,
      variantId,
    );
    if (!existing) {
      throw new AppError("Variante não encontrada.", 404, "VARIANT_NOT_FOUND");
    }

    const effectiveUnit = patch.unit ?? existing.unit;
    const effectiveThreshold =
      patch.lowStockThreshold !== undefined
        ? patch.lowStockThreshold
        : existing.lowStockThreshold;

    if (
      effectiveThreshold !== null &&
      !hasValidUnitPrecision(effectiveThreshold, effectiveUnit)
    ) {
      throw new AppError(
        isDiscreteProductUnit(effectiveUnit)
          ? `A unidade "${effectiveUnit}" requer limiar de stock inteiro.`
          : `A unidade "${effectiveUnit}" aceita no máximo 3 casas decimais.`,
        400,
        "VALIDATION_ERROR",
      );
    }

    const normalizedPatch = {
      ...(patch.label !== undefined ? { label: patch.label } : {}),
      ...(patch.sku !== undefined
        ? { sku: normalizeOptionalCode(patch.sku) }
        : {}),
      ...(patch.barcode !== undefined
        ? { barcode: normalizeOptionalCode(patch.barcode) }
        : {}),
      ...(patch.unit !== undefined ? { unit: patch.unit } : {}),
      ...(patch.priceAoa !== undefined
        ? { priceAoa: roundAoa(patch.priceAoa) }
        : {}),
      ...(patch.lowStockThreshold !== undefined
        ? {
            lowStockThreshold:
              patch.lowStockThreshold !== null
                ? roundQuantity(patch.lowStockThreshold)
                : null,
          }
        : {}),
      ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
    };

    const updated = await this.catalogRepo.updateVariant(actorUserId, {
      storeId,
      variantId,
      patch: normalizedPatch,
    });
    if (!updated) {
      throw new AppError("Variante não encontrada.", 404, "VARIANT_NOT_FOUND");
    }

    await this.audit.record({
      actorUserId,
      storeId,
      action: "catalog.variant_updated",
      targetType: "product_variant",
      targetId: variantId,
      metadata: {
        priceAoa: updated.priceAoa,
        isActive: updated.isActive,
        unit: updated.unit,
      },
    });

    return updated;
  }
}
