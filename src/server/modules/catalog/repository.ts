import crypto from "node:crypto";
import { roundAoa } from "../../../shared/catalog-inventory-schemas.ts";
import type { ProductStatus } from "../../../shared/constants.ts";
import { AppError } from "../../app.ts";
import type {
  CatalogRepository,
  CategoryRecord,
  CreateVariantInput,
  ProductRecord,
  ProductVariantRecord,
  UpdateVariantPatch,
} from "./types.ts";

export class InMemoryCatalogRepository implements CatalogRepository {
  private readonly categories = new Map<string, CategoryRecord>();
  private readonly products = new Map<string, ProductRecord>();
  private readonly variants = new Map<string, ProductVariantRecord>();

  constructor(
    private readonly onVariantCreated?: (
      storeId: string,
      variantId: string,
    ) => Promise<void> | void,
  ) {}

  async listCategories(
    _actorUserId: string,
    storeId: string,
  ): Promise<CategoryRecord[]> {
    return Array.from(this.categories.values())
      .filter((c) => c.storeId === storeId)
      .sort((a, b) => a.name.localeCompare(b.name, "pt"))
      .map((c) => ({ ...c }));
  }

  async findCategoryById(
    _actorUserId: string,
    storeId: string,
    categoryId: string,
  ): Promise<CategoryRecord | null> {
    const record = this.categories.get(categoryId);
    if (!record || record.storeId !== storeId) {
      return null;
    }
    return { ...record };
  }

