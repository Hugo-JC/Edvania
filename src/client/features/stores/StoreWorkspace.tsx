import {
  Boxes,
  ClipboardList,
  FileText,
  LogOut,
  MessageSquare,
  Package,
  Plus,
  ShieldCheck,
  Store,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/src/client/components/ui/badge.tsx";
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
import { CatalogPanel } from "@/src/client/features/catalog/CatalogPanel.tsx";
import { ConversationsPanel } from "@/src/client/features/conversations/ConversationsPanel.tsx";
import { CustomersPanel } from "@/src/client/features/customers/CustomersPanel.tsx";
import { DocumentsPanel } from "@/src/client/features/documents/DocumentsPanel.tsx";
import { InventoryPanel } from "@/src/client/features/inventory/InventoryPanel.tsx";
import { OrdersPanel } from "@/src/client/features/orders/OrdersPanel.tsx";
import { StoreSettingsPanel } from "@/src/client/features/stores/StoreSettingsPanel.tsx";
import {
  ApiClientError,
  type AuthSessionDto,
  apiClient,
  type StoreInvitationDto,
  type StoreMemberDto,
} from "@/src/client/lib/api-client.ts";
import {
  DEFAULT_TIMEZONE,
  STORE_ROLES,
  type StoreRole,
} from "@/src/shared/constants.ts";

interface StoreWorkspaceProps {
  session: AuthSessionDto;
  onSessionChange: (session: AuthSessionDto | null) => void;
}

type WorkspaceTab =
  | "store"
  | "catalog"
  | "inventory"
  | "customers"
  | "orders"
  | "conversations"
  | "documents";

const ROLE_LABELS: Record<StoreRole, string> = {
  owner: "Owner",
  manager: "Manager",
  staff: "Staff",
  viewer: "Viewer",
};

export function StoreWorkspace({
  session,
  onSessionChange,
}: StoreWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("store");
  const [newStoreName, setNewStoreName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<StoreRole>("staff");

  const [members, setMembers] = useState<StoreMemberDto[]>([]);
  const [storeInvitations, setStoreInvitations] = useState<
    StoreInvitationDto[]
  >([]);
  const [myInvitations, setMyInvitations] = useState<StoreInvitationDto[]>([]);

  const [loadingMembers, setLoadingMembers] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const activeStore = session.activeStore;
  const canUpdateStore =
    activeStore?.permissions.includes("store:update") ?? false;
  const canReadMembers =
    activeStore?.permissions.includes("members:read") ?? false;
  const canManageMembers =
    activeStore?.permissions.includes("members:manage") ?? false;
  const canReadCatalog =
    activeStore?.permissions.includes("catalog:read") ?? false;
  const canWriteCatalog =
    activeStore?.permissions.includes("catalog:write") ?? false;
  const canReadInventory =
    activeStore?.permissions.includes("inventory:read") ?? false;
  const canMoveInventory =
    activeStore?.permissions.includes("inventory:move") ?? false;
  const canAdjustInventory =
    activeStore?.permissions.includes("inventory:adjust") ?? false;
  const canReadCustomers =
    activeStore?.permissions.includes("customers:read") ?? false;
  const canWriteCustomers =
    activeStore?.permissions.includes("customers:write") ?? false;
  const canDeleteCustomers =
    activeStore?.permissions.includes("customers:export_delete") ?? false;
  const canReadOrders =
    activeStore?.permissions.includes("orders:read") ?? false;
  const canCreateOrders =
    activeStore?.permissions.includes("orders:create") ?? false;
  const canApproveOrders =
    activeStore?.permissions.includes("orders:approve") ?? false;
  const canCompleteOrders =
    activeStore?.permissions.includes("orders:complete") ?? false;
  const canReadConversations =
    activeStore?.permissions.includes("conversations:read") ?? false;
  const canReplyConversations =
    activeStore?.permissions.includes("conversations:reply") ?? false;
  const canCentralCommand =
    activeStore?.permissions.includes("conversations:central_command") ?? false;
  const canReadUsage = activeStore?.permissions.includes("usage:read") ?? false;
  const canUploadDocuments =
    activeStore?.permissions.includes("documents:upload") ?? false;
  const canReadFinancialDocs =
    activeStore?.permissions.includes("documents:read_financial") ?? false;
  const canReviewDocuments =
    activeStore?.permissions.includes("documents:review") ?? false;
  const canReadAudit = activeStore?.permissions.includes("audit:read") ?? false;

  const loadWorkspaceExtras = useCallback(async () => {
    try {
      const pendingRes = await apiClient.listPendingInvitations();
      setMyInvitations(pendingRes.invitations);
    } catch {
      setMyInvitations([]);
    }

    if (!activeStore || !canReadMembers) {
      setMembers([]);
      setStoreInvitations([]);
      return;
    }

    setLoadingMembers(true);
    try {
      const res = await apiClient.listMembers(activeStore.id);
      setMembers(res.members);
      setStoreInvitations(res.pendingInvitations);
    } catch {
      setMembers([]);
      setStoreInvitations([]);
    } finally {
      setLoadingMembers(false);
    }
  }, [activeStore, canReadMembers]);

  useEffect(() => {
    void loadWorkspaceExtras();
  }, [loadWorkspaceExtras]);

  async function refreshSession() {
    const updated = await apiClient.getMe();
    onSessionChange(updated);
  }

  async function handleLogout() {
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await apiClient.logout();
      onSessionChange(null);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateStore(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      const { store } = await apiClient.createStore({
        name: newStoreName,
        timezone: DEFAULT_TIMEZONE,
      });
      setNewStoreName("");
      const updated = await apiClient.switchActiveStore(store.id);
      onSessionChange(updated);
      setFeedbackMessage(`Loja "${store.name}" criada e ativada.`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível criar a loja.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSwitchStore(storeId: string) {
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const updated = await apiClient.switchActiveStore(storeId);
      onSessionChange(updated);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível mudar a loja ativa.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleInviteMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeStore) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.inviteMember(activeStore.id, {
        email: inviteEmail,
        role: inviteRole,
      });
      setInviteEmail("");
      await loadWorkspaceExtras();
      setFeedbackMessage("Convite criado para o email indicado.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao convidar membro.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAcceptInvitation(invitationId: string) {
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const accepted = await apiClient.acceptInvitationById(invitationId);
      const updated = await apiClient.switchActiveStore(accepted.storeId);
      onSessionChange(updated);
      await loadWorkspaceExtras();
      setFeedbackMessage(`Acesso à loja "${accepted.storeName}" ativado.`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao aceitar convite.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleChange(userId: string, role: StoreRole) {
    if (!activeStore) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.updateMemberRole(activeStore.id, userId, role);
      await loadWorkspaceExtras();
      await refreshSession();
      setFeedbackMessage("Papel atualizado.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao atualizar papel.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemoveMember(userId: string) {
    if (!activeStore) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.removeMember(activeStore.id, userId);
      await loadWorkspaceExtras();
      await refreshSession();
      setFeedbackMessage("Membro removido da loja.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : "Erro ao remover membro.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-primary">
              O seu espaço
            </p>
            <p className="mt-1 text-lg font-semibold">
              Olá, {session.user.displayName}
            </p>
            <p className="text-sm text-muted-foreground">
              {activeStore
                ? `Loja ativa: ${activeStore.name}`
                : "Escolha ou crie uma loja para começar."}
            </p>
          </div>
          <p className="hidden text-sm text-muted-foreground sm:block">
            {session.user.email}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeStore && (
            <nav
              aria-label="Secções da loja ativa"
              className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-border bg-background p-1"
            >
              <Button
                type="button"
                size="sm"
                variant={activeTab === "store" ? "default" : "ghost"}
                aria-pressed={activeTab === "store"}
                onClick={() => setActiveTab("store")}
                className="whitespace-nowrap shrink-0"
              >
                <Store className="size-4" aria-hidden="true" />
                Loja & Equipa
              </Button>
              {canReadCatalog && (
                <Button
                  type="button"
                  size="sm"
                  variant={activeTab === "catalog" ? "default" : "ghost"}
                  aria-pressed={activeTab === "catalog"}
                  onClick={() => setActiveTab("catalog")}
                  className="whitespace-nowrap shrink-0"
                >
                  <Package className="size-4" aria-hidden="true" />
                  Catálogo
                </Button>
              )}
              {canReadInventory && (
                <Button
                  type="button"
                  size="sm"
                  variant={activeTab === "inventory" ? "default" : "ghost"}
                  aria-pressed={activeTab === "inventory"}
                  onClick={() => setActiveTab("inventory")}
                  className="whitespace-nowrap shrink-0"
                >
                  <Boxes className="size-4" aria-hidden="true" />
                  Inventário
                </Button>
              )}
              {canReadCustomers && (
                <Button
                  type="button"
                  size="sm"
                  variant={activeTab === "customers" ? "default" : "ghost"}
                  aria-pressed={activeTab === "customers"}
                  onClick={() => setActiveTab("customers")}
                  className="whitespace-nowrap shrink-0"
                >
                  <UserCheck className="size-4" aria-hidden="true" />
                  Clientes
                </Button>
              )}
              {canReadOrders && (
                <Button
                  type="button"
                  size="sm"
                  variant={activeTab === "orders" ? "default" : "ghost"}
                  aria-pressed={activeTab === "orders"}
                  onClick={() => setActiveTab("orders")}
                  className="whitespace-nowrap shrink-0"
                >
                  <ClipboardList className="size-4" aria-hidden="true" />
                  Encomendas
                </Button>
              )}
              {canReadConversations && (
                <Button
                  type="button"
                  size="sm"
                  variant={activeTab === "conversations" ? "default" : "ghost"}
                  aria-pressed={activeTab === "conversations"}
                  onClick={() => setActiveTab("conversations")}
                  className="whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="size-4" aria-hidden="true" />
                  Conversas & IA
                </Button>
              )}
              {(canUploadDocuments ||
                canReadFinancialDocs ||
                canReadOrders) && (
                <Button
                  type="button"
                  size="sm"
                  variant={activeTab === "documents" ? "default" : "ghost"}
                  aria-pressed={activeTab === "documents"}
                  onClick={() => setActiveTab("documents")}
                  className="whitespace-nowrap shrink-0"
                >
                  <FileText className="size-4" aria-hidden="true" />
                  Documentos & Histórico
                </Button>
              )}
            </nav>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleLogout}
            disabled={submitting}
            className="whitespace-nowrap shrink-0"
          >
            <LogOut className="size-4" aria-hidden="true" />
            Terminar sessão
          </Button>
        </div>
      </div>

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

      {activeStore && activeTab === "catalog" && canReadCatalog ? (
        <CatalogPanel store={activeStore} canWriteCatalog={canWriteCatalog} />
      ) : activeStore && activeTab === "inventory" && canReadInventory ? (
        <InventoryPanel
          store={activeStore}
          canMoveInventory={canMoveInventory}
          canAdjustInventory={canAdjustInventory}
        />
      ) : activeStore && activeTab === "customers" && canReadCustomers ? (
        <CustomersPanel
          store={activeStore}
          canWriteCustomers={canWriteCustomers}
          canDeleteCustomers={canDeleteCustomers}
        />
      ) : activeStore && activeTab === "orders" && canReadOrders ? (
        <OrdersPanel
          store={activeStore}
          canCreateOrders={canCreateOrders}
          canApproveOrders={canApproveOrders}
          canCompleteOrders={canCompleteOrders}
        />
      ) : activeStore &&
        activeTab === "conversations" &&
        canReadConversations ? (
        <ConversationsPanel
          store={activeStore}
          canReply={canReplyConversations}
          canCentralCommand={canCentralCommand}
          canReadUsage={canReadUsage}
          canUpdateStore={canUpdateStore}
        />
      ) : activeStore &&
        activeTab === "documents" &&
        (canUploadDocuments || canReadFinancialDocs || canReadOrders) ? (
        <DocumentsPanel
          store={activeStore}
          canUploadDocuments={canUploadDocuments}
          canReadFinancialDocs={canReadFinancialDocs}
          canReviewDocuments={canReviewDocuments}
          canReadOrders={canReadOrders}
          canReadAudit={canReadAudit}
        />
      ) : (
        <>
          {myInvitations.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Convites Pendentes</CardTitle>
                <CardDescription>
                  Convites endereçados à sua conta para aceder a outras lojas.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {myInvitations.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-medium">{inv.storeName}</p>
                      <p className="text-xs text-muted-foreground">
                        Papel atribuído: {ROLE_LABELS[inv.role]}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void handleAcceptInvitation(inv.id)}
                      disabled={submitting}
                    >
                      Aceitar convite
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Store className="size-4 text-primary" aria-hidden="true" />
                  As Suas Lojas
                </CardTitle>
                <CardDescription>
                  Selecione a loja ativa. Cada loja mantém o seu próprio papel e
                  permissões.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {session.stores.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    Ainda não pertence a nenhuma loja. Crie uma loja de teste
                    abaixo.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {session.stores.map((store) => {
                      const isActive = store.id === activeStore?.id;
                      return (
                        <div
                          key={store.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border p-3"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">
                              {store.name}
                            </p>
                            <div className="mt-1 flex items-center gap-2">
                              <Badge
                                variant={isActive ? "default" : "secondary"}
                              >
                                {ROLE_LABELS[store.role]}
                              </Badge>
                              <span className="text-xs text-muted-foreground">
                                {store.currency} · {store.timezone}
                              </span>
                            </div>
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant={isActive ? "secondary" : "outline"}
                            disabled={isActive || submitting}
                            onClick={() => void handleSwitchStore(store.id)}
                          >
                            {isActive ? "Ativa" : "Selecionar"}
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form
                  onSubmit={handleCreateStore}
                  className="space-y-3 border-t border-border pt-4"
                >
                  <Label htmlFor="new-store-name">
                    Criar nova loja (sintética)
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="new-store-name"
                      type="text"
                      required
                      minLength={2}
                      value={newStoreName}
                      onChange={(e) => setNewStoreName(e.target.value)}
                      placeholder="Ex.: Mercearia Esperança (Teste)"
                    />
                    <Button type="submit" disabled={submitting}>
                      <Plus className="size-4" aria-hidden="true" />
                      Criar
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShieldCheck
                    className="size-4 text-primary"
                    aria-hidden="true"
                  />
                  Contexto da Loja Ativa
                </CardTitle>
                <CardDescription>
                  Autorização aplicada estritamente no servidor conforme o papel
                  nesta loja.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {!activeStore ? (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma loja ativa selecionada.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm font-medium">{activeStore.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Papel atual: {ROLE_LABELS[activeStore.role]} ·{" "}
                      {activeStore.permissions.length} permissões ativas
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      Limiar padrão stock baixo:{" "}
                      {activeStore.settings.defaultLowStockThreshold} · Entrada
                      sensível: {activeStore.settings.sensitiveInboundThreshold}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {activeStore && (
            <StoreSettingsPanel
              store={activeStore}
              canUpdateStore={canUpdateStore}
              onUpdated={refreshSession}
            />
          )}

          {activeStore && canReadMembers && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="size-4 text-primary" aria-hidden="true" />
                  Membros da Loja — {activeStore.name}
                </CardTitle>
                <CardDescription>
                  Apenas Owners podem convidar, alterar papéis ou remover
                  membros.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {loadingMembers ? (
                  <p className="text-sm text-muted-foreground">
                    A carregar membros...
                  </p>
                ) : (
                  <div className="space-y-2">
                    {members.map((member) => (
                      <div
                        key={member.userId}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                      >
                        <div>
                          <p className="text-sm font-medium">
                            {member.displayName}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {member.email}
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          {canManageMembers ? (
                            <>
                              <select
                                aria-label={`Papel de ${member.displayName}`}
                                value={member.role}
                                disabled={submitting}
                                onChange={(e) =>
                                  void handleRoleChange(
                                    member.userId,
                                    e.target.value as StoreRole,
                                  )
                                }
                                className="h-8 rounded-md border border-border bg-background px-2 text-xs"
                              >
                                {STORE_ROLES.map((roleOption) => (
                                  <option key={roleOption} value={roleOption}>
                                    {ROLE_LABELS[roleOption]}
                                  </option>
                                ))}
                              </select>
                              <Button
                                type="button"
                                size="icon"
                                variant="outline"
                                aria-label={`Remover ${member.displayName}`}
                                disabled={submitting}
                                onClick={() =>
                                  void handleRemoveMember(member.userId)
                                }
                              >
                                <Trash2 className="size-4" aria-hidden="true" />
                              </Button>
                            </>
                          ) : (
                            <Badge variant="secondary">
                              {ROLE_LABELS[member.role]}
                            </Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {storeInvitations.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-4">
                    <p className="text-xs font-medium text-muted-foreground">
                      Convites pendentes nesta loja
                    </p>
                    {storeInvitations.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-xs"
                      >
                        <span>{inv.email}</span>
                        <Badge variant="outline">{ROLE_LABELS[inv.role]}</Badge>
                      </div>
                    ))}
                  </div>
                )}

                {canManageMembers && (
                  <form
                    onSubmit={handleInviteMember}
                    className="grid gap-3 border-t border-border pt-4 sm:grid-cols-[1fr_auto_auto] sm:items-end"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="invite-email">
                        Convidar membro (email)
                      </Label>
                      <Input
                        id="invite-email"
                        type="email"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="colaborador@edvania.local"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="invite-role">Papel</Label>
                      <select
                        id="invite-role"
                        value={inviteRole}
                        onChange={(e) =>
                          setInviteRole(e.target.value as StoreRole)
                        }
                        className="h-9 rounded-md border border-border bg-background px-3 text-sm"
                      >
                        {STORE_ROLES.map((roleOption) => (
                          <option key={roleOption} value={roleOption}>
                            {ROLE_LABELS[roleOption]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button type="submit" disabled={submitting}>
                      Convidar
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
