import { Pencil, Plus, Search, Trash2, UserCheck, X } from "lucide-react";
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
  type CustomerDto,
  type StoreSummaryDto,
} from "@/src/client/lib/api-client.ts";

interface CustomersPanelProps {
  store: StoreSummaryDto;
  canWriteCustomers: boolean;
  canDeleteCustomers: boolean;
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

export function CustomersPanel({
  store,
  canWriteCustomers,
  canDeleteCustomers,
}: CustomersPanelProps) {
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  const [displayName, setDisplayName] = useState("");
  const [phoneE164, setPhoneE164] = useState("");
  const [whatsappId, setWhatsappId] = useState("");
  const [notes, setNotes] = useState("");

  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(
    null,
  );
  const [editDisplayName, setEditDisplayName] = useState("");
  const [editPhoneE164, setEditPhoneE164] = useState("");
  const [editWhatsappId, setEditWhatsappId] = useState("");
  const [editNotes, setEditNotes] = useState("");

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await apiClient.listCustomers(store.id, {
        search: searchTerm.trim() || undefined,
      });
      setCustomers(res.customers);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível carregar os clientes.",
      );
    } finally {
      setLoading(false);
    }
  }, [store.id, searchTerm]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  async function handleCreateCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canWriteCustomers) return;

    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.createCustomer(store.id, {
        displayName,
        phoneE164: phoneE164.trim() || null,
        whatsappId: whatsappId.trim() || null,
        notes,
      });
      setDisplayName("");
      setPhoneE164("");
      setWhatsappId("");
      setNotes("");
      await loadCustomers();
      setFeedbackMessage("Cliente registado com sucesso.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível criar o cliente.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function startEditing(customer: CustomerDto) {
    setEditingCustomerId(customer.id);
    setEditDisplayName(customer.displayName);
    setEditPhoneE164(customer.phoneE164 ?? "");
    setEditWhatsappId(customer.whatsappId ?? "");
    setEditNotes(customer.notes);
    setErrorMessage(null);
    setFeedbackMessage(null);
  }

  async function handleSaveEdit(customerId: string) {
    if (!canWriteCustomers) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.updateCustomer(store.id, customerId, {
        displayName: editDisplayName,
        phoneE164: editPhoneE164.trim() || null,
        whatsappId: editWhatsappId.trim() || null,
        notes: editNotes,
      });
      setEditingCustomerId(null);
      await loadCustomers();
      setFeedbackMessage("Dados do cliente atualizados.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível atualizar o cliente.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteCustomer(customer: CustomerDto) {
    if (!canDeleteCustomers) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      await apiClient.deleteCustomer(store.id, customer.id);
      if (editingCustomerId === customer.id) {
        setEditingCustomerId(null);
      }
      await loadCustomers();
      setFeedbackMessage(`Registo de "${customer.displayName}" eliminado.`);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível eliminar o cliente.",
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

      {canWriteCustomers && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCheck className="size-4 text-primary" aria-hidden="true" />
              Novo Cliente — {store.name}
            </CardTitle>
            <CardDescription>
              Dados mínimos isolados nesta loja. Use apenas registos sintéticos
              durante os testes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleCreateCustomer}
              className="grid gap-4 md:grid-cols-2 lg:grid-cols-4"
            >
              <div className="space-y-1.5">
                <Label htmlFor="cust-name">Nome do cliente</Label>
                <Input
                  id="cust-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex.: Cliente Sintético 01"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cust-phone">Telefone (E.164 opcional)</Label>
                <Input
                  id="cust-phone"
                  type="text"
                  value={phoneE164}
                  onChange={(e) => setPhoneE164(e.target.value)}
                  placeholder="+244900000101"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cust-wa">ID WhatsApp (opcional)</Label>
                <Input
                  id="cust-wa"
                  type="text"
                  value={whatsappId}
                  onChange={(e) => setWhatsappId(e.target.value)}
                  placeholder="wa-teste-001"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cust-notes">Notas comerciais</Label>
                <Input
                  id="cust-notes"
                  type="text"
                  maxLength={500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferência de entrega ou observação"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-4 flex justify-end">
                <Button
                  type="submit"
                  disabled={submitting}
                  className="whitespace-nowrap shrink-0"
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Registar cliente
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Carteira de Clientes</CardTitle>
            <CardDescription>
              A eliminação definitiva de clientes é restrita a Owner.
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 size-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label="Pesquisar clientes"
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Pesquisar nome, telefone ou ID..."
              className="pl-9"
            />
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-6 text-sm text-muted-foreground">
              A carregar clientes da loja...
            </p>
          ) : customers.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              Nenhum cliente encontrado para os critérios atuais.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Cliente</th>
                    <th className="py-2.5 pr-4 font-medium">Telefone</th>
                    <th className="py-2.5 pr-4 font-medium">WhatsApp</th>
                    <th className="py-2.5 pr-4 font-medium">Notas</th>
                    <th className="py-2.5 pr-4 font-medium">Atualizado</th>
                    {(canWriteCustomers || canDeleteCustomers) && (
                      <th className="py-2.5 text-right font-medium">Ações</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {customers.map((customer) => {
                    const isEditing = editingCustomerId === customer.id;
                    return (
                      <tr key={customer.id} className="align-top">
                        <td className="py-3 pr-4 font-medium">
                          {isEditing ? (
                            <Input
                              aria-label="Editar nome do cliente"
                              value={editDisplayName}
                              onChange={(e) =>
                                setEditDisplayName(e.target.value)
                              }
                            />
                          ) : (
                            customer.displayName
                          )}
                        </td>
                        <td className="py-3 pr-4 tabular-nums text-muted-foreground">
                          {isEditing ? (
                            <Input
                              aria-label="Editar telefone do cliente"
                              value={editPhoneE164}
                              onChange={(e) => setEditPhoneE164(e.target.value)}
                              placeholder="+244900000000"
                            />
                          ) : (
                            (customer.phoneE164 ?? "—")
                          )}
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {isEditing ? (
                            <Input
                              aria-label="Editar ID WhatsApp"
                              value={editWhatsappId}
                              onChange={(e) =>
                                setEditWhatsappId(e.target.value)
                              }
                            />
                          ) : (
                            (customer.whatsappId ?? "—")
                          )}
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {isEditing ? (
                            <Input
                              aria-label="Editar notas"
                              value={editNotes}
                              onChange={(e) => setEditNotes(e.target.value)}
                            />
                          ) : (
                            customer.notes || "—"
                          )}
                        </td>
                        <td className="py-3 pr-4 tabular-nums text-xs text-muted-foreground whitespace-nowrap">
                          {formatDateInTimezone(
                            customer.updatedAt,
                            store.timezone,
                          )}
                        </td>
                        {(canWriteCustomers || canDeleteCustomers) && (
                          <td className="py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              {isEditing ? (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={submitting}
                                    onClick={() =>
                                      void handleSaveEdit(customer.id)
                                    }
                                    className="whitespace-nowrap shrink-0"
                                  >
                                    Guardar
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={submitting}
                                    onClick={() => setEditingCustomerId(null)}
                                    className="whitespace-nowrap shrink-0"
                                  >
                                    <X className="size-4" aria-hidden="true" />
                                    Cancelar
                                  </Button>
                                </>
                              ) : (
                                <>
                                  {canWriteCustomers && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={submitting}
                                      onClick={() => startEditing(customer)}
                                      className="whitespace-nowrap shrink-0"
                                    >
                                      <Pencil
                                        className="size-3.5"
                                        aria-hidden="true"
                                      />
                                      Editar
                                    </Button>
                                  )}
                                  {canDeleteCustomers && (
                                    <Button
                                      type="button"
                                      size="icon"
                                      variant="outline"
                                      aria-label={`Eliminar ${customer.displayName}`}
                                      disabled={submitting}
                                      onClick={() =>
                                        void handleDeleteCustomer(customer)
                                      }
                                    >
                                      <Trash2
                                        className="size-4"
                                        aria-hidden="true"
                                      />
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