  async createCategory(
    _actorUserId: string,
    input: { storeId: string; name: string },
  ): Promise<CategoryRecord> {
    const trimmed = input.name.trim();
    const duplicate = Array.from(this.categories.values()).find(
      (c) =>
        c.storeId === input.storeId &&
        c.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      throw new AppError(
        "Já existe uma categoria com este nome nesta loja.",
        409,
        "DUPLICATE_CATEGORY",
      );
    }

    const now = new Date().toISOString();
    const record: CategoryRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      name: trimmed,
      createdAt: now,
      updatedAt: now,
    };
    this.categories.set(record.id, record);
    return { ...record };
  }

  async updateCategory(
    _actorUserId: string,
    input: { storeId: string; categoryId: string; name: string },
  ): Promise<CategoryRecord | null> {
    const existing = this.categories.get(input.categoryId);
    if (!existing || existing.storeId !== input.storeId) {
      return null;
    }

    const trimmed = input.name.trim();
    const duplicate = Array.from(this.categories.values()).find(
      (c) =>
        c.storeId === input.storeId &&
        c.id !== input.categoryId &&
        c.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      throw new AppError(
        "Já existe uma categoria com este nome nesta loja.",
        409,
        "DUPLICATE_CATEGORY",
      );
    }

    const updated: CategoryRecord = {
      ...existing,
      name: trimmed,
      updatedAt: new Date().toISOString(),
    };
    this.categories.set(updated.id, updated);
    return { ...updated };
  }

  async deleteCategory(
    _actorUserId: string,
    storeId: string,
    categoryId: string,
  ): Promise<boolean> {
    const existing = this.categories.get(categoryId);
    if (!existing || existing.storeId !== storeId) {
      return false;
    }

    this.categories.delete(categoryId);
    for (const [id, product] of this.products.entries()) {
      if (product.storeId === storeId && product.categoryId === categoryId) {
        this.products.set(id, { ...product, categoryId: null });
      }
    }
    return true;
  }

  async listProducts(
    _actorUserId: string,
    storeId: string,
    filter?: { search?: string; categoryId?: string; status?: ProductStatus },
  ): Promise<ProductRecord[]> {
    const search = filter?.search?.trim().toLowerCase() ?? "";
    const matchingVariantProductIds = new Set<string>();
    if (search) {
      for (const variant of this.variants.values()) {
        if (variant.storeId !== storeId) continue;
        if (
          variant.label.toLowerCase().includes(search) ||
          (variant.sku?.toLowerCase().includes(search) ?? false) ||
          (variant.barcode?.toLowerCase().includes(search) ?? false)
        ) {
          matchingVariantProductIds.add(variant.productId);
        }
      }
    }

    return Array.from(this.products.values())
      .filter((p) => {
        if (p.storeId !== storeId) return false;
        if (filter?.categoryId && p.categoryId !== filter.categoryId) {
          return false;
        }
        if (filter?.status && p.status !== filter.status) {
          return false;
        }
        if (search) {
          const matchesProduct =
            p.name.toLowerCase().includes(search) ||
            p.description.toLowerCase().includes(search);
          if (!matchesProduct && !matchingVariantProductIds.has(p.id)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, "pt"))
      .map((p) => ({ ...p }));
  }

  async findProductById(
    _actorUserId: string,
    storeId: string,
    productId: string,
  ): Promise<ProductRecord | null> {
    const record = this.products.get(productId);
    if (!record || record.storeId !== storeId) {
      return null;
    }
    return { ...record };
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
    if (input.initialVariant) {
      this.assertUniqueCodes(
        input.storeId,
        null,
        input.initialVariant.sku,
        input.initialVariant.barcode,
      );
    }

    const now = new Date().toISOString();
    const product: ProductRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      categoryId: input.categoryId,
      name: input.name.trim(),
      description: input.description.trim(),
      status: input.status,
      createdAt: now,
      updatedAt: now,
    };
    this.products.set(product.id, product);

    let initialVariant: ProductVariantRecord | null = null;
    if (input.initialVariant) {
      initialVariant = await this.createVariant(actorUserId, {
        storeId: input.storeId,
        productId: product.id,
        ...input.initialVariant,
      });
    }

    return {
      product: { ...product },
      initialVariant,
    };
  }

  async updateProduct(
    _actorUserId: string,
    input: {
      storeId: string;
      productId: string;
      categoryId?: string | null;
      name?: string;
      description?: string;
      status?: ProductStatus;
    },
  ): Promise<ProductRecord | null> {
    const existing = this.products.get(input.productId);
    if (!existing || existing.storeId !== input.storeId) {
      return null;
    }

    const updated: ProductRecord = {
      ...existing,
      categoryId:
        input.categoryId !== undefined ? input.categoryId : existing.categoryId,
      name: input.name !== undefined ? input.name.trim() : existing.name,
      description:
        input.description !== undefined
          ? input.description.trim()
          : existing.description,
      status: input.status !== undefined ? input.status : existing.status,
      updatedAt: new Date().toISOString(),
    };
    this.products.set(updated.id, updated);
    return { ...updated };
  }

  async listVariantsByStore(
    _actorUserId: string,
    storeId: string,
  ): Promise<ProductVariantRecord[]> {
    return Array.from(this.variants.values())
      .filter((v) => v.storeId === storeId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((v) => ({ ...v }));
  }

  async findVariantById(
    _actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<ProductVariantRecord | null> {
    const record = this.variants.get(variantId);
    if (!record || record.storeId !== storeId) {
      return null;
    }
    return { ...record };
  }

  async createVariant(
    _actorUserId: string,
    input: { storeId: string; productId: string } & CreateVariantInput,
  ): Promise<ProductVariantRecord> {
    this.assertUniqueCodes(input.storeId, null, input.sku, input.barcode);

    const now = new Date().toISOString();
    const record: ProductVariantRecord = {
      id: crypto.randomUUID(),
      storeId: input.storeId,
      productId: input.productId,
      label: input.label.trim(),
      sku: input.sku,
      barcode: input.barcode,
      unit: input.unit,
      priceAoa: roundAoa(input.priceAoa),
      lowStockThreshold: input.lowStockThreshold,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    };
    this.variants.set(record.id, record);
    if (this.onVariantCreated) {
      await this.onVariantCreated(input.storeId, record.id);
    }
    return { ...record };
  }

  async updateVariant(
    _actorUserId: string,
    input: {
      storeId: string;
      variantId: string;
      patch: UpdateVariantPatch;
    },
  ): Promise<ProductVariantRecord | null> {
    const existing = this.variants.get(input.variantId);
    if (!existing || existing.storeId !== input.storeId) {
      return null;
    }

    const nextSku =
      input.patch.sku !== undefined ? input.patch.sku : existing.sku;
    const nextBarcode =
      input.patch.barcode !== undefined
        ? input.patch.barcode
        : existing.barcode;
    this.assertUniqueCodes(input.storeId, existing.id, nextSku, nextBarcode);

    const updated: ProductVariantRecord = {
      ...existing,
      label:
        input.patch.label !== undefined
          ? input.patch.label.trim()
          : existing.label,
      sku: nextSku,
      barcode: nextBarcode,
      unit: input.patch.unit !== undefined ? input.patch.unit : existing.unit,
      priceAoa:
        input.patch.priceAoa !== undefined
          ? roundAoa(input.patch.priceAoa)
          : existing.priceAoa,
      lowStockThreshold:
        input.patch.lowStockThreshold !== undefined
          ? input.patch.lowStockThreshold
          : existing.lowStockThreshold,
      isActive:
        input.patch.isActive !== undefined
          ? input.patch.isActive
          : existing.isActive,
      updatedAt: new Date().toISOString(),
    };
    this.variants.set(updated.id, updated);
    return { ...updated };
  }

  private assertUniqueCodes(
    storeId: string,
    excludedVariantId: string | null,
    sku: string | null,
    barcode: string | null,
  ): void {
    for (const v of this.variants.values()) {
      if (v.storeId !== storeId || v.id === excludedVariantId) {
        continue;
      }
      if (sku && v.sku && v.sku.toLowerCase() === sku.toLowerCase()) {
        throw new AppError(
          `Já existe uma variante com o SKU "${sku}" nesta loja.`,
          409,
          "DUPLICATE_SKU",
        );
      }
      if (barcode && v.barcode && v.barcode === barcode) {
        throw new AppError(
          `Já existe uma variante com o código "${barcode}" nesta loja.`,
          409,
          "DUPLICATE_BARCODE",
        );
      }
    }
  }
}
