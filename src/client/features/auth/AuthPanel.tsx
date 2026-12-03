import { ArrowRight, Boxes, ClipboardList, Store } from "lucide-react";
import { useState } from "react";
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
  type AuthSessionDto,
  apiClient,
} from "@/src/client/lib/api-client.ts";

type AuthMode = "login" | "register" | "reset";

interface AuthPanelProps {
  onAuthenticated: (session: AuthSessionDto) => void;
}

export function AuthPanel({ onAuthenticated }: AuthPanelProps) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      if (mode === "login") {
        const session = await apiClient.login({ email, password });
        onAuthenticated(session);
        return;
      }

      if (mode === "register") {
        const session = await apiClient.register({
          email,
          password,
          displayName,
        });
        onAuthenticated(session);
        return;
      }

      if (!resetRequested) {
        const res = await apiClient.requestPasswordReset(email);
        setResetRequested(true);
        setSuccessMessage(
          `${res.message} (Em ambiente local sem servidor de email, tokens de recuperação não são expostos no browser.)`,
        );
      } else {
        await apiClient.confirmPasswordReset({
          token: resetToken,
          newPassword,
        });
        setResetRequested(false);
        setResetToken("");
        setNewPassword("");
        setMode("login");
        setSuccessMessage(
          "Palavra-passe atualizada. Já pode iniciar sessão com a nova palavra-passe.",
        );
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage("Não foi possível concluir o pedido.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 lg:min-h-[calc(100vh-14rem)] lg:flex-row lg:items-center lg:gap-16">
      <section
        className="flex flex-1 flex-col items-start gap-5 lg:gap-7"
        aria-labelledby="welcome-title"
      >
        <span className="rounded-full border border-primary/20 bg-accent px-3 py-1 text-xs font-semibold uppercase tracking-wider text-accent-foreground">
          Gestão mais simples
        </span>
        <div className="flex max-w-xl flex-col gap-3">
          <h2
            id="welcome-title"
            className="text-balance text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-5xl"
          >
            O seu negócio, mais organizado.
          </h2>
          <p className="max-w-lg text-pretty text-sm leading-relaxed text-muted-foreground sm:text-base">
            Gira as suas lojas, acompanhe o inventário e mantenha as encomendas
            em dia, tudo num só lugar.
          </p>
        </div>
        <div className="hidden w-full max-w-lg flex-col gap-3 border-t border-border pt-6 sm:flex">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Tudo o que precisa para o dia a dia
          </p>
          <div className="flex flex-wrap gap-2 text-sm text-foreground">
            <span className="flex items-center gap-2 rounded-lg bg-card px-3 py-2">
              <Store className="size-4 text-primary" aria-hidden="true" /> Lojas
              e equipa
            </span>
            <span className="flex items-center gap-2 rounded-lg bg-card px-3 py-2">
              <Boxes className="size-4 text-primary" aria-hidden="true" />{" "}
              Inventário
            </span>
            <span className="flex items-center gap-2 rounded-lg bg-card px-3 py-2">
              <ClipboardList
                className="size-4 text-primary"
                aria-hidden="true"
              />{" "}
              Encomendas
            </span>
          </div>
        </div>
      </section>
      <Card className="w-full max-w-xl rounded-2xl shadow-lg shadow-primary/5 lg:max-w-md">
        <CardHeader className="gap-3 p-6 sm:p-8">
          <div className="flex flex-col gap-2">
            <CardTitle className="text-2xl leading-tight">
              {mode === "login"
                ? "Bem-vindo de volta"
                : mode === "register"
                  ? "Criar a sua conta"
                  : "Recuperar acesso"}
            </CardTitle>
            <CardDescription className="leading-relaxed">
              {mode === "login"
                ? "Entre para continuar a gerir o seu negócio."
                : mode === "register"
                  ? "Comece a organizar as suas lojas num só lugar."
                  : "Siga os passos para atualizar a sua palavra-passe."}
            </CardDescription>
          </div>
          <fieldset className="flex flex-wrap gap-2 pt-2">
            <legend className="sr-only">Modos de autenticação</legend>
            <Button
              type="button"
              size="sm"
              variant={mode === "login" ? "default" : "outline"}
              aria-pressed={mode === "login"}
              onClick={() => switchMode("login")}
            >
              Entrar
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "register" ? "default" : "outline"}
              aria-pressed={mode === "register"}
              onClick={() => switchMode("register")}
            >
              Criar conta
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mode === "reset" ? "default" : "outline"}
              aria-pressed={mode === "reset"}
              onClick={() => switchMode("reset")}
            >
              Recuperar acesso
            </Button>
          </fieldset>
        </CardHeader>

        <CardContent className="px-6 pb-6 sm:px-8 sm:pb-8">
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {errorMessage && (
              <div
                role="alert"
                className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {errorMessage}
              </div>
            )}

            {successMessage && (
              <output className="block rounded-md border border-border bg-accent px-3 py-2 text-sm text-accent-foreground">
                {successMessage}
              </output>
            )}

            {mode === "register" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="auth-display-name">Nome completo</Label>
                <Input
                  id="auth-display-name"
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Ex.: Ana Comercial (Teste)"
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="auth-email">Email</Label>
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teste@edvania.local"
              />
            </div>

            {mode !== "reset" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="auth-password">Palavra-passe</Label>
                <Input
                  id="auth-password"
                  type="password"
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  required
                  minLength={mode === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                />
              </div>
            )}

            {mode === "reset" && resetRequested && (
              <>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="auth-reset-token">Token de recuperação</Label>
                  <Input
                    id="auth-reset-token"
                    type="text"
                    required
                    minLength={16}
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Cole o token de recuperação"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="auth-new-password">Nova palavra-passe</Label>
                  <Input
                    id="auth-new-password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mínimo 8 caracteres"
                  />
                </div>
              </>
            )}

            <Button type="submit" className="w-full" disabled={loading}>
              {loading
                ? "A processar..."
                : mode === "login"
                  ? "Entrar"
                  : mode === "register"
                    ? "Criar conta"
                    : resetRequested
                      ? "Confirmar nova palavra-passe"
                      : "Pedir recuperação"}
              {!loading && <ArrowRight aria-hidden="true" />}
            </Button>
          </form>
          <p className="mt-5 text-xs leading-relaxed text-muted-foreground">
            Nesta fase, utilize apenas dados fictícios.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
