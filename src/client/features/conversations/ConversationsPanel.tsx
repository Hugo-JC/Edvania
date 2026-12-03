import {
  CheckCircle2,
  Cpu,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  UserRoundCheck,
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
  type AiMetaDto,
  type AiUsageSummaryDto,
  ApiClientError,
  apiClient,
  type ConversationDetailDto,
  type ConversationDto,
  type CustomerDto,
  type StoreSummaryDto,
} from "@/src/client/lib/api-client.ts";
import {
  type AiQuotaMetric,
  CONVERSATION_CHANNELS,
  CONVERSATION_STATUSES,
  type ConversationChannel,
  type ConversationStatus,
} from "@/src/shared/constants.ts";

interface ConversationsPanelProps {
  store: StoreSummaryDto;
  canReply: boolean;
  canCentralCommand: boolean;
  canReadUsage: boolean;
  canUpdateStore: boolean;
}

const CHANNEL_LABELS: Record<ConversationChannel, string> = {
  simulator: "Simulador",
  central_whatsapp: "Número Central",
  whatsapp: "WhatsApp (Sintético)",
};

const STATUS_LABELS: Record<ConversationStatus, string> = {
  open: "Aberta",
  awaiting_confirmation: "Aguardar confirmação",
  handoff: "Handoff humano",
  closed: "Encerrada",
};

const SENDER_LABELS: Record<string, string> = {
  customer: "Cliente",
  merchant: "Comerciante",
  ai: "Assistente IA",
  system: "Sistema",
};

const QUOTA_LABELS: Record<AiQuotaMetric, string> = {
  ai_requests_daily: "Pedidos diários de IA",
  ai_tokens_monthly: "Tokens mensais de IA",
};

