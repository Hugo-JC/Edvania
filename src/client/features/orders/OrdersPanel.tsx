import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  XCircle,
} from "lucide-react";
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
  type CustomerDto,
  type InventoryBalanceDto,
  type OrderDto,
  type OrderStockWarningDto,
  type StoreSummaryDto,
} from "@/src/client/lib/api-client.ts";
import {
  CURRENCY_SYMBOL,
  isDiscreteProductUnit,
  ORDER_STATUSES,
  type OrderStatus,
  type ProductUnit,
} from "@/src/shared/constants.ts";

interface OrdersPanelProps {
  store: StoreSummaryDto;
  canCreateOrders: boolean;
  canApproveOrders: boolean;
  canCompleteOrders: boolean;
}

interface DraftOrderLine {
  key: string;
  variantId: string;
  quantity: string;
}

interface VariantOption {
  variantId: string;
  productName: string;
  variantLabel: string;
  unit: ProductUnit;
  priceAoa: number;
  availableQuantity: number;
}

const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Pendente",
  approved: "Aprovada (reservada)",
  rejected: "Rejeitada",
  completed: "Concluída",
  cancelled: "Cancelada",
};

const ORDER_STATUS_TEXT_CLASSES: Record<OrderStatus, string> = {
  pending: "text-amber-700 dark:text-amber-400 font-medium",
  approved: "text-primary font-medium",
  rejected: "text-destructive font-medium",
  completed: "text-emerald-700 dark:text-emerald-400 font-medium",
  cancelled: "text-muted-foreground font-medium",
};

function formatAoa(amount: number): string {
  return `${new Intl.NumberFormat("pt-AO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} ${CURRENCY_SYMBOL}`;
}

function formatDateInTimezone(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("pt-AO", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toISOString();
  }
}

