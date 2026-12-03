import { Store } from "lucide-react";
import { useEffect, useState } from "react";
import { AuthPanel } from "@/src/client/features/auth/AuthPanel.tsx";
import { StoreWorkspace } from "@/src/client/features/stores/StoreWorkspace.tsx";
import { type AuthSessionDto, apiClient } from "@/src/client/lib/api-client.ts";
import {
  CURRENCY_SYMBOL,
  DEFAULT_CURRENCY,
  DEFAULT_TIMEZONE,
} from "@/src/shared/constants.ts";

export default function App() {
  const [session, setSession] = useState<AuthSessionDto | null>(null);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    let mounted = true;

    apiClient
      .getMe()
      .then((data) => {
        if (mounted) {
          setSession(data);
        }
      })
      .catch(() => {
        if (mounted) {
          setSession(null);
        }
      })
      .finally(() => {
        if (mounted) {
          setInitializing(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Store className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Edvânia</h1>
              <p className="text-xs text-muted-foreground">
                Gestão Comercial Multi-Loja
              </p>
            </div>
          </div>

          <div className="text-right text-xs text-muted-foreground">
            <div>
              Moeda padrão: {DEFAULT_CURRENCY} ({CURRENCY_SYMBOL})
            </div>
            <div>Fuso de referência: {DEFAULT_TIMEZONE}</div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {initializing ? (
          <div className="py-12 text-center text-sm text-muted-foreground">
            A verificar sessão...
          </div>
        ) : session ? (
          <StoreWorkspace session={session} onSessionChange={setSession} />
        ) : (
          <AuthPanel onAuthenticated={setSession} />
        )}
      </main>
    </div>
  );
}
