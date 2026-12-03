import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  History,
  RotateCcw,
  Search,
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
  type InventoryBalanceDto,
  type InventoryMovementDto,
  type MovementPreviewDto,
  type StoreSummaryDto,
} from "@/src/client/lib/api-client.ts";
import {
  type InventoryMovementType,
  isDiscreteProductUnit,
  type OperationalInventoryMovementType,
} from "@/src/shared/constants.ts";

interface InventoryPanelProps {
  store: StoreSummaryDto;
  canMoveInventory: boolean;
  canAdjustInventory: boolean;
}

const MOVEMENT_TYPE_LABELS: Record<InventoryMovementType, string> = {
  inbound: "Entrada",
  outbound: "Saída",
  adjustment: "Ajuste manual",
  correction: "Correção compensatória",
  sale: "Venda",
  reservation_release: "Libertação de reserva",
};

function formatDateInStoreTimezone(iso: string, timezone: string): string {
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

export function InventoryPanel({
  store,
  canMoveInventory,
  canAdjustInventory,
}: InventoryPanelProps) {
  const [balances, setBalances] = useState<InventoryBalanceDto[]>([]);
  const [movements, setMovements] = useState<InventoryMovementDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [searchTerm, setSearchTerm] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [selectedVariantId, setSelectedVariantId] = useState("");
  const [movementType, setMovementType] =
    useState<OperationalInventoryMovementType>("inbound");
  const [quantityInput, setQuantityInput] = useState("1");
  const [reason, setReason] = useState("");
  const [referenceMovementId, setReferenceMovementId] = useState<string | null>(
    null,
  );

  const [pendingPreview, setPendingPreview] =
    useState<MovementPreviewDto | null>(null);
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = useState<
    string | null
  >(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const [balRes, movRes] = await Promise.all([
        apiClient.listInventoryBalances(store.id, {
          search: searchTerm.trim() || undefined,
          lowStockOnly,
        }),
        apiClient.listInventoryMovements(store.id, { limit: 60 }),
      ]);
      setBalances(balRes.balances);
      setMovements(movRes.movements);
      if (balRes.balances.length > 0) {
        setSelectedVariantId((current) =>
          current && balRes.balances.some((b) => b.variantId === current)
            ? current
            : balRes.balances[0].variantId,
        );
      } else {
        setSelectedVariantId("");
      }
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível carregar o inventário.",
      );
    } finally {
      setLoading(false);
    }
  }, [store.id, searchTerm, lowStockOnly]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const selectedBalance =
    balances.find((b) => b.variantId === selectedVariantId) ?? null;

  function computeSignedDelta(): number {
    const raw = Number(quantityInput);
    if (!Number.isFinite(raw)) return 0;
    if (movementType === "inbound") {
      return Math.abs(raw);
    }
    if (movementType === "outbound") {
      return -Math.abs(raw);
    }
    return raw;
  }

  async function handlePreviewMovement(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!canMoveInventory || !selectedVariantId) return;

    const delta = computeSignedDelta();
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const { preview } = await apiClient.previewInventoryMovement(store.id, {
        variantId: selectedVariantId,
        movementType,
        quantityDelta: delta,
        reason,
        referenceMovementId,
      });

      if (!preview.requiresConfirmation) {
        await executeConfirmedMovement(preview, false);
        return;
      }

      setPendingPreview(preview);
      setPendingIdempotencyKey(crypto.randomUUID());
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao pré-visualizar movimento.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function executeConfirmedMovement(
    preview: MovementPreviewDto,
    confirmed: boolean,
  ) {
    const idempotencyKey = pendingIdempotencyKey ?? crypto.randomUUID();
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const result = await apiClient.recordInventoryMovement(store.id, {
        variantId: preview.variantId,
        movementType: preview.movementType,
        quantityDelta: preview.quantityDelta,
        reason,
        referenceMovementId: preview.referenceMovementId,
        expectedPreviousBalance: preview.previousBalance,
        confirmed,
        idempotencyKey,
      });
      setPendingPreview(null);
      setPendingIdempotencyKey(null);
      setReferenceMovementId(null);
      setReason("");
      await loadInventory();
      setFeedbackMessage(
        `Movimento registado (${result.movement.previousBalance} → ${result.movement.newBalance} ${preview.unit}).`,
      );
    } catch (err) {
      if (
        err instanceof ApiClientError &&
        err.preview &&
        (err.code === "CONFIRMATION_REQUIRED" ||
          err.code === "STALE_BALANCE_CONFLICT")
      ) {
        setPendingPreview(err.preview);
        setPendingIdempotencyKey(crypto.randomUUID());
      }
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível gravar o movimento.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function startCorrectionFromMovement(movement: InventoryMovementDto) {
    if (!canAdjustInventory) return;
    setSelectedVariantId(movement.variantId);
    setMovementType("correction");
    setQuantityInput(String(-movement.quantityDelta));
    setReferenceMovementId(movement.id);
    setReason(`Correção do movimento ${movement.id.slice(0, 8)}`);
    setPendingPreview(null);
    setErrorMessage(null);
    setFeedbackMessage(null);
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

      {canMoveInventory && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ArrowDownUp className="size-4 text-primary" aria-hidden="true" />
              Registar Movimento de Stock
            </CardTitle>
            <CardDescription>
              Entradas, saídas, ajustes e correções auditáveis. Movimentos
              sensíveis exigem pré-visualização e confirmação humana explícita.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {balances.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Crie pelo menos um produto com variante no Catálogo para
                movimentar stock.
              </p>
            ) : (
              <form onSubmit={handlePreviewMovement} className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="inv-variant">Produto / Variante</Label>
                    <select
                      id="inv-variant"
                      value={selectedVariantId}
                      onChange={(e) => {
                        setSelectedVariantId(e.target.value);
                        setPendingPreview(null);
                      }}
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                    >
                      {balances.map((b) => (
                        <option key={b.variantId} value={b.variantId}>
                          {b.productName} — {b.variantLabel} (Atual:{" "}
                          {b.quantityOnHand} {b.unit})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="inv-type">Tipo de movimento</Label>
                    <select
                      id="inv-type"
                      value={movementType}
                      onChange={(e) => {
                        const next = e.target
                          .value as OperationalInventoryMovementType;
                        setMovementType(next);
                        if (next !== "correction") {
                          setReferenceMovementId(null);
                        }
                        setPendingPreview(null);
                      }}
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                    >
                      <option value="inbound">Entrada (+)</option>
                      <option value="outbound">Saída (-)</option>
                      {canAdjustInventory && (
                        <option value="adjustment">Ajuste manual (+/-)</option>
                      )}
                      {canAdjustInventory && (
                        <option value="correction">
                          Correção compensatória
                        </option>
                      )}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="inv-quantity">
                      {movementType === "inbound" || movementType === "outbound"
                        ? `Quantidade (${selectedBalance?.unit ?? "un"})`
                        : `Variação (+/- ${selectedBalance?.unit ?? "un"})`}
                    </Label>
                    <Input
                      id="inv-quantity"
                      type="number"
                      required
                      step={
                        selectedBalance &&
                        !isDiscreteProductUnit(selectedBalance.unit)
                          ? "0.001"
                          : "1"
                      }
                      value={quantityInput}
                      onChange={(e) => {
                        setQuantityInput(e.target.value);
                        setPendingPreview(null);
                      }}
                      className="tabular-nums"
                    />
                  </div>
                </div>

                {movementType === "correction" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="inv-ref-movement">
                      Movimento original a corrigir
                    </Label>
                    <select
                      id="inv-ref-movement"
                      required
                      value={referenceMovementId ?? ""}
                      onChange={(e) =>
                        setReferenceMovementId(e.target.value || null)
                      }
                      className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm font-mono"
                    >
                      <option value="">
                        Selecione um movimento desta variante no ledger...
                      </option>
                      {movements
                        .filter((m) => m.variantId === selectedVariantId)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id.slice(0, 8)} ·{" "}
                            {MOVEMENT_TYPE_LABELS[m.movementType]} (
                            {m.quantityDelta > 0 ? "+" : ""}
                            {m.quantityDelta} {m.unit}) — {m.reason}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-60 flex-1 space-y-1.5">
                    <Label htmlFor="inv-reason">Motivo operacional</Label>
                    <Input
                      id="inv-reason"
                      type="text"
                      required
                      minLength={2}
                      value={reason}
                      onChange={(e) => {
                        setReason(e.target.value);
                        setPendingPreview(null);
                      }}
                      placeholder="Ex.: Receção de fornecedor / Contagem física"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={submitting || !selectedVariantId}
                    className="whitespace-nowrap shrink-0"
                  >
                    Rever impacto
                  </Button>
                </div>
              </form>
            )}

            {pendingPreview && (
              <section
                aria-label="Confirmação humana de movimento de stock"
                className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-amber-700"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-foreground">
                      Confirmação Humana Necessária —{" "}
                      {pendingPreview.productName} (
                      {pendingPreview.variantLabel})
                    </p>
                    <ul className="list-disc pl-4 text-xs text-muted-foreground space-y-0.5">
                      {pendingPreview.confirmationReasons.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 rounded-md border border-border bg-card p-3 text-xs">
                  <div>
                    <p className="text-muted-foreground">Saldo anterior</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                      {pendingPreview.previousBalance} {pendingPreview.unit}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Alteração</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                      {pendingPreview.quantityDelta > 0 ? "+" : ""}
                      {pendingPreview.quantityDelta} {pendingPreview.unit}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Saldo previsto</p>
                    <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                      {pendingPreview.projectedNewBalance} {pendingPreview.unit}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={submitting}
                    onClick={() => {
                      setPendingPreview(null);
                      setPendingIdempotencyKey(null);
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={submitting}
                    onClick={() =>
                      void executeConfirmedMovement(pendingPreview, true)
                    }
                    className="whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    Confirmar e gravar movimento
                  </Button>
                </div>
              </section>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">
                Saldos de Stock Atuais
              </CardTitle>
              <CardDescription>
                Projeção consistente em tempo real mantida por transações com
                bloqueio de linha.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Filtrar saldos"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar produto ou SKU..."
                  className="h-9 w-52 pl-8 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={lowStockOnly}
                  onChange={(e) => setLowStockOnly(e.target.checked)}
                  className="size-4 rounded border border-border"
                />
                Apenas stock baixo
              </label>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-2 py-4">
              <div className="h-10 animate-pulse rounded-md bg-muted" />
              <div className="h-10 animate-pulse rounded-md bg-muted" />
            </div>
          ) : balances.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-8 text-center">
              <p className="text-sm font-medium">
                Sem saldos de inventário para mostrar.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">
                      Produto / Variante
                    </th>
                    <th className="py-2 pr-3 font-medium">SKU</th>
                    <th className="py-2 pr-3 text-right font-medium">Em mão</th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Reservado
                    </th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Disponível
                    </th>
                    <th className="py-2 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {balances.map((item) => (
                    <tr key={item.variantId} className="h-10">
                      <td className="py-2 pr-3">
                        <span className="font-medium">{item.productName}</span>{" "}
                        <span className="text-muted-foreground">
                          — {item.variantLabel}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-muted-foreground">
                        {item.sku ?? "—"}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {item.quantityOnHand} {item.unit}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums text-muted-foreground">
                        {item.quantityReserved} {item.unit}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">
                        {item.availableQuantity} {item.unit}
                      </td>
                      <td className="py-2">
                        {item.availableQuantity === 0 ? (
                          <span className="font-medium text-destructive">
                            Esgotado
                          </span>
                        ) : item.isLowStock ? (
                          <span className="font-medium text-amber-700">
                            Stock baixo (&le; {item.effectiveLowStockThreshold})
                          </span>
                        ) : (
                          <span className="font-medium text-emerald-700">
                            Normal
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4 text-primary" aria-hidden="true" />
            Ledger Imutável de Movimentos
          </CardTitle>
          <CardDescription>
            Histórico auditável (fuso {store.timezone}). Correções criam novos
            movimentos compensatórios sem apagar registos anteriores.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {movements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Ainda não foram registados movimentos de stock nesta loja.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Data</th>
                    <th className="py-2 pr-3 font-medium">Variante</th>
                    <th className="py-2 pr-3 font-medium">Tipo</th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Anterior
                    </th>
                    <th className="py-2 pr-3 text-right font-medium">
                      Alteração
                    </th>
                    <th className="py-2 pr-3 text-right font-medium">Novo</th>
                    <th className="py-2 pr-3 font-medium">Motivo</th>
                    {canAdjustInventory && (
                      <th className="py-2 text-right font-medium">Ação</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {movements.map((mov) => (
                    <tr key={mov.id} className="h-10">
                      <td className="py-2 pr-3 font-mono tabular-nums text-muted-foreground">
                        {formatDateInStoreTimezone(
                          mov.createdAt,
                          store.timezone,
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        <span className="font-medium">{mov.productName}</span> ·{" "}
                        {mov.variantLabel}
                      </td>
                      <td className="py-2 pr-3">
                        {MOVEMENT_TYPE_LABELS[mov.movementType]}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono tabular-nums">
                        {mov.previousBalance}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right font-mono font-semibold tabular-nums ${
                          mov.quantityDelta > 0
                            ? "text-emerald-700"
                            : "text-destructive"
                        }`}
                      >
                        {mov.quantityDelta > 0 ? "+" : ""}
                        {mov.quantityDelta} {mov.unit}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold tabular-nums">
                        {mov.newBalance}
                      </td>
                      <td className="py-2 pr-3 text-muted-foreground">
                        {mov.reason}
                        {mov.referenceMovementId && (
                          <span className="ml-1 font-mono text-[11px]">
                            (ref: {mov.referenceMovementId.slice(0, 8)})
                          </span>
                        )}
                      </td>
                      {canAdjustInventory && (
                        <td className="py-2 text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={submitting}
                            onClick={() => startCorrectionFromMovement(mov)}
                            className="whitespace-nowrap shrink-0"
                          >
                            <RotateCcw
                              className="size-3.5"
                              aria-hidden="true"
                            />
                            Corrigir
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
