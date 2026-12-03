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
    <div className="min-h-screen bg-background font-sans text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Store className="size-5" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-lg font-bold leading-tight tracking-tight">
                Edvânia<span className="text-primary">.</span>
              </h1>
              <p className="text-xs text-muted-foreground">Gestão comercial</p>
            </div>
          </div>

          <div className="hidden text-right text-xs leading-relaxed text-muted-foreground sm:block">
            <div>
              {DEFAULT_CURRENCY} ({CURRENCY_SYMBOL}) · {DEFAULT_TIMEZONE}
            </div>
            <div>O seu espaço de trabalho</div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-12">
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