export function OrdersPanel({
  store,
  canCreateOrders,
  canApproveOrders,
  canCompleteOrders,
}: OrdersPanelProps) {
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [variantOptions, setVariantOptions] = useState<VariantOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<OrderStatus | "">("");
  const [searchTerm, setSearchTerm] = useState("");

  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [draftLines, setDraftLines] = useState<DraftOrderLine[]>([
    { key: crypto.randomUUID(), variantId: "", quantity: "1" },
  ]);

  const [actionOrderId, setActionOrderId] = useState<string | null>(null);
  const [actionKind, setActionKind] = useState<"reject" | "cancel" | null>(
    null,
  );
  const [actionReason, setActionReason] = useState("");

  const [stockWarnings, setStockWarnings] = useState<OrderStockWarningDto[]>(
    [],
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [ordersRes, customersRes, catalogRes, inventoryRes] =
        await Promise.all([
          apiClient.listOrders(store.id, {
            status: statusFilter || undefined,
            search: searchTerm.trim() || undefined,
          }),
          apiClient.listCustomers(store.id),
          apiClient.getCatalog(store.id, { status: "active" }),
          apiClient.listInventoryBalances(store.id),
        ]);

      setOrders(ordersRes.orders);
      setCustomers(customersRes.customers);

      const balanceMap = new Map<string, InventoryBalanceDto>(
        inventoryRes.balances.map((b) => [b.variantId, b]),
      );
      const options: VariantOption[] = [];
      for (const product of catalogRes.products as CatalogProductDto[]) {
        if (product.status !== "active") continue;
        for (const variant of product.variants) {
          if (!variant.isActive) continue;
          const bal = balanceMap.get(variant.id);
          options.push({
            variantId: variant.id,
            productName: product.name,
            variantLabel: variant.label,
            unit: variant.unit,
            priceAoa: variant.priceAoa,
            availableQuantity: bal?.availableQuantity ?? 0,
          });
        }
      }
      setVariantOptions(options);

      if (options.length > 0) {
        setDraftLines((prev) =>
          prev.map((line) =>
            line.variantId &&
            options.some((opt) => opt.variantId === line.variantId)
              ? line
              : { ...line, variantId: options[0].variantId },
          ),
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível carregar as encomendas.",
      );
    } finally {
      setLoading(false);
    }
  }, [store.id, statusFilter, searchTerm]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const variantMap = new Map(variantOptions.map((v) => [v.variantId, v]));

  const estimatedTotalAoa = draftLines.reduce((acc, line) => {
    const opt = variantMap.get(line.variantId);
    const qty = Number(line.quantity);
    if (!opt || !Number.isFinite(qty) || qty <= 0) return acc;
    return acc + opt.priceAoa * qty;
  }, 0);

  function addDraftLine() {
    const unused = variantOptions.find(
      (opt) => !draftLines.some((line) => line.variantId === opt.variantId),
    );
    setDraftLines((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        variantId: unused?.variantId ?? variantOptions[0]?.variantId ?? "",
        quantity: "1",
      },
    ]);
  }

  function removeDraftLine(key: string) {
    setDraftLines((prev) =>
      prev.length > 1 ? prev.filter((line) => line.key !== key) : prev,
    );
  }

  async function handleCreateOrder(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreateOrders) return;

    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    setStockWarnings([]);

    try {
      const items = draftLines
        .filter((l) => l.variantId)
        .map((l) => ({
          variantId: l.variantId,
          quantity: Number(l.quantity),
        }));

      const res = await apiClient.createOrder(store.id, {
        customerId: selectedCustomerId || null,
        items,
        notes: orderNotes,
        idempotencyKey: crypto.randomUUID(),
      });

      setOrderNotes("");
      setDraftLines([
        {
          key: crypto.randomUUID(),
          variantId: variantOptions[0]?.variantId ?? "",
          quantity: "1",
        },
      ]);
      setStockWarnings(res.stockWarnings);
      await loadData();
      setFeedbackMessage(
        `Encomenda ${res.order.orderCode} criada em estado pendente (${formatAoa(res.order.totalAoa)}).`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível criar a encomenda.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproveOrder(order: OrderDto) {
    if (!canApproveOrders) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const res = await apiClient.approveOrder(store.id, order.id);
      await loadData();
      setFeedbackMessage(
        `Encomenda ${res.order.orderCode} aprovada e stock reservado.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível aprovar a encomenda.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteOrder(order: OrderDto) {
    if (!canCompleteOrders) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const res = await apiClient.completeOrder(store.id, order.id);
      await loadData();
      setFeedbackMessage(
        `Venda ${res.order.orderCode} concluída com movimento registado no ledger.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível concluir a venda.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function submitDecisionReason(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!actionOrderId || !actionKind || !canApproveOrders) return;

    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const res =
        actionKind === "reject"
          ? await apiClient.rejectOrder(store.id, actionOrderId, actionReason)
          : await apiClient.cancelOrder(store.id, actionOrderId, actionReason);

      setActionOrderId(null);
      setActionKind(null);
      setActionReason("");
      await loadData();
      setFeedbackMessage(
        actionKind === "reject"
          ? `Encomenda ${res.order.orderCode} rejeitada.`
          : `Encomenda ${res.order.orderCode} cancelada.`,
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível concluir a operação.",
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

      {stockWarnings.length > 0 && (
        <div
          role="status"
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm"
        >
          <p className="font-medium flex items-center gap-2">
            <AlertTriangle className="size-4" aria-hidden="true" />
            Encomenda criada como pendente com aviso de stock insuficiente para
            aprovação imediata:
          </p>
          <ul className="mt-1 list-disc pl-5 text-xs space-y-0.5 tabular-nums">
            {stockWarnings.map((w) => (
              <li key={w.variantId}>
                {w.productName} ({w.variantLabel}): pedido {w.requestedQuantity}{" "}
                {w.unit} · disponível {w.availableQuantity} {w.unit}
              </li>
            ))}
          </ul>
        </div>
      )}

      {canCreateOrders && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShoppingBag className="size-4 text-primary" aria-hidden="true" />
              Nova Encomenda (Pendente) — {store.name}
            </CardTitle>
            <CardDescription>
              Toda a encomenda nasce em estado pendente com snapshot do preço
              atual. A reserva de stock ocorre apenas após aprovação por Owner
              ou Manager.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {variantOptions.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Cadastre pelo menos um produto e variante ativos no Catálogo
                antes de criar encomendas.
              </p>
            ) : (
              <form onSubmit={handleCreateOrder} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="order-customer">Cliente (opcional)</Label>
                    <select
                      id="order-customer"
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                    >
                      <option value="">
                        Venda balcão / cliente não ligado
                      </option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.displayName}
                          {c.phoneE164 ? ` (${c.phoneE164})` : ""}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="order-notes">Notas da encomenda</Label>
                    <Input
                      id="order-notes"
                      type="text"
                      maxLength={500}
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Ex.: Levantamento em loja ao fim da tarde"
                    />
                  </div>
                </div>

                <div className="space-y-2 border-t border-border pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <Label>Itens da encomenda</Label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={addDraftLine}
                      className="whitespace-nowrap shrink-0"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      Adicionar item
                    </Button>
                  </div>

                  {draftLines.map((line, index) => {
                    const selectedOpt = variantMap.get(line.variantId);
                    const step = selectedOpt
                      ? isDiscreteProductUnit(selectedOpt.unit)
                        ? "1"
                        : "0.001"
                      : "1";
                    return (
                      <div
                        key={line.key}
                        className="grid gap-3 sm:grid-cols-[1fr_140px_auto] sm:items-end"
                      >
                        <div className="space-y-1">
                          <Label
                            htmlFor={`order-var-${line.key}`}
                            className="text-xs text-muted-foreground"
                          >
                            Variante #{index + 1}
                          </Label>
                          <select
                            id={`order-var-${line.key}`}
                            value={line.variantId}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((item) =>
                                  item.key === line.key
                                    ? { ...item, variantId: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                          >
                            {variantOptions.map((opt) => (
                              <option key={opt.variantId} value={opt.variantId}>
                                {opt.productName} — {opt.variantLabel} (
                                {formatAoa(opt.priceAoa)} / {opt.unit} · disp.{" "}
                                {opt.availableQuantity})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <Label
                            htmlFor={`order-qty-${line.key}`}
                            className="text-xs text-muted-foreground"
                          >
                            Quantidade ({selectedOpt?.unit ?? "un"})
                          </Label>
                          <Input
                            id={`order-qty-${line.key}`}
                            type="number"
                            required
                            min={step}
                            step={step}
                            value={line.quantity}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((item) =>
                                  item.key === line.key
                                    ? { ...item, quantity: e.target.value }
                                    : item,
                                ),
                              )
                            }
                            className="tabular-nums"
                          />
                        </div>

                        <Button
                          type="button"
                          size="icon"
                          variant="outline"
                          disabled={draftLines.length === 1}
                          aria-label={`Remover linha ${index + 1}`}
                          onClick={() => removeDraftLine(line.key)}
                        >
                          <Trash2 className="size-4" aria-hidden="true" />
                        </Button>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border pt-4">
                  <p className="text-sm tabular-nums">
                    Total estimado:{" "}
                    <span className="font-semibold">
                      {formatAoa(estimatedTotalAoa)}
                    </span>
                  </p>
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="whitespace-nowrap shrink-0"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    Criar encomenda pendente
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <ClipboardList
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Encomendas e Vendas
              </CardTitle>
              <CardDescription>
                Apenas Owner e Manager podem aprovar, rejeitar, cancelar ou
                concluir vendas.
              </CardDescription>
            </div>
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="Pesquisar encomendas"
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Código, notas ou produto..."
                className="pl-9"
              />
            </div>
          </div>

          <fieldset className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-background p-1 w-fit">
            <legend className="sr-only">Filtrar encomendas por estado</legend>
            <button
              type="button"
              onClick={() => setStatusFilter("")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === ""
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Todas
            </button>
            {ORDER_STATUSES.map((statusOption) => (
              <button
                key={statusOption}
                type="button"
                onClick={() => setStatusFilter(statusOption)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === statusOption
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {ORDER_STATUS_LABELS[statusOption]}
              </button>
            ))}
          </fieldset>
        </CardHeader>

        <CardContent>
          {loading ? (
            <p className="py-6 text-sm text-muted-foreground">
              A carregar encomendas...
            </p>
          ) : orders.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Sem encomendas registadas para este filtro.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {orders.map((order) => {
                const isActionOpen = actionOrderId === order.id;
                return (
                  <div key={order.id} className="py-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold tabular-nums">
                            {order.orderCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={ORDER_STATUS_TEXT_CLASSES[order.status]}
                          >
                            {ORDER_STATUS_LABELS[order.status]}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-muted-foreground">
                            {order.customerName ?? "Cliente não associado"}
                          </span>
                        </div>

                        <p className="text-xs text-muted-foreground tabular-nums">
                          Criada em{" "}
                          {formatDateInTimezone(
                            order.createdAt,
                            store.timezone,
                          )}
                          {order.createdByDisplayName
                            ? ` por ${order.createdByDisplayName}`
                            : ""}
                          {order.approvedAt
                            ? ` · Aprovada em ${formatDateInTimezone(order.approvedAt, store.timezone)}`
                            : ""}
                          {order.completedAt
                            ? ` · Concluída em ${formatDateInTimezone(order.completedAt, store.timezone)}`
                            : ""}
                        </p>

                        {order.notes && (
                          <p className="text-xs text-muted-foreground">
                            Notas: {order.notes}
                          </p>
                        )}
                        {order.decisionReason && (
                          <p className="text-xs text-muted-foreground">
                            Motivo: {order.decisionReason}
                          </p>
                        )}
                      </div>

                      <div className="text-right space-y-2">
                        <p className="text-base font-semibold tabular-nums">
                          {formatAoa(order.totalAoa)}
                        </p>

                        <div className="flex flex-wrap justify-end gap-2">
                          {order.status === "pending" && canApproveOrders && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                disabled={submitting}
                                onClick={() => void handleApproveOrder(order)}
                                className="whitespace-nowrap shrink-0"
                              >
                                <CheckCircle2
                                  className="size-4"
                                  aria-hidden="true"
                                />
                                Aprovar e reservar
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={submitting}
                                onClick={() => {
                                  setActionOrderId(order.id);
                                  setActionKind("reject");
                                  setActionReason("");
                                }}
                                className="whitespace-nowrap shrink-0"
                              >
                                <XCircle
                                  className="size-4"
                                  aria-hidden="true"
                                />
                                Rejeitar
                              </Button>
                            </>
                          )}

                          {order.status === "approved" && canCompleteOrders && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={submitting}
                              onClick={() => void handleCompleteOrder(order)}
                              className="whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2
                                className="size-4"
                                aria-hidden="true"
                              />
                              Concluir venda
                            </Button>
                          )}

                          {(order.status === "pending" ||
                            order.status === "approved") &&
                            canApproveOrders && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={submitting}
                                onClick={() => {
                                  setActionOrderId(order.id);
                                  setActionKind("cancel");
                                  setActionReason("");
                                }}
                                className="whitespace-nowrap shrink-0"
                              >
                                Cancelar
                              </Button>
                            )}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-border text-left text-muted-foreground">
                            <th className="py-1.5 pr-4 font-medium">Item</th>
                            <th className="py-1.5 pr-4 font-medium text-right">
                              Qtd.
                            </th>
                            <th className="py-1.5 pr-4 font-medium text-right">
                              Preço unit. (snapshot)
                            </th>
                            <th className="py-1.5 font-medium text-right">
                              Subtotal
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {order.items.map((item) => (
                            <tr key={item.id}>
                              <td className="py-1.5 pr-4">
                                {item.productNameSnapshot} —{" "}
                                {item.variantLabelSnapshot}
                              </td>
                              <td className="py-1.5 pr-4 text-right tabular-nums">
                                {item.quantity} {item.unitSnapshot}
                              </td>
                              <td className="py-1.5 pr-4 text-right tabular-nums">
                                {formatAoa(item.unitPriceSnapshotAoa)}
                              </td>
                              <td className="py-1.5 text-right tabular-nums font-medium">
                                {formatAoa(item.subtotalAoa)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {isActionOpen && actionKind && (
                      <form
                        onSubmit={submitDecisionReason}
                        className="rounded-lg border border-border bg-accent/40 p-3 flex flex-wrap items-end gap-3"
                      >
                        <div className="flex-1 min-w-56 space-y-1">
                          <Label htmlFor={`reason-${order.id}`}>
                            {actionKind === "reject"
                              ? "Motivo da rejeição"
                              : order.status === "approved"
                                ? "Motivo do cancelamento (liberta o stock reservado)"
                                : "Motivo do cancelamento"}
                          </Label>
                          <Input
                            id={`reason-${order.id}`}
                            type="text"
                            required
                            minLength={3}
                            maxLength={300}
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            placeholder="Ex.: Desistência do cliente / rutura verificada"
                          />
                        </div>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={submitting}
                          className="whitespace-nowrap shrink-0"
                        >
                          Confirmar{" "}
                          {actionKind === "reject"
                            ? "rejeição"
                            : "cancelamento"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={submitting}
                          onClick={() => {
                            setActionOrderId(null);
                            setActionKind(null);
                          }}
                          className="whitespace-nowrap shrink-0"
                        >
                          Voltar
                        </Button>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
