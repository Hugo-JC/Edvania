import { Package, Plus, Search, Tag, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/src/client/components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/src/client/components/ui/card.tsx";
import { Input } from "@/src/client/components/ui/input.tsx";
import { Label } from "@/src/client/components/ui/label.tsx";
import {
  ApiClientError,
  apiClient,
  type CatalogProductDto,
  type CategoryDto,
  type ProductVariantDto,
  type StoreSummaryDto,
} from "@/src/client/lib/api-client.ts";
import {
  CURRENCY_SYMBOL,
  PRODUCT_STATUSES,
  PRODUCT_UNITS,
  type ProductStatus,
  type ProductUnit,
} from "@/src/shared/constants.ts";

interface CatalogPanelProps {
  store: StoreSummaryDto;
  canWriteCatalog: boolean;
}

const PRODUCT_STATUS_LABELS: Record<ProductStatus, string> = {
  active: "Ativo",
  draft: "Rascunho",
  archived: "Arquivado",
};

function formatAoa(amount: number): string {
  return `${new Intl.NumberFormat("pt-AO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} ${CURRENCY_SYMBOL}`;
}

export function CatalogPanel({ store, canWriteCatalog }: CatalogPanelProps) {
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [products, setProducts] = useState<CatalogProductDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState("");
  const [filterCategoryId, setFilterCategoryId] = useState("");
  const [filterStatus, setFilterStatus] = useState<ProductStatus | "">("");

  const [newCategoryName, setNewCategoryName] = useState("");

  const [productName, setProductName] = useState("");
  const [productDescription, setProductDescription] = useState("");
  const [productCategoryId, setProductCategoryId] = useState("");
  const [productStatus, setProductStatus] = useState<ProductStatus>("active");
  const [variantLabel, setVariantLabel] = useState("Padrão");
  const [variantSku, setVariantSku] = useState("");
  const [variantBarcode, setVariantBarcode] = useState("");
  const [variantUnit, setVariantUnit] = useState<ProductUnit>("un");
  const [variantPriceAoa, setVariantPriceAoa] = useState("0");
  const [variantLowStock, setVariantLowStock] = useState("");

  const [addingVariantProductId, setAddingVariantProductId] = useState<
    string | null
  >(null);
  const [extraLabel, setExtraLabel] = useState("");
  const [extraSku, setExtraSku] = useState("");
  const [extraUnit, setExtraUnit] = useState<ProductUnit>("un");
  const [extraPrice, setExtraPrice] = useState("0");

  const [editingVariantId, setEditingVariantId] = useState<string | null>(null);
  const [editVariantPrice, setEditVariantPrice] = useState("0");

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.getCatalog(store.id, {
        search: searchTerm.trim() || undefined,
        categoryId: filterCategoryId || undefined,
        status: filterStatus || undefined,
      });
      setCategories(res.categories);
      setProducts(res.products);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível carregar o catálogo.",
      );
    } finally {
      setLoading(false);
    }
  }, [store.id, searchTerm, filterCategoryId, filterStatus]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  async function handleCreateCategory(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWriteCatalog) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.createCategory(store.id, newCategoryName);
      setNewCategoryName("");
      await loadCatalog();
      setFeedbackMessage("Categoria criada.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao criar categoria.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteCategory(categoryId: string) {
    if (!canWriteCatalog) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.deleteCategory(store.id, categoryId);
      if (filterCategoryId === categoryId) {
        setFilterCategoryId("");
      }
      await loadCatalog();
      setFeedbackMessage("Categoria removida.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao remover categoria.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWriteCatalog) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const parsedPrice = Number(variantPriceAoa);
      const parsedThreshold =
        variantLowStock.trim() === "" ? null : Number(variantLowStock);
      await apiClient.createProduct(store.id, {
        name: productName,
        description: productDescription,
        categoryId: productCategoryId || null,
        status: productStatus,
        initialVariant: {
          label: variantLabel || "Padrão",
          sku: variantSku.trim() || null,
          barcode: variantBarcode.trim() || null,
          unit: variantUnit,
          priceAoa: Number.isFinite(parsedPrice) ? parsedPrice : 0,
          lowStockThreshold:
            parsedThreshold !== null && Number.isFinite(parsedThreshold)
              ? parsedThreshold
              : null,
          isActive: true,
        },
      });
      setProductName("");
      setProductDescription("");
      setVariantLabel("Padrão");
      setVariantSku("");
      setVariantBarcode("");
      setVariantPriceAoa("0");
      setVariantLowStock("");
      await loadCatalog();
      setFeedbackMessage("Produto e variante inicial adicionados ao catálogo.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : "Erro ao criar produto.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleProductStatus(product: CatalogProductDto) {
    if (!canWriteCatalog) return;
    const nextStatus: ProductStatus =
      product.status === "active" ? "archived" : "active";
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.updateProduct(store.id, product.id, {
        status: nextStatus,
      });
      await loadCatalog();
      setFeedbackMessage(
        `Estado do produto atualizado para "${PRODUCT_STATUS_LABELS[nextStatus]}".`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao atualizar produto.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddVariant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWriteCatalog || !addingVariantProductId) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.createVariant(store.id, addingVariantProductId, {
        label: extraLabel,
        sku: extraSku.trim() || null,
        unit: extraUnit,
        priceAoa: Number(extraPrice),
        isActive: true,
      });
      setAddingVariantProductId(null);
      setExtraLabel("");
      setExtraSku("");
      setExtraPrice("0");
      await loadCatalog();
      setFeedbackMessage("Nova variante registada.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao adicionar variante.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveVariantPrice(variant: ProductVariantDto) {
    if (!canWriteCatalog) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.updateVariant(store.id, variant.id, {
        priceAoa: Number(editVariantPrice),
      });
      setEditingVariantId(null);
      await loadCatalog();
      setFeedbackMessage("Preço da variante atualizado.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao atualizar preço.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleVariantAvailability(variant: ProductVariantDto) {
    if (!canWriteCatalog) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.updateVariant(store.id, variant.id, {
        isActive: !variant.isActive,
      });
      await loadCatalog();
      setFeedbackMessage(
        variant.isActive
          ? "Variante marcada como indisponível."
          : "Variante reativada para venda.",
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao alterar disponibilidade.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      )}

      {feedbackMessage && (
        <output className="block rounded-md border border-border bg-accent px-4 py-3 text-sm text-accent-foreground">
          {feedbackMessage}
        </output>
      )}

      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Tag className="size-4 text-primary" aria-hidden="true" />
              Categorias
            </CardTitle>
            <CardDescription>Organização do catálogo da loja.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {categories.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Nenhuma categoria criada ainda.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setFilterCategoryId(
                          filterCategoryId === cat.id ? "" : cat.id,
                        )
                      }
                      className={`truncate text-left ${
                        filterCategoryId === cat.id
                          ? "font-semibold text-primary"
                          : "text-foreground hover:text-primary"
                      }`}
                    >
                      {cat.name}
                    </button>
                    {canWriteCatalog && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Remover categoria ${cat.name}`}
                        disabled={submitting}
                        onClick={() => void handleDeleteCategory(cat.id)}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {canWriteCatalog && (
              <form
                onSubmit={handleCreateCategory}
                className="space-y-2 border-t border-border pt-3"
              >
                <Label htmlFor="new-category-name">Nova categoria</Label>
                <div className="flex gap-2">
                  <Input
                    id="new-category-name"
                    type="text"
                    required
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Ex.: Mercearia"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    disabled={submitting}
                    className="whitespace-nowrap shrink-0"
                  >
                    Criar
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          {canWriteCatalog && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Plus className="size-4 text-primary" aria-hidden="true" />
                  Adicionar Produto ao Catálogo
                </CardTitle>
                <CardDescription>
                  Registe o produto e a variante principal com preço em AOA (Kz)
                  e unidade explícita.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateProduct} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="product-name">Nome do produto</Label>
                      <Input
                        id="product-name"
                        type="text"
                        required
                        value={productName}
                        onChange={(e) => setProductName(e.target.value)}
                        placeholder="Ex.: Arroz Agulha (Teste)"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="product-category">Categoria</Label>
                      <select
                        id="product-category"
                        value={productCategoryId}
                        onChange={(e) => setProductCategoryId(e.target.value)}
                        className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                      >
                        <option value="">Sem categoria</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="product-description">
                        Descrição (opcional)
                      </Label>
                      <Input
                        id="product-description"
                        type="text"
                        value={productDescription}
                        onChange={(e) => setProductDescription(e.target.value)}
                        placeholder="Notas ou especificações"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="product-status">Estado</Label>
                      <select
                        id="product-status"
                        value={productStatus}
                        onChange={(e) =>
                          setProductStatus(e.target.value as ProductStatus)
                        }
                        className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                      >
                        {PRODUCT_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {PRODUCT_STATUS_LABELS[s]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-6">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="variant-label">Variante inicial</Label>
                      <Input
                        id="variant-label"
                        type="text"
                        required
                        value={variantLabel}
                        onChange={(e) => setVariantLabel(e.target.value)}
                        placeholder="Ex.: Saco 25 kg"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="variant-unit">Unidade</Label>
                      <select
                        id="variant-unit"
                        value={variantUnit}
                        onChange={(e) =>
                          setVariantUnit(e.target.value as ProductUnit)
                        }
                        className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                      >
                        {PRODUCT_UNITS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="variant-price">Preço (AOA)</Label>
                      <Input
                        id="variant-price"
                        type="number"
                        min={0}
                        step="0.01"
                        required
                        value={variantPriceAoa}
                        onChange={(e) => setVariantPriceAoa(e.target.value)}
                        className="tabular-nums"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="variant-sku">SKU (opcional)</Label>
                      <Input
                        id="variant-sku"
                        type="text"
                        value={variantSku}
                        onChange={(e) => setVariantSku(e.target.value)}
                        placeholder="ARR-25"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="variant-low-stock">Stock mín.</Label>
                      <Input
                        id="variant-low-stock"
                        type="number"
                        min={0}
                        step="0.001"
                        value={variantLowStock}
                        onChange={(e) => setVariantLowStock(e.target.value)}
                        placeholder="Padrão"
                        className="tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="w-full max-w-xs space-y-1">
                      <Label htmlFor="variant-barcode">
                        Código de barras / ref. (opcional)
                      </Label>
                      <Input
                        id="variant-barcode"
                        type="text"
                        value={variantBarcode}
                        onChange={(e) => setVariantBarcode(e.target.value)}
                        placeholder="Código alternativo"
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="whitespace-nowrap shrink-0"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      Guardar produto
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Package
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    Produtos e Variantes
                  </CardTitle>
                  <CardDescription>
                    Preços em {store.currency} ({CURRENCY_SYMBOL}) e
                    disponibilidade comercial.
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      aria-label="Pesquisar no catálogo"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Pesquisar nome ou SKU..."
                      className="h-9 w-52 pl-8 text-sm"
                    />
                  </div>
                  <select
                    aria-label="Filtrar por estado"
                    value={filterStatus}
                    onChange={(e) =>
                      setFilterStatus(e.target.value as ProductStatus | "")
                    }
                    className="h-9 rounded-md border border-border bg-background px-2.5 text-sm"
                  >
                    <option value="">Todos os estados</option>
                    {PRODUCT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {PRODUCT_STATUS_LABELS[s]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </CardHeader>

            <CardContent>
              {loading ? (
                <div className="space-y-2 py-4">
                  <div className="h-12 animate-pulse rounded-md bg-muted" />
                  <div className="h-12 animate-pulse rounded-md bg-muted" />
                </div>
              ) : products.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-8 text-center">
                  <p className="text-sm font-medium">
                    Nenhum produto encontrado no catálogo.
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Ajuste os filtros ou crie o primeiro produto sintético
                    acima.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {products.map((product) => (
                    <div
                      key={product.id}
                      className="rounded-lg border border-border bg-background p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold">
                              {product.name}
                            </h3>
                            <span className="text-xs font-medium text-muted-foreground">
                              · {PRODUCT_STATUS_LABELS[product.status]}
                            </span>
                            {product.categoryName && (
                              <span className="text-xs text-muted-foreground">
                                · {product.categoryName}
                              </span>
                            )}
                          </div>
                          {product.description && (
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {product.description}
                            </p>
                          )}
                        </div>

                        {canWriteCatalog && (
                          <div className="flex items-center gap-2">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={submitting}
                              onClick={() =>
                                setAddingVariantProductId(
                                  addingVariantProductId === product.id
                                    ? null
                                    : product.id,
                                )
                              }
                              className="whitespace-nowrap shrink-0"
                            >
                              + Variante
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={submitting}
                              onClick={() =>
                                void handleToggleProductStatus(product)
                              }
                              className="whitespace-nowrap shrink-0"
                            >
                              {product.status === "active"
                                ? "Arquivar"
                                : "Ativar"}
                            </Button>
                          </div>
                        )}
                      </div>

                      {addingVariantProductId === product.id &&
                        canWriteCatalog && (
                          <form
                            onSubmit={handleAddVariant}
                            className="mt-3 grid gap-2 rounded-md border border-border bg-card p-3 sm:grid-cols-5 sm:items-end"
                          >
                            <div className="space-y-1 sm:col-span-2">
                              <Label htmlFor={`extra-label-${product.id}`}>
                                Nome da variante
                              </Label>
                              <Input
                                id={`extra-label-${product.id}`}
                                required
                                value={extraLabel}
                                onChange={(e) => setExtraLabel(e.target.value)}
                                placeholder="Ex.: Caixa 12 un"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`extra-unit-${product.id}`}>
                                Unidade
                              </Label>
                              <select
                                id={`extra-unit-${product.id}`}
                                value={extraUnit}
                                onChange={(e) =>
                                  setExtraUnit(e.target.value as ProductUnit)
                                }
                                className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
                              >
                                {PRODUCT_UNITS.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`extra-price-${product.id}`}>
                                Preço (AOA)
                              </Label>
                              <Input
                                id={`extra-price-${product.id}`}
                                type="number"
                                min={0}
                                step="0.01"
                                required
                                value={extraPrice}
                                onChange={(e) => setExtraPrice(e.target.value)}
                                className="tabular-nums"
                              />
                            </div>
                            <div className="flex gap-2">
                              <Input
                                aria-label="SKU opcional"
                                value={extraSku}
                                onChange={(e) => setExtraSku(e.target.value)}
                                placeholder="SKU"
                              />
                              <Button
                                type="submit"
                                size="sm"
                                disabled={submitting}
                                className="whitespace-nowrap shrink-0"
                              >
                                Adicionar
                              </Button>
                            </div>
                          </form>
                        )}

                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs">
                          <thead>
                            <tr className="border-b border-border text-muted-foreground">
                              <th className="py-2 pr-3 font-medium">
                                Variante
                              </th>
                              <th className="py-2 pr-3 font-medium">
                                SKU / Código
                              </th>
                              <th className="py-2 pr-3 font-medium">Unidade</th>
                              <th className="py-2 pr-3 text-right font-medium">
                                Preço
                              </th>
                              <th className="py-2 pr-3 font-medium">Estado</th>
                              {canWriteCatalog && (
                                <th className="py-2 text-right font-medium">
                                  Ações
                                </th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {product.variants.map((variant) => (
                              <tr key={variant.id} className="h-10">
                                <td className="py-1.5 pr-3 font-medium">
                                  {variant.label}
                                </td>
                                <td className="py-1.5 pr-3 font-mono text-muted-foreground">
                                  {variant.sku ?? "—"}
                                  {variant.barcode
                                    ? ` · ${variant.barcode}`
                                    : ""}
                                </td>
                                <td className="py-1.5 pr-3">{variant.unit}</td>
                                <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                  {editingVariantId === variant.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <Input
                                        type="number"
                                        min={0}
                                        step="0.01"
                                        value={editVariantPrice}
                                        onChange={(e) =>
                                          setEditVariantPrice(e.target.value)
                                        }
                                        className="h-7 w-28 text-right tabular-nums"
                                      />
                                      <Button
                                        type="button"
                                        size="sm"
                                        disabled={submitting}
                                        onClick={() =>
                                          void handleSaveVariantPrice(variant)
                                        }
                                      >
                                        OK
                                      </Button>
                                    </div>
                                  ) : (
                                    formatAoa(variant.priceAoa)
                                  )}
                                </td>
                                <td className="py-1.5 pr-3">
                                  <span
                                    className={
                                      variant.isActive
                                        ? "font-medium text-emerald-700"
                                        : "text-muted-foreground"
                                    }
                                  >
                                    {variant.isActive
                                      ? "Disponível"
                                      : "Indisponível"}
                                  </span>
                                </td>
                                {canWriteCatalog && (
                                  <td className="py-1.5 text-right">
                                    <div className="inline-flex items-center gap-1.5">
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        disabled={submitting}
                                        onClick={() => {
                                          setEditingVariantId(variant.id);
                                          setEditVariantPrice(
                                            String(variant.priceAoa),
                                          );
                                        }}
                                      >
                                        Editar preço
                                      </Button>
                                      <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        disabled={submitting}
                                        onClick={() =>
                                          void handleToggleVariantAvailability(
                                            variant,
                                          )
                                        }
                                      >
                                        {variant.isActive
                                          ? "Desativar"
                                          : "Ativar"}
                                      </Button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