function formatDateInTimezone(iso: string | null, timezone: string): string {
  if (!iso) return "—";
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

export function ConversationsPanel({
  store,
  canReply,
  canCentralCommand,
  canReadUsage,
  canUpdateStore,
}: ConversationsPanelProps) {
  const [conversations, setConversations] = useState<ConversationDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ConversationDetailDto | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsageSummaryDto | null>(null);

  const [statusFilter, setStatusFilter] = useState<ConversationStatus | "all">(
    "all",
  );
  const [newChannel, setNewChannel] =
    useState<ConversationChannel>("simulator");
  const [newCustomerId, setNewCustomerId] = useState<string>("");
  const [messageInput, setMessageInput] = useState("");
  const [senderMode, setSenderMode] = useState<
    "customer" | "merchant" | "central_command"
  >("customer");
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [lastAiMeta, setLastAiMeta] = useState<AiMetaDto | null>(null);

  // Consulta read-only no Número Central para papéis sem permissão de resposta (ex.: Viewer)
  const [centralQueryInput, setCentralQueryInput] = useState("");
  const [centralQueryResult, setCentralQueryResult] = useState<{
    reply: string;
    aiMeta: AiMetaDto;
  } | null>(null);

  // Edição de quotas (Owner/Manager)
  const [editingMetric, setEditingMetric] =
    useState<AiQuotaMetric>("ai_requests_daily");
  const [softLimitInput, setSoftLimitInput] = useState("150");
  const [hardLimitInput, setHardLimitInput] = useState("200");

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(
    async (preferredSelectedId?: string | null) => {
      setLoading(true);
      setErrorMessage(null);
      try {
        const [convRes, custRes, usageRes] = await Promise.all([
          apiClient.listConversations(
            store.id,
            statusFilter === "all" ? undefined : { status: statusFilter },
          ),
          apiClient.listCustomers(store.id),
          canReadUsage ? apiClient.getAiUsage(store.id) : Promise.resolve(null),
        ]);

        setConversations(convRes.conversations);
        setCustomers(custRes.customers);
        setAiUsage(usageRes);

        if (usageRes) {
          const currentQ = usageRes.quotas.find(
            (q) => q.metric === editingMetric,
          );
          if (currentQ) {
            setSoftLimitInput(String(currentQ.softLimit));
            setHardLimitInput(String(currentQ.hardLimit));
          }
        }

        const nextId =
          preferredSelectedId !== undefined
            ? preferredSelectedId
            : selectedId &&
                convRes.conversations.some((c) => c.id === selectedId)
              ? selectedId
              : (convRes.conversations[0]?.id ?? null);

        setSelectedId(nextId);
        if (nextId) {
          const detailRes = await apiClient.getConversation(store.id, nextId);
          setDetail(detailRes.conversation);
        } else {
          setDetail(null);
        }
      } catch (err) {
        setErrorMessage(
          err instanceof ApiClientError
            ? err.message
            : "Não foi possível carregar as conversas da loja.",
        );
      } finally {
        setLoading(false);
      }
    },
    [store.id, statusFilter, canReadUsage, editingMetric, selectedId],
  );

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  async function selectConversation(conversationId: string) {
    setSelectedId(conversationId);
    setErrorMessage(null);
    try {
      const res = await apiClient.getConversation(store.id, conversationId);
      setDetail(res.conversation);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : "Erro ao abrir conversa.",
      );
    }
  }

  async function handleCreateConversation(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!canReply) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    setLastAiMeta(null);

    try {
      const res = await apiClient.createConversation(store.id, {
        channel: newChannel,
        customerId: newCustomerId || null,
      });
      setDetail(res.conversation);
      setSelectedId(res.conversation.id);
      if (newChannel === "central_whatsapp") {
        setSenderMode("central_command");
      } else {
        setSenderMode("customer");
      }
      await loadWorkspaceData(res.conversation.id);
      setFeedbackMessage("Conversa sintética iniciada.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : "Erro ao criar conversa.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canReply || !detail) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const res = await apiClient.sendConversationMessage(store.id, detail.id, {
        content: messageInput,
        senderMode,
        simulateOffline,
      });
      setDetail(res.conversation);
      setLastAiMeta(res.aiMeta);
      setMessageInput("");
      await loadWorkspaceData(detail.id);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível processar a mensagem.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleProposalDecision(confirm: boolean) {
    if (!canReply || !detail) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const res = await apiClient.confirmConversationProposal(
        store.id,
        detail.id,
        { confirm },
      );
      setDetail(res.conversation);
      await loadWorkspaceData(detail.id);
      setFeedbackMessage(
        confirm
          ? "Proposta confirmada e executada com validação do servidor."
          : "Proposta cancelada sem efeitos comerciais.",
      );
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível concluir a confirmação.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleHandoff() {
    if (!canReply || !detail) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.handoffConversation(
        store.id,
        detail.id,
        "Solicitado atendimento humano pelo operador",
      );
      setDetail(res.conversation);
      await loadWorkspaceData(detail.id);
      setFeedbackMessage("Conversa marcada para atendimento humano (handoff).");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao encaminhar conversa.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCloseConversation() {
    if (!canReply || !detail) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.closeConversation(store.id, detail.id);
      setDetail(res.conversation);
      await loadWorkspaceData(detail.id);
      setFeedbackMessage("Conversa encerrada.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao encerrar conversa.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCentralReadQuery(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!canCentralCommand) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await apiClient.runCentralReadQuery(store.id, {
        content: centralQueryInput,
        simulateOffline,
      });
      setCentralQueryResult(res);
      setCentralQueryInput("");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível consultar o assistente.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveQuota(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canUpdateStore) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      await apiClient.updateAiQuota(store.id, {
        metric: editingMetric,
        softLimit: Number(softLimitInput),
        hardLimit: Number(hardLimitInput),
      });
      await loadWorkspaceData(selectedId);
      setFeedbackMessage("Limites de quota de IA atualizados.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível atualizar a quota.",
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

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageSquare
                className="size-4 text-primary"
                aria-hidden="true"
              />
              Conversas e Simulador
            </CardTitle>
            <CardDescription>
              Dados sintéticos de atendimento · validade do contexto{" "}
              <span className="tabular-nums">
                {store.settings.conversationContextTtlHours}h
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <fieldset className="flex flex-wrap items-center gap-1 rounded-lg border border-border bg-background p-1">
              <legend className="sr-only">Filtrar conversas por estado</legend>
              <button
                type="button"
                onClick={() => setStatusFilter("all")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === "all"
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                Todas
              </button>
              {CONVERSATION_STATUSES.map((statusOption) => (
                <button
                  key={statusOption}
                  type="button"
                  onClick={() => setStatusFilter(statusOption)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    statusFilter === statusOption
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {STATUS_LABELS[statusOption]}
                </button>
              ))}
            </fieldset>

            {canReply && (
              <form
                onSubmit={handleCreateConversation}
                className="space-y-3 border-t border-border pt-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="new-conv-channel">Canal</Label>
                  <select
                    id="new-conv-channel"
                    value={newChannel}
                    onChange={(e) =>
                      setNewChannel(e.target.value as ConversationChannel)
                    }
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                  >
                    {CONVERSATION_CHANNELS.map((channelOption) => (
                      <option key={channelOption} value={channelOption}>
                        {CHANNEL_LABELS[channelOption]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="new-conv-customer">
                    Cliente associado (opcional)
                  </Label>
                  <select
                    id="new-conv-customer"
                    value={newCustomerId}
                    onChange={(e) => setNewCustomerId(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                  >
                    <option value="">Sem cliente vinculado</option>
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.displayName}
                      </option>
                    ))}
                  </select>
                </div>

                <Button
                  type="submit"
                  size="sm"
                  disabled={submitting}
                  className="w-full whitespace-nowrap shrink-0"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Nova conversa
                </Button>
              </form>
            )}

            <div className="space-y-2 border-t border-border pt-4">
              {loading ? (
                <p className="text-sm text-muted-foreground">
                  A carregar conversas...
                </p>
              ) : conversations.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhuma conversa encontrada neste filtro.
                </p>
              ) : (
                conversations.map((conv) => {
                  const isSelected = conv.id === selectedId;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => void selectConversation(conv.id)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        isSelected
                          ? "border-primary bg-accent/50"
                          : "border-border hover:bg-muted/40"
                      }`}
                    >
                      <p className="truncate text-sm font-medium">
                        {conv.customerName ?? CHANNEL_LABELS[conv.channel]}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {CHANNEL_LABELS[conv.channel]} ·{" "}
                        {STATUS_LABELS[conv.status]} ·{" "}
                        {formatDateInTimezone(
                          conv.lastMessageAt,
                          store.timezone,
                        )}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle>
                    {detail
                      ? (detail.customerName ??
                        `${CHANNEL_LABELS[detail.channel]} — ${store.name}`)
                      : "Nenhuma conversa selecionada"}
                  </CardTitle>
                  <CardDescription className="tabular-nums">
                    {detail
                      ? `${CHANNEL_LABELS[detail.channel]} · ${STATUS_LABELS[detail.status]} · Contexto até ${formatDateInTimezone(detail.contextExpiresAt, store.timezone)}`
                      : "Selecione ou crie uma conversa para simular turnos e confirmar propostas."}
                  </CardDescription>
                </div>

                {detail && canReply && detail.status !== "closed" && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => void handleHandoff()}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UserRoundCheck className="size-4" aria-hidden="true" />
                      Handoff humano
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={submitting}
                      onClick={() => void handleCloseConversation()}
                      className="whitespace-nowrap shrink-0"
                    >
                      Encerrar
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              {!detail ? (
                <p className="text-sm text-muted-foreground">
                  Crie uma conversa à esquerda para testar consulta de preços,
                  encomendas pendentes com confirmação humana, fallback offline
                  e proteção contra pedidos inválidos.
                </p>
              ) : (
                <>
                  {detail.handoffReason && (
                    <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
                      Motivo de handoff: {detail.handoffReason}
                    </div>
                  )}

                  {detail.pendingAction && (
                    <div className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
                      <div>
                        <p className="text-sm font-semibold">
                          Proposta a aguardar confirmação humana
                        </p>
                        <p className="mt-1 text-sm text-foreground">
                          {detail.pendingAction.summary}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Nenhuma encomenda ou alteração de stock é executada
                          sem confirmação explícita.
                        </p>
                      </div>
                      {canReply && (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={submitting}
                            onClick={() => void handleProposalDecision(true)}
                            className="whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2
                              className="size-4"
                              aria-hidden="true"
                            />
                            Confirmar proposta
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={submitting}
                            onClick={() => void handleProposalDecision(false)}
                            className="whitespace-nowrap shrink-0"
                          >
                            <XCircle className="size-4" aria-hidden="true" />
                            Cancelar proposta
                          </Button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="max-h-96 space-y-2.5 overflow-y-auto rounded-lg border border-border bg-background p-4">
                    {detail.messages.length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        Sem mensagens nesta conversa.
                      </p>
                    ) : (
                      detail.messages.map((msg) => {
                        const isInbound = msg.direction === "inbound";
                        return (
                          <div
                            key={msg.id}
                            className={`flex flex-col ${isInbound ? "items-start" : "items-end"}`}
                          >
                            <div
                              className={`max-w-xl rounded-lg border px-3.5 py-2.5 text-sm ${
                                msg.senderType === "system"
                                  ? "border-border bg-muted/50 text-muted-foreground"
                                  : isInbound
                                    ? "border-border bg-card text-foreground"
                                    : "border-primary/30 bg-primary/10 text-foreground"
                              }`}
                            >
                              <p className="text-xs font-medium text-muted-foreground tabular-nums">
                                {SENDER_LABELS[msg.senderType] ??
                                  msg.senderType}{" "}
                                ·{" "}
                                {formatDateInTimezone(
                                  msg.createdAt,
                                  store.timezone,
                                )}
                              </p>
                              <p className="mt-1 whitespace-pre-wrap">
                                {msg.content}
                              </p>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {lastAiMeta && (
                    <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3 text-xs text-muted-foreground tabular-nums">
                      <span>Motor: {lastAiMeta.provider}</span>
                      <span aria-hidden="true">·</span>
                      <span>Intenção: {lastAiMeta.intent}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Confiança: {Math.round(lastAiMeta.confidence * 100)}%
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Latência: {lastAiMeta.latencyMs} ms</span>
                      {lastAiMeta.usedFallback && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 dark:text-amber-400">
                            Fallback determinístico ativo
                          </span>
                        </>
                      )}
                      {lastAiMeta.promptInjectionBlocked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-destructive">
                            Pedido bloqueado por guarda de segurança
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  {canReply && detail.status !== "closed" && (
                    <form
                      onSubmit={handleSendMessage}
                      className="space-y-3 border-t border-border pt-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Label
                            htmlFor="sender-mode"
                            className="text-xs text-muted-foreground"
                          >
                            Origem do turno
                          </Label>
                          <select
                            id="sender-mode"
                            value={senderMode}
                            onChange={(e) =>
                              setSenderMode(
                                e.target.value as
                                  | "customer"
                                  | "merchant"
                                  | "central_command",
                              )
                            }
                            className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                          >
                            <option value="customer">
                              Cliente (Simulador)
                            </option>
                            <option value="merchant">
                              Comerciante (Manual)
                            </option>
                            <option value="central_command">
                              Número Central Edvânia
                            </option>
                          </select>
                        </div>

                        <label className="flex items-center gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={simulateOffline}
                            onChange={(e) =>
                              setSimulateOffline(e.target.checked)
                            }
                          />
                          Simular modo offline / fallback determinístico
                        </label>
                      </div>

                      <div className="flex gap-2">
                        <Input
                          type="text"
                          required
                          value={messageInput}
                          onChange={(e) => setMessageInput(e.target.value)}
                          placeholder={
                            senderMode === "central_command"
                              ? "Ex.: resumo de stock baixo ou entrada 5 arroz"
                              : senderMode === "merchant"
                                ? "Responder manualmente ao cliente..."
                                : "Ex.: Quanto custa o arroz? Quero 2 sacos."
                          }
                        />
                        <Button
                          type="submit"
                          disabled={submitting}
                          className="whitespace-nowrap shrink-0"
                        >
                          <Send className="size-4" aria-hidden="true" />
                          Enviar
                        </Button>
                      </div>
                    </form>
                  )}

                  <div className="grid gap-4 border-t border-border pt-4 text-xs md:grid-cols-3">
                    <div>
                      <p className="font-medium text-foreground">
                        Camada 1 — Histórico
                      </p>
                      <p className="mt-1 text-muted-foreground tabular-nums">
                        {detail.messages.length} mensagem(ns) · retenção até{" "}
                        {formatDateInTimezone(
                          detail.retentionExpiresAt,
                          store.timezone,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-foreground">
                        Camada 2 — Contexto ativo
                      </p>
                      <p className="mt-1 text-muted-foreground tabular-nums">
                        Intenção:{" "}
                        {String(detail.activeContext.lastIntent ?? "nenhuma")} ·
                        expira{" "}
                        {formatDateInTimezone(
                          detail.contextExpiresAt,
                          store.timezone,
                        )}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-foreground">
                        Camada 3 — Perfil comercial
                      </p>
                      <p className="mt-1 text-muted-foreground">
                        {detail.customerMemory
                          ? `${detail.customerMemory.frequentVariantIds.length} variante(s) frequentes · ${detail.customerMemory.notesSummary || "sem notas"}`
                          : detail.memorySummary || "Sem cliente vinculado"}
                      </p>
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {!canReply && canCentralCommand && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldAlert
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  Consulta em Modo Leitura (Número Central)
                </CardTitle>
                <CardDescription>
                  O papel atual permite apenas consultas de leitura ao catálogo,
                  stock e encomendas.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <form onSubmit={handleCentralReadQuery} className="flex gap-2">
                  <Input
                    type="text"
                    required
                    value={centralQueryInput}
                    onChange={(e) => setCentralQueryInput(e.target.value)}
                    placeholder="Ex.: resumo de stock baixo ou catálogo"
                  />
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="whitespace-nowrap shrink-0"
                  >
                    Consultar
                  </Button>
                </form>
                {centralQueryResult && (
                  <div className="rounded-md border border-border bg-muted/30 p-3 text-sm">
                    <p>{centralQueryResult.reply}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {canReadUsage && aiUsage && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Cpu className="size-4 text-primary" aria-hidden="true" />
                  Quotas e Consumo de IA
                </CardTitle>
                <CardDescription className="tabular-nums">
                  Provider ativo: {aiUsage.activeProvider.provider} (
                  {aiUsage.activeProvider.model}) · Modo{" "}
                  {aiUsage.activeProvider.mode}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="py-2 pr-4 font-medium">Métrica</th>
                        <th className="py-2 pr-4 font-medium">Período</th>
                        <th className="py-2 pr-4 text-right font-medium">
                          Uso atual
                        </th>
                        <th className="py-2 pr-4 text-right font-medium">
                          Limite suave
                        </th>
                        <th className="py-2 text-right font-medium">
                          Limite rígido
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {aiUsage.quotas.map((q) => (
                        <tr key={q.id} className="border-b border-border/60">
                          <td className="py-2 pr-4 font-medium">
                            {QUOTA_LABELS[q.metric]}
                          </td>
                          <td className="py-2 pr-4 text-muted-foreground tabular-nums">
                            {q.period}
                          </td>
                          <td className="py-2 pr-4 text-right font-mono tabular-nums">
                            {q.currentUsage}
                          </td>
                          <td className="py-2 pr-4 text-right font-mono tabular-nums">
                            {q.softLimit}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums">
                            {q.hardLimit}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {canUpdateStore && (
                  <form
                    onSubmit={handleSaveQuota}
                    className="grid gap-3 border-t border-border pt-4 sm:grid-cols-4 sm:items-end"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="quota-metric">Métrica</Label>
                      <select
                        id="quota-metric"
                        value={editingMetric}
                        onChange={(e) => {
                          const metric = e.target.value as AiQuotaMetric;
                          setEditingMetric(metric);
                          const match = aiUsage.quotas.find(
                            (q) => q.metric === metric,
                          );
                          if (match) {
                            setSoftLimitInput(String(match.softLimit));
                            setHardLimitInput(String(match.hardLimit));
                          }
                        }}
                        className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                      >
                        <option value="ai_requests_daily">
                          Pedidos diários
                        </option>
                        <option value="ai_tokens_monthly">
                          Tokens mensais
                        </option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="quota-soft">Limite suave</Label>
                      <Input
                        id="quota-soft"
                        type="number"
                        min={0}
                        required
                        value={softLimitInput}
                        onChange={(e) => setSoftLimitInput(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="quota-hard">Limite rígido</Label>
                      <Input
                        id="quota-hard"
                        type="number"
                        min={0}
                        required
                        value={hardLimitInput}
                        onChange={(e) => setHardLimitInput(e.target.value)}
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={submitting}
                      className="whitespace-nowrap shrink-0"
                    >
                      Atualizar quota
                    </Button>
                  </form>
                )}

                {aiUsage.recentLogs.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-4">
                    <p className="text-xs font-medium text-muted-foreground">
                      Registo recente do AI Provider Gateway
                    </p>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-border text-muted-foreground">
                            <th className="py-1.5 pr-3 font-medium">Data</th>
                            <th className="py-1.5 pr-3 font-medium">
                              Provider / Modelo
                            </th>
                            <th className="py-1.5 pr-3 font-medium">
                              Resultado
                            </th>
                            <th className="py-1.5 pr-3 text-right font-medium">
                              Tokens
                            </th>
                            <th className="py-1.5 text-right font-medium">
                              Latência
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {aiUsage.recentLogs.slice(0, 8).map((log) => (
                            <tr
                              key={log.id}
                              className="border-b border-border/50"
                            >
                              <td className="py-1.5 pr-3 text-muted-foreground tabular-nums">
                                {formatDateInTimezone(
                                  log.createdAt,
                                  store.timezone,
                                )}
                              </td>
                              <td className="py-1.5 pr-3">
                                {log.provider} / {log.model}
                              </td>
                              <td className="py-1.5 pr-3">{log.outcome}</td>
                              <td className="py-1.5 pr-3 text-right font-mono tabular-nums">
                                {log.tokensIn + log.tokensOut}
                              </td>
                              <td className="py-1.5 text-right font-mono tabular-nums">
                                {log.latencyMs} ms
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
