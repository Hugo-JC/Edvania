import { SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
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
  type StoreSummaryDto,
} from "@/src/client/lib/api-client.ts";

interface StoreSettingsPanelProps {
  store: StoreSummaryDto;
  canUpdateStore: boolean;
  onUpdated: () => Promise<void>;
}

const COMMON_TIMEZONES = [
  "Africa/Luanda",
  "Africa/Maputo",
  "Europe/Lisbon",
  "UTC",
] as const;

export function StoreSettingsPanel({
  store,
  canUpdateStore,
  onUpdated,
}: StoreSettingsPanelProps) {
  const [name, setName] = useState(store.name);
  const [timezone, setTimezone] = useState(store.timezone);
  const [contactPhone, setContactPhone] = useState(store.settings.contactPhone);
  const [address, setAddress] = useState(store.settings.address);
  const [defaultLowStockThreshold, setDefaultLowStockThreshold] = useState(
    String(store.settings.defaultLowStockThreshold),
  );
  const [sensitiveInboundThreshold, setSensitiveInboundThreshold] = useState(
    String(store.settings.sensitiveInboundThreshold),
  );
  const [requireConfirmationForOutbound, setRequireConfirmationForOutbound] =
    useState(store.settings.requireConfirmationForOutbound);
  const [conversationContextTtlHours, setConversationContextTtlHours] =
    useState(String(store.settings.conversationContextTtlHours));
  const [messageRetentionDays, setMessageRetentionDays] = useState(
    String(store.settings.messageRetentionDays),
  );

  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  useEffect(() => {
    setName(store.name);
    setTimezone(store.timezone);
    setContactPhone(store.settings.contactPhone);
    setAddress(store.settings.address);
    setDefaultLowStockThreshold(
      String(store.settings.defaultLowStockThreshold),
    );
    setSensitiveInboundThreshold(
      String(store.settings.sensitiveInboundThreshold),
    );
    setRequireConfirmationForOutbound(
      store.settings.requireConfirmationForOutbound,
    );
    setConversationContextTtlHours(
      String(store.settings.conversationContextTtlHours),
    );
    setMessageRetentionDays(String(store.settings.messageRetentionDays));
    setErrorMessage(null);
    setFeedbackMessage(null);
  }, [store]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canUpdateStore) return;

    const lowThreshold = Number(defaultLowStockThreshold);
    const inboundThreshold = Number(sensitiveInboundThreshold);
    const contextTtl = Number(conversationContextTtlHours);
    const retentionDays = Number(messageRetentionDays);

    setSaving(true);
    setErrorMessage(null);
    setFeedbackMessage(null);

    try {
      await apiClient.updateStore(store.id, {
        name,
        timezone,
        settings: {
          contactPhone,
          address,
          defaultLowStockThreshold: Number.isFinite(lowThreshold)
            ? lowThreshold
            : store.settings.defaultLowStockThreshold,
          sensitiveInboundThreshold: Number.isFinite(inboundThreshold)
            ? inboundThreshold
            : store.settings.sensitiveInboundThreshold,
          requireConfirmationForOutbound,
          conversationContextTtlHours: Number.isInteger(contextTtl)
            ? contextTtl
            : store.settings.conversationContextTtlHours,
          messageRetentionDays: Number.isInteger(retentionDays)
            ? retentionDays
            : store.settings.messageRetentionDays,
        },
      });
      await onUpdated();
      setFeedbackMessage("Perfil e definições comerciais guardados.");
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Não foi possível guardar as definições da loja.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SlidersHorizontal
            className="size-4 text-primary"
            aria-hidden="true"
          />
          Perfil e Configurações Comerciais — {store.name}
        </CardTitle>
        <CardDescription>
          Moeda base {store.currency} (Kz), fuso horário de apresentação e
          limiares operacionais de inventário.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {errorMessage && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {errorMessage}
          </div>
        )}

        {feedbackMessage && (
          <output className="mb-4 block rounded-md border border-border bg-accent px-4 py-3 text-sm text-accent-foreground">
            {feedbackMessage}
          </output>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="store-profile-name">Nome da loja</Label>
              <Input
                id="store-profile-name"
                type="text"
                required
                minLength={2}
                disabled={!canUpdateStore || saving}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-profile-timezone">Fuso horário</Label>
              <select
                id="store-profile-timezone"
                disabled={!canUpdateStore || saving}
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
              >
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
                {!COMMON_TIMEZONES.includes(
                  timezone as (typeof COMMON_TIMEZONES)[number],
                ) && <option value={timezone}>{timezone}</option>}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-profile-phone">
                Telefone comercial (opcional)
              </Label>
              <Input
                id="store-profile-phone"
                type="text"
                disabled={!canUpdateStore || saving}
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+244 900 000 000"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-profile-address">
                Localização / morada (opcional)
              </Label>
              <Input
                id="store-profile-address"
                type="text"
                disabled={!canUpdateStore || saving}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Ex.: Rua Comandante Valódia, Luanda (Teste)"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-low-stock-threshold">
                Limiar padrão de stock baixo
              </Label>
              <Input
                id="store-low-stock-threshold"
                type="number"
                min={0}
                step="0.001"
                disabled={!canUpdateStore || saving}
                value={defaultLowStockThreshold}
                onChange={(e) => setDefaultLowStockThreshold(e.target.value)}
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-sensitive-inbound">
                Entrada sensível (exige confirmação a partir de)
              </Label>
              <Input
                id="store-sensitive-inbound"
                type="number"
                min={1}
                step="1"
                disabled={!canUpdateStore || saving}
                value={sensitiveInboundThreshold}
                onChange={(e) => setSensitiveInboundThreshold(e.target.value)}
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-context-ttl">
                Expiração do contexto ativo (horas · D-021)
              </Label>
              <Input
                id="store-context-ttl"
                type="number"
                min={1}
                max={168}
                step="1"
                disabled={!canUpdateStore || saving}
                value={conversationContextTtlHours}
                onChange={(e) => setConversationContextTtlHours(e.target.value)}
                className="tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="store-message-retention">
                Retenção de mensagens e logs (dias · D-021)
              </Label>
              <Input
                id="store-message-retention"
                type="number"
                min={7}
                max={730}
                step="1"
                disabled={!canUpdateStore || saving}
                value={messageRetentionDays}
                onChange={(e) => setMessageRetentionDays(e.target.value)}
                className="tabular-nums"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm">
            <input
              type="checkbox"
              disabled={!canUpdateStore || saving}
              checked={requireConfirmationForOutbound}
              onChange={(e) =>
                setRequireConfirmationForOutbound(e.target.checked)
              }
              className="size-4 rounded border border-border"
            />
            <span>Exigir confirmação humana explícita nas saídas de stock</span>
          </label>

          {canUpdateStore ? (
            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={saving}
                className="whitespace-nowrap shrink-0"
              >
                {saving ? "A guardar..." : "Guardar configurações"}
              </Button>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Apenas Owners e Managers podem alterar as configurações comerciais
              da loja.
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
