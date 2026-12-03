import type { ProductStatus, ProductUnit } from "../../../shared/constants.ts";

export interface CategoryRecord {
  id: string;
  storeId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductRecord {
  id: string;
  storeId: string;
  categoryId: string | null;
  name: string;
  description: string;
  status: ProductStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ProductVariantRecord {
  id: string;
  storeId: string;
  productId: string;
  label: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  priceAoa: number;
  lowStockThreshold: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateVariantInput {
  label: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  priceAoa: number;
  lowStockThreshold: number | null;
  isActive: boolean;
}

export interface UpdateVariantPatch {
  label?: string;
  sku?: string | null;
  barcode?: string | null;
  unit?: ProductUnit;
  priceAoa?: number;
  lowStockThreshold?: number | null;
  isActive?: boolean;
}

export interface CatalogProductView extends ProductRecord {
  categoryName: string | null;
  variants: ProductVariantRecord[];
}

export interface CatalogRepository {
  listCategories(
    actorUserId: string,
    storeId: string,
  ): Promise<CategoryRecord[]>;
  findCategoryById(
    actorUserId: string,
    storeId: string,
    categoryId: string,
  ): Promise<CategoryRecord | null>;
  createCategory(
    actorUserId: string,
    input: { storeId: string; name: string },
  ): Promise<CategoryRecord>;
  updateCategory(
    actorUserId: string,
    input: { storeId: string; categoryId: string; name: string },
  ): Promise<CategoryRecord | null>;
  deleteCategory(
    actorUserId: string,
    storeId: string,
    categoryId: string,
  ): Promise<boolean>;

  listProducts(
    actorUserId: string,
    storeId: string,
    filter?: { search?: string; categoryId?: string; status?: ProductStatus },
  ): Promise<ProductRecord[]>;
  findProductById(
    actorUserId: string,
    storeId: string,
    productId: string,
  ): Promise<ProductRecord | null>;
  createProduct(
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
  }>;
  updateProduct(
    actorUserId: string,
    input: {
      storeId: string;
      productId: string;
      categoryId?: string | null;
      name?: string;
      description?: string;
      status?: ProductStatus;
    },
  ): Promise<ProductRecord | null>;

  listVariantsByStore(
    actorUserId: string,
    storeId: string,
  ): Promise<ProductVariantRecord[]>;
  findVariantById(
    actorUserId: string,
    storeId: string,
    variantId: string,
  ): Promise<ProductVariantRecord | null>;
  createVariant(
    actorUserId: string,
    input: { storeId: string; productId: string } & CreateVariantInput,
  ): Promise<ProductVariantRecord>;
  updateVariant(
    actorUserId: string,
    input: {
      storeId: string;
      variantId: string;
      patch: UpdateVariantPatch;
    },
  ): Promise<ProductVariantRecord | null>;
}
