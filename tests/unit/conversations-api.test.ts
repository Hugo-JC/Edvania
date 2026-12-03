import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { createAppContainer } from "../../src/server/container.ts";

async function registerAndLogin(
  app: ReturnType<typeof createApiApp>,
  email: string,
  displayName: string,
) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/register").send({
    email,
    displayName,
    password: "ConvApiPassword123!",
  });
  expect(res.status).toBe(201);
  return { agent, csrfToken: res.body.csrfToken as string };
}

describe("Conversas, Número Central, Quotas de IA e D-022 (API)", () => {
  it("aplica matriz D-022, número central, confirmação humana e isolamento cross-tenant", async () => {
    const env = parseServerEnv({ NODE_ENV: "test", AI_PROVIDER_MODE: "mock" });
    const container = createAppContainer({ aiProviderMode: "mock" });
    const app = createApiApp(env, undefined, container);

    const ownerA = await registerAndLogin(
      app,
      "owner.conv.a@edvania.test",
      "Owner Conv A",
    );
    const managerA = await registerAndLogin(
      app,
      "manager.conv.a@edvania.test",
      "Manager Conv A",
    );
    const staffA = await registerAndLogin(
      app,
      "staff.conv.a@edvania.test",
      "Staff Conv A",
    );
    const viewerA = await registerAndLogin(
      app,
      "viewer.conv.a@edvania.test",
      "Viewer Conv A",
    );
    const ownerB = await registerAndLogin(
      app,
      "owner.conv.b@edvania.test",
      "Owner Conv B",
    );

    const storeARes = await ownerA.agent
      .post("/api/stores")
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ name: "Loja Conversas Alfa", timezone: "Africa/Luanda" });
    expect(storeARes.status).toBe(201);
    const storeAId = storeARes.body.store.id as string;

    const storeBRes = await ownerB.agent
      .post("/api/stores")
      .set("X-CSRF-Token", ownerB.csrfToken)
      .send({ name: "Loja Conversas Beta", timezone: "Africa/Luanda" });
    expect(storeBRes.status).toBe(201);

    for (const member of [
      { user: managerA, email: "manager.conv.a@edvania.test", role: "manager" },
      { user: staffA, email: "staff.conv.a@edvania.test", role: "staff" },
      { user: viewerA, email: "viewer.conv.a@edvania.test", role: "viewer" },
    ]) {
      const inv = await ownerA.agent
        .post(`/api/stores/${storeAId}/invitations`)
        .set("X-CSRF-Token", ownerA.csrfToken)
        .send({ email: member.email, role: member.role });
      expect(inv.status).toBe(201);

      await member.user.agent
        .post(`/api/stores/invitations/${inv.body.invitation.id}/accept`)
        .set("X-CSRF-Token", member.user.csrfToken);
      await member.user.agent
        .post("/api/stores/active")
        .set("X-CSRF-Token", member.user.csrfToken)
        .send({ storeId: storeAId });
    }

    // Produto + stock inicial + cliente
    const prodRes = await ownerA.agent
      .post(`/api/stores/${storeAId}/catalog/products`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({
        name: "Arroz Agulha 25kg",
        status: "active",
        initialVariant: {
          label: "Saco 25kg",
          sku: "ARR-25",
          unit: "saco",
          priceAoa: 24500,
          isActive: true,
        },
      });
    expect(prodRes.status).toBe(201);
    const variantId = prodRes.body.initialVariant.id as string;

    const moveRes = await ownerA.agent
      .post(`/api/stores/${storeAId}/inventory/movements`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({
        variantId,
        movementType: "inbound",
        quantityDelta: 15,
        reason: "Stock inicial",
        confirmed: true,
      });
    expect(moveRes.status).toBe(201);

    const custRes = await staffA.agent
      .post(`/api/stores/${storeAId}/customers`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        displayName: "Cliente Joana",
        phoneE164: "+244923444555",
      });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.customer.id as string;

    // Staff cria conversa simulada e envia turno do cliente
    const createConvRes = await staffA.agent
      .post(`/api/stores/${storeAId}/conversations`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        customerId,
        channel: "simulator",
      });
    expect(createConvRes.status).toBe(201);
    const convId = createConvRes.body.conversation.id as string;

    const msgRes = await staffA.agent
      .post(`/api/stores/${storeAId}/conversations/${convId}/messages`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        content: "Quero encomendar 2 Arroz Agulha 25kg",
        senderMode: "customer",
      });
    expect(msgRes.status).toBe(200);
    expect(msgRes.body.conversation.status).toBe("awaiting_confirmation");
    expect(msgRes.body.conversation.pendingAction.kind).toBe(
      "create_pending_order",
    );

    // Staff confirma proposta -> encomenda nasce 'pending' (D-013)
    const confirmOrderRes = await staffA.agent
      .post(`/api/stores/${storeAId}/conversations/${convId}/confirm`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({ confirm: true });
    expect(confirmOrderRes.status).toBe(200);

    const ordersRes = await staffA.agent.get(`/api/stores/${storeAId}/orders`);
    expect(ordersRes.status).toBe(200);
    expect(ordersRes.body.orders).toHaveLength(1);
    const orderCode = ordersRes.body.orders[0].orderCode as string;
    expect(ordersRes.body.orders[0].status).toBe("pending");

    // Viewer: pode ler conversas e fazer consulta central read-only, mas NÃO pode enviar mensagens nem ler quotas de IA
    const viewerList = await viewerA.agent.get(
      `/api/stores/${storeAId}/conversations`,
    );
    expect(viewerList.status).toBe(200);

    const viewerCentralRead = await viewerA.agent
      .post(`/api/stores/${storeAId}/conversations/central-query`)
      .set("X-CSRF-Token", viewerA.csrfToken)
      .send({ content: "Qual o preço do Arroz Agulha 25kg?" });
    expect(viewerCentralRead.status).toBe(200);
    expect(viewerCentralRead.body.reply).toContain("24");

    const viewerCentralBlockedMutation = await viewerA.agent
      .post(`/api/stores/${storeAId}/conversations/central-query`)
      .set("X-CSRF-Token", viewerA.csrfToken)
      .send({ content: `Aprovar ${orderCode}` });
    expect(viewerCentralBlockedMutation.status).toBe(200);
    expect(viewerCentralBlockedMutation.body.reply).toMatch(/apenas leitura/i);

    const viewerReply = await viewerA.agent
      .post(`/api/stores/${storeAId}/conversations/${convId}/messages`)
      .set("X-CSRF-Token", viewerA.csrfToken)
      .send({ content: "Olá", senderMode: "customer" });
    expect(viewerReply.status).toBe(403);

    const viewerUsage = await viewerA.agent.get(
      `/api/stores/${storeAId}/ai-usage`,
    );
    expect(viewerUsage.status).toBe(403);

    // Staff: bloqueado em /ai-usage e não consegue aprovar encomenda via número central
    const staffUsage = await staffA.agent.get(
      `/api/stores/${storeAId}/ai-usage`,
    );
    expect(staffUsage.status).toBe(403);

    const staffCentralConv = await staffA.agent
      .post(`/api/stores/${storeAId}/conversations`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({ channel: "central_whatsapp" });
    expect(staffCentralConv.status).toBe(201);
    const centralConvId = staffCentralConv.body.conversation.id as string;

    const staffApproveAttempt = await staffA.agent
      .post(`/api/stores/${storeAId}/conversations/${centralConvId}/messages`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        content: `Aprovar ${orderCode}`,
        senderMode: "central_command",
      });
    expect(staffApproveAttempt.status).toBe(200);
    expect(staffApproveAttempt.body.conversation.pendingAction).toBeNull();
    expect(
      staffApproveAttempt.body.conversation.messages.at(-1).content,
    ).toMatch(/Permissão insuficiente/i);

    // Manager: aprova a encomenda via canal central + confirmação humana explícita
    const managerProposeApprove = await managerA.agent
      .post(`/api/stores/${storeAId}/conversations/${centralConvId}/messages`)
      .set("X-CSRF-Token", managerA.csrfToken)
      .send({
        content: `Aprovar ${orderCode}`,
        senderMode: "central_command",
      });
    expect(managerProposeApprove.status).toBe(200);
    expect(managerProposeApprove.body.conversation.pendingAction.kind).toBe(
      "order_decision",
    );

    const managerConfirmApprove = await managerA.agent
      .post(`/api/stores/${storeAId}/conversations/${centralConvId}/confirm`)
      .set("X-CSRF-Token", managerA.csrfToken)
      .send({ confirm: true });
    expect(managerConfirmApprove.status).toBe(200);

    const ordersAfterApprove = await managerA.agent.get(
      `/api/stores/${storeAId}/orders`,
    );
    expect(ordersAfterApprove.body.orders[0].status).toBe("approved");

    // Manager lê uso de IA e Owner atualiza quotas
    const managerUsage = await managerA.agent.get(
      `/api/stores/${storeAId}/ai-usage`,
    );
    expect(managerUsage.status).toBe(200);
    expect(managerUsage.body.quotas).toHaveLength(2);
    expect(managerUsage.body.recentLogs.length).toBeGreaterThanOrEqual(1);

    const quotaUpdate = await ownerA.agent
      .put(`/api/stores/${storeAId}/ai-usage/quotas`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({
        metric: "ai_requests_daily",
        softLimit: 100,
        hardLimit: 120,
      });
    expect(quotaUpdate.status).toBe(200);
    expect(quotaUpdate.body.quota.hardLimit).toBe(120);

    // Cross-tenant: Owner B não acede a conversas nem consumo de IA da Loja A
    const crossList = await ownerB.agent.get(
      `/api/stores/${storeAId}/conversations`,
    );
    expect(crossList.status).toBe(403);

    const crossUsage = await ownerB.agent.get(
      `/api/stores/${storeAId}/ai-usage`,
    );
    expect(crossUsage.status).toBe(403);
  });
});
