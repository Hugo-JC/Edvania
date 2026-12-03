import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { createAppContainer } from "../../src/server/container.ts";
import type {
  InvitationNotification,
  PasswordResetNotification,
} from "../../src/server/container.ts";

function extractCookie(res: request.Response): string {
  const header = res.headers["set-cookie"];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error("Cookie de sessão ausente na resposta.");
  }
  return raw.split(";")[0] ?? "";
}

describe("Autenticação e isolamento multi-tenant (Loja A vs Loja B)", () => {
  const testEnv = parseServerEnv({
    NODE_ENV: "test",
    PORT: "3000",
  });

  it("registo, login, logout e recuperação de palavra-passe com uso único e revogação de sessão", async () => {
    const resetNotifications: PasswordResetNotification[] = [];
    const container = createAppContainer({
      onPasswordReset: (n) => {
        resetNotifications.push(n);
      },
    });
    const app = createApiApp(testEnv, undefined, container);

    const regRes = await request(app).post("/api/auth/register").send({
      email: "comerciante.a@edvania.test",
      password: "PasswordSegura123",
      displayName: "Comerciante A (Teste)",
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.user.email).toBe("comerciante.a@edvania.test");
    expect(regRes.body.user.passwordHash).toBeUndefined();
    const cookie = extractCookie(regRes);
    const csrf = regRes.body.csrfToken as string;

    const meRes = await request(app).get("/api/auth/me").set("Cookie", cookie);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe("comerciante.a@edvania.test");

    // Logout requires CSRF and invalidates session immediately
    const logoutNoCsrf = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", cookie);
    expect(logoutNoCsrf.status).toBe(403);

    const logoutOk = await request(app)
      .post("/api/auth/logout")
      .set("Cookie", cookie)
      .set("X-CSRF-Token", csrf);
    expect(logoutOk.status).toBe(200);

    const meAfterLogout = await request(app)
      .get("/api/auth/me")
      .set("Cookie", cookie);
    expect(meAfterLogout.status).toBe(401);

    // Invalid login fails without leaking details
    const badLogin = await request(app).post("/api/auth/login").send({
      email: "comerciante.a@edvania.test",
      password: "Errada",
    });
    expect(badLogin.status).toBe(401);

    // Valid login creates fresh session
    const loginRes = await request(app).post("/api/auth/login").send({
      email: "comerciante.a@edvania.test",
      password: "PasswordSegura123",
    });
    expect(loginRes.status).toBe(200);
    const activeCookie = extractCookie(loginRes);

    // Request password reset: token never exposed in HTTP response
    const resetReq = await request(app)
      .post("/api/auth/password-reset/request")
      .send({ email: "comerciante.a@edvania.test" });
    expect(resetReq.status).toBe(200);
    expect(JSON.stringify(resetReq.body)).not.toContain(
      resetNotifications[0]?.token ?? "never",
    );
    expect(resetNotifications).toHaveLength(1);

    const token = resetNotifications[0].token;
    const confirmRes = await request(app)
      .post("/api/auth/password-reset/confirm")
      .send({ token, newPassword: "NovaPassword456" });
    expect(confirmRes.status).toBe(200);

    // Existing session was revoked on password reset
    const staleSessionMe = await request(app)
      .get("/api/auth/me")
      .set("Cookie", activeCookie);
    expect(staleSessionMe.status).toBe(401);

    // Reusing the same reset token fails
    const reuseToken = await request(app)
      .post("/api/auth/password-reset/confirm")
      .send({ token, newPassword: "OutraPassword789" });
    expect(reuseToken.status).toBe(400);

    // New password works
    const newLogin = await request(app).post("/api/auth/login").send({
      email: "comerciante.a@edvania.test",
      password: "NovaPassword456",
    });
    expect(newLogin.status).toBe(200);
  });

  it("impede utilizador A de aceder ou alterar dados da Loja B (testes negativos + CSRF)", async () => {
    const container = createAppContainer();
    const app = createApiApp(testEnv, undefined, container);

    const userAReg = await request(app)
      .post("/api/auth/register")
      .send({
        email: "owner.a@edvania.test",
        password: "PasswordSegura123",
        displayName: "Owner A",
        user_metadata: { role: "platform_admin" }, // must be ignored
      });
    const cookieA = extractCookie(userAReg);
    const csrfA = userAReg.body.csrfToken as string;

    const userBReg = await request(app).post("/api/auth/register").send({
      email: "owner.b@edvania.test",
      password: "PasswordSegura123",
      displayName: "Owner B",
    });
    const cookieB = extractCookie(userBReg);
    const csrfB = userBReg.body.csrfToken as string;

    // CSRF missing on store creation fails
    const noCsrfStore = await request(app)
      .post("/api/stores")
      .set("Cookie", cookieA)
      .send({ name: "Loja Sem CSRF" });
    expect(noCsrfStore.status).toBe(403);

    const storeARes = await request(app)
      .post("/api/stores")
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ name: "Mercearia A (Sintética)" });
    expect(storeARes.status).toBe(201);
    const storeAId = storeARes.body.store.id as string;

    const storeBRes = await request(app)
      .post("/api/stores")
      .set("Cookie", cookieB)
      .set("X-CSRF-Token", csrfB)
      .send({ name: "Cosméticos B (Sintética)" });
    expect(storeBRes.status).toBe(201);
    const storeBId = storeBRes.body.store.id as string;

    // User A only sees Store A
    const listA = await request(app).get("/api/stores").set("Cookie", cookieA);
    expect(listA.status).toBe(200);
    expect(listA.body.stores.map((s: { id: string }) => s.id)).toEqual([
      storeAId,
    ]);

    // User A cannot read, update, list members, or invite on Store B
    const readB = await request(app)
      .get(`/api/stores/${storeBId}`)
      .set("Cookie", cookieA);
    expect(readB.status).toBe(403);

    const patchB = await request(app)
      .patch(`/api/stores/${storeBId}`)
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ name: "Invasão", store_id: storeAId });
    expect(patchB.status).toBe(403);

    const membersB = await request(app)
      .get(`/api/stores/${storeBId}/members`)
      .set("Cookie", cookieA);
    expect(membersB.status).toBe(403);

    const switchB = await request(app)
      .post("/api/auth/active-store")
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ storeId: storeBId });
    expect(switchB.status).toBe(403);

    // Audit log recorded denied cross-tenant access
    const auditEvents = await container.auditRepo.listByStore(storeBId);
    expect(
      auditEvents.some((e) => e.action === "auth.cross_tenant_denied"),
    ).toBe(true);
  });

  it("mudança de loja ativa não altera permissões entre Loja A (Owner) e Loja B (Viewer)", async () => {
    const invitations: InvitationNotification[] = [];
    const container = createAppContainer({
      onInvitationCreated: (n) => {
        invitations.push(n);
      },
    });
    const app = createApiApp(testEnv, undefined, container);

    // User A owns Store A
    const regA = await request(app).post("/api/auth/register").send({
      email: "multi.a@edvania.test",
      password: "PasswordSegura123",
      displayName: "Multi User A",
    });
    const cookieA = extractCookie(regA);
    const csrfA = regA.body.csrfToken as string;

    const storeARes = await request(app)
      .post("/api/stores")
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ name: "Loja Alfa" });
    const storeAId = storeARes.body.store.id as string;

    // User B owns Store B and invites User A as viewer
    const regB = await request(app).post("/api/auth/register").send({
      email: "owner.beta@edvania.test",
      password: "PasswordSegura123",
      displayName: "Owner Beta",
    });
    const cookieB = extractCookie(regB);
    const csrfB = regB.body.csrfToken as string;

    const storeBRes = await request(app)
      .post("/api/stores")
      .set("Cookie", cookieB)
      .set("X-CSRF-Token", csrfB)
      .send({ name: "Loja Beta" });
    const storeBId = storeBRes.body.store.id as string;

    const inviteRes = await request(app)
      .post(`/api/stores/${storeBId}/invitations`)
      .set("Cookie", cookieB)
      .set("X-CSRF-Token", csrfB)
      .send({ email: "multi.a@edvania.test", role: "viewer" });
    expect(inviteRes.status).toBe(201);

    const acceptRes = await request(app)
      .post("/api/stores/invitations/accept")
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ token: invitations[0].token });
    expect(acceptRes.status).toBe(200);

    // Switch active store to Store B -> role is viewer
    const switchToB = await request(app)
      .post("/api/auth/active-store")
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ storeId: storeBId });
    expect(switchToB.status).toBe(200);
    expect(switchToB.body.activeStore.role).toBe("viewer");

    // Even with Store A active, User A cannot mutate Store B
    const switchToA = await request(app)
      .post("/api/auth/active-store")
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ storeId: storeAId });
    expect(switchToA.status).toBe(200);
    expect(switchToA.body.activeStore.role).toBe("owner");

    const mutateA = await request(app)
      .patch(`/api/stores/${storeAId}`)
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ name: "Loja Alfa Atualizada" });
    expect(mutateA.status).toBe(200);

    const mutateB = await request(app)
      .patch(`/api/stores/${storeBId}`)
      .set("Cookie", cookieA)
      .set("X-CSRF-Token", csrfA)
      .send({ name: "Tentativa Indevida" });
    expect(mutateB.status).toBe(403);
  });
});
