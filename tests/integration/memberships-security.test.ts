import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import {
  createAppContainer,
  type InvitationNotification,
} from "../../src/server/container.ts";

function extractCookie(res: request.Response): string {
  const header = res.headers["set-cookie"];
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) {
    throw new Error("Cookie de sessão ausente na resposta.");
  }
  return raw.split(";")[0] ?? "";
}

describe("Gestão de membros, papéis e revogação imediata", () => {
  const testEnv = parseServerEnv({
    NODE_ENV: "test",
    PORT: "3000",
  });

  it("aplica matriz de papéis, bloqueia imediatamente após remoção e protege último Owner", async () => {
    const invitations: InvitationNotification[] = [];
    const container = createAppContainer({
      onInvitationCreated: (n) => {
        invitations.push(n);
      },
    });
    const app = createApiApp(testEnv, undefined, container);

    // Owner creates store
    const ownerReg = await request(app).post("/api/auth/register").send({
      email: "owner@loja.test",
      password: "PasswordSegura123",
      displayName: "Owner Principal",
    });
    const ownerCookie = extractCookie(ownerReg);
    const ownerCsrf = ownerReg.body.csrfToken as string;
    const ownerId = ownerReg.body.user.id as string;

    const storeRes = await request(app)
      .post("/api/stores")
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ name: "Loja Central Teste" });
    const storeId = storeRes.body.store.id as string;

    // Register Manager, Staff, and Intruder
    const managerReg = await request(app).post("/api/auth/register").send({
      email: "manager@loja.test",
      password: "PasswordSegura123",
      displayName: "Gestor Teste",
    });
    const managerCookie = extractCookie(managerReg);
    const managerCsrf = managerReg.body.csrfToken as string;

    const staffReg = await request(app).post("/api/auth/register").send({
      email: "staff@loja.test",
      password: "PasswordSegura123",
      displayName: "Operador Teste",
    });
    const staffCookie = extractCookie(staffReg);
    const staffCsrf = staffReg.body.csrfToken as string;
    const staffId = staffReg.body.user.id as string;

    const intruderReg = await request(app).post("/api/auth/register").send({
      email: "intruso@loja.test",
      password: "PasswordSegura123",
      displayName: "Intruso",
    });
    const intruderCookie = extractCookie(intruderReg);
    const intruderCsrf = intruderReg.body.csrfToken as string;

    // Owner invites Manager & Staff
    await request(app)
      .post(`/api/stores/${storeId}/invitations`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ email: "manager@loja.test", role: "manager" });

    const staffInviteRes = await request(app)
      .post(`/api/stores/${storeId}/invitations`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ email: "staff@loja.test", role: "staff" });
    expect(staffInviteRes.status).toBe(201);

    // Intruder cannot accept Staff's invitation token
    const hijackedAccept = await request(app)
      .post("/api/stores/invitations/accept")
      .set("Cookie", intruderCookie)
      .set("X-CSRF-Token", intruderCsrf)
      .send({ token: invitations[1].token });
    expect(hijackedAccept.status).toBe(403);

    // Manager and Staff accept their own invitations
    const managerAccept = await request(app)
      .post("/api/stores/invitations/accept")
      .set("Cookie", managerCookie)
      .set("X-CSRF-Token", managerCsrf)
      .send({ token: invitations[0].token });
    expect(managerAccept.status).toBe(200);

    const staffPending = await request(app)
      .get("/api/stores/invitations/pending")
      .set("Cookie", staffCookie);
    expect(staffPending.status).toBe(200);
    expect(staffPending.body.invitations).toHaveLength(1);

    const staffAccept = await request(app)
      .post(
        `/api/stores/invitations/${staffPending.body.invitations[0].id}/accept`,
      )
      .set("Cookie", staffCookie)
      .set("X-CSRF-Token", staffCsrf);
    expect(staffAccept.status).toBe(200);

    // Manager can read members and update store, but CANNOT invite/change/remove members
    const managerMembers = await request(app)
      .get(`/api/stores/${storeId}/members`)
      .set("Cookie", managerCookie);
    expect(managerMembers.status).toBe(200);

    const managerPatch = await request(app)
      .patch(`/api/stores/${storeId}`)
      .set("Cookie", managerCookie)
      .set("X-CSRF-Token", managerCsrf)
      .send({ name: "Loja Central Renovada" });
    expect(managerPatch.status).toBe(200);

    const managerInvite = await request(app)
      .post(`/api/stores/${storeId}/invitations`)
      .set("Cookie", managerCookie)
      .set("X-CSRF-Token", managerCsrf)
      .send({ email: "novo@loja.test", role: "viewer" });
    expect(managerInvite.status).toBe(403);

    const managerRemove = await request(app)
      .delete(`/api/stores/${storeId}/members/${staffId}`)
      .set("Cookie", managerCookie)
      .set("X-CSRF-Token", managerCsrf);
    expect(managerRemove.status).toBe(403);

    // Staff can read store, cannot read members or update store
    const staffRead = await request(app)
      .get(`/api/stores/${storeId}`)
      .set("Cookie", staffCookie);
    expect(staffRead.status).toBe(200);

    const staffMembers = await request(app)
      .get(`/api/stores/${storeId}/members`)
      .set("Cookie", staffCookie);
    expect(staffMembers.status).toBe(403);

    const staffUpdate = await request(app)
      .patch(`/api/stores/${storeId}`)
      .set("Cookie", staffCookie)
      .set("X-CSRF-Token", staffCsrf)
      .send({ name: "Não Permitido" });
    expect(staffUpdate.status).toBe(403);

    // Owner cannot downgrade or remove sole active Owner
    const downgradeLastOwner = await request(app)
      .patch(`/api/stores/${storeId}/members/${ownerId}/role`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf)
      .send({ role: "manager" });
    expect(downgradeLastOwner.status).toBe(409);

    const removeLastOwner = await request(app)
      .delete(`/api/stores/${storeId}/members/${ownerId}`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf);
    expect(removeLastOwner.status).toBe(409);

    // Owner removes Staff -> Staff's active session is blocked immediately
    const ownerRemoveStaff = await request(app)
      .delete(`/api/stores/${storeId}/members/${staffId}`)
      .set("Cookie", ownerCookie)
      .set("X-CSRF-Token", ownerCsrf);
    expect(ownerRemoveStaff.status).toBe(200);

    const staffReadAfterRemoval = await request(app)
      .get(`/api/stores/${storeId}`)
      .set("Cookie", staffCookie);
    expect(staffReadAfterRemoval.status).toBe(403);

    const staffMeAfterRemoval = await request(app)
      .get("/api/auth/me")
      .set("Cookie", staffCookie);
    expect(staffMeAfterRemoval.status).toBe(200);
    expect(staffMeAfterRemoval.body.stores).toEqual([]);
  });
});
