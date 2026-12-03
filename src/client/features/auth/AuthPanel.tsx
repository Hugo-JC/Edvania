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
    <Card className="mx-auto w-full max-w-md">
      <CardHeader>
        <CardTitle>Acesso à Edvânia</CardTitle>
        <CardDescription>
          Autenticação e isolamento por loja. Use apenas dados fictícios nesta
          fase.
        </CardDescription>
        <fieldset className="mt-2 flex flex-wrap gap-2">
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

      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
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
            <div className="space-y-1.5">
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

          <div className="space-y-1.5">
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
            <div className="space-y-1.5">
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
              <div className="space-y-1.5">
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
              <div className="space-y-1.5">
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
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
