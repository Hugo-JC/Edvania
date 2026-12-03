import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { createAppContainer } from "../../src/server/container.ts";

describe("API HTTP de Lojas, Catálogo e Inventário Ledger", () => {
  const testEnv = parseServerEnv({ NODE_ENV: "test" });

  async function registerAndLogin(
    app: ReturnType<typeof createApiApp>,
    email: string,
    displayName: string,
  ) {
    const agent = request.agent(app);
    const res = await agent.post("/api/auth/register").send({
      email,
      displayName,
      password: "StrongPassword123!",
    });
    expect(res.status).toBe(201);
    return {
      agent,
      csrf: res.body.csrfToken as string,
      userId: res.body.user.id as string,
    };
  }

  it("gere configurações comerciais da loja, catálogo, variantes, ledger e confirmação humana com matriz D-022", async () => {
    const invitations: { id: string; email: string; token: string }[] = [];
    const container = createAppContainer({
      onInvitationCreated(inv) {
        invitations.push({
          id: inv.invitationId,
          email: inv.email,
          token: inv.token,
        });
      },
    });
    const app = createApiApp(testEnv, undefined, container);

    const owner = await registerAndLogin(
      app,
      "owner.cat@edvania.test",
      "Owner Catálogo",
    );
    const staff = await registerAndLogin(
      app,
      "staff.cat@edvania.test",
      "Staff Catálogo",
    );
    const outsider = await registerAndLogin(
      app,
      "outsider.cat@edvania.test",
      "Outro Comerciante",
    );

    const storeRes = await owner.agent
      .post("/api/stores")
      .set("X-CSRF-Token", owner.csrf)
      .send({ name: "Mercearia Catálogo (Teste)", timezone: "Africa/Luanda" });
    expect(storeRes.status).toBe(201);
    const storeId = storeRes.body.store.id as string;

    // Owner atualiza configurações comerciais da loja
    const patchSettingsRes = await owner.agent
      .patch(`/api/stores/${storeId}`)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        settings: {
          contactPhone: "+244 923 111 222",
          defaultLowStockThreshold: 4,
          sensitiveInboundThreshold: 20,
          requireConfirmationForOutbound: true,
        },
      });
    expect(patchSettingsRes.status).toBe(200);
    expect(patchSettingsRes.body.store.settings.sensitiveInboundThreshold).toBe(
      20,
    );

    // Convida Staff para a loja
    const invRes = await owner.agent
      .post(`/api/stores/${storeId}/invitations`)
      .set("X-CSRF-Token", owner.csrf)
      .send({ email: "staff.cat@edvania.test", role: "staff" });
    expect(invRes.status).toBe(201);
    await staff.agent
      .post(`/api/stores/invitations/${invRes.body.invitation.id}/accept`)
      .set("X-CSRF-Token", staff.csrf);

    // Staff não altera catálogo nem configurações
    const staffCatDeny = await staff.agent
      .post(`/api/stores/${storeId}/catalog/categories`)
      .set("X-CSRF-Token", staff.csrf)
      .send({ name: "Bebidas" });
    expect(staffCatDeny.status).toBe(403);

    // Owner cria categoria, produto e variante inicial
    const catRes = await owner.agent
      .post(`/api/stores/${storeId}/catalog/categories`)
      .set("X-CSRF-Token", owner.csrf)
      .send({ name: "Cereais" });
    expect(catRes.status).toBe(201);
    const categoryId = catRes.body.category.id as string;

    const prodRes = await owner.agent
      .post(`/api/stores/${storeId}/catalog/products`)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        categoryId,
        name: "Arroz Agulha (Teste)",
        description: "Produto sintético de teste",
        status: "active",
        initialVariant: {
          label: "Saco 25kg",
          sku: "ARR-25KG",
          barcode: "560000000001",
          unit: "saco",
          priceAoa: 24500,
          lowStockThreshold: 3,
          isActive: true,
        },
      });
    expect(prodRes.status).toBe(201);
    const productId = prodRes.body.product.id as string;
    const variantId = prodRes.body.initialVariant.id as string;

    // SKU duplicado na mesma loja falha com 409
    const dupSkuRes = await owner.agent
      .post(`/api/stores/${storeId}/catalog/products/${productId}/variants`)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        label: "Saco 50kg",
        sku: "ARR-25KG",
        unit: "saco",
        priceAoa: 48000,
        isActive: true,
      });
    expect(dupSkuRes.status).toBe(409);
    expect(dupSkuRes.body.error.code).toBe("DUPLICATE_SKU");

    // Staff não pode registar quantidade decimal numa unidade inteira (saco)
    const badDecimalRes = await staff.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        variantId,
        movementType: "inbound",
        quantityDelta: 1.5,
        reason: "Tentativa decimal",
        confirmed: false,
      });
    expect(badDecimalRes.status).toBe(400);

    // Staff faz entrada operacional abaixo do limiar sensível (10 < 20)
    const inboundRes = await staff.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        variantId,
        movementType: "inbound",
        quantityDelta: 10,
        reason: "Entrega sintética de teste",
        confirmed: false,
        idempotencyKey: "inbound-test-key-001",
      });
    expect(inboundRes.status).toBe(201);
    expect(inboundRes.body.movement.previousBalance).toBe(0);
    expect(inboundRes.body.movement.newBalance).toBe(10);

    // Repetição idempotente não duplica stock
    const replayRes = await staff.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        variantId,
        movementType: "inbound",
        quantityDelta: 10,
        reason: "Entrega sintética de teste",
        confirmed: false,
        idempotencyKey: "inbound-test-key-001",
      });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.idempotentReplay).toBe(true);
    expect(replayRes.body.balance.quantityOnHand).toBe(10);

    // Entrada sensível (25 >= 20) sem confirmação devolve 409 CONFIRMATION_REQUIRED + preview
    const sensitiveNoConfirm = await owner.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        variantId,
        movementType: "inbound",
        quantityDelta: 25,
        reason: "Reforço grande",
        confirmed: false,
      });
    expect(sensitiveNoConfirm.status).toBe(409);
    expect(sensitiveNoConfirm.body.error.code).toBe("CONFIRMATION_REQUIRED");
    expect(sensitiveNoConfirm.body.preview.projectedNewBalance).toBe(35);

    // Saída sem confirmação devolve 409; com confirmação executa (10 -> 7)
    const outboundNoConfirm = await staff.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        variantId,
        movementType: "outbound",
        quantityDelta: -3,
        reason: "Saída de balcão",
        confirmed: false,
      });
    expect(outboundNoConfirm.status).toBe(409);

    const outboundConfirm = await staff.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        variantId,
        movementType: "outbound",
        quantityDelta: -3,
        reason: "Saída de balcão",
        expectedPreviousBalance: 10,
        confirmed: true,
      });
    expect(outboundConfirm.status).toBe(201);
    expect(outboundConfirm.body.movement.previousBalance).toBe(10);
    expect(outboundConfirm.body.movement.newBalance).toBe(7);

    // Saldo esperado desatualizado gera STALE_BALANCE_CONFLICT
    const staleRes = await staff.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        variantId,
        movementType: "outbound",
        quantityDelta: -1,
        reason: "Com saldo antigo",
        expectedPreviousBalance: 10,
        confirmed: true,
      });
    expect(staleRes.status).toBe(409);
    expect(staleRes.body.error.code).toBe("STALE_BALANCE_CONFLICT");

    // Staff não pode fazer ajuste nem correção
    const staffAdjDeny = await staff.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", staff.csrf)
      .send({
        variantId,
        movementType: "adjustment",
        quantityDelta: -1,
        reason: "Ajuste indevido",
        confirmed: true,
      });
    expect(staffAdjDeny.status).toBe(403);

    // Owner cria correção compensatória sem apagar histórico
    const originalMovementId = outboundConfirm.body.movement.id as string;
    const correctionRes = await owner.agent
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", owner.csrf)
      .send({
        variantId,
        movementType: "correction",
        quantityDelta: 3,
        reason: "Anular saída registada por engano",
        referenceMovementId: originalMovementId,
        confirmed: true,
      });
    expect(correctionRes.status).toBe(201);
    expect(correctionRes.body.movement.newBalance).toBe(10);
    expect(correctionRes.body.movement.referenceMovementId).toBe(
      originalMovementId,
    );

    const ledgerRes = await owner.agent.get(
      `/api/stores/${storeId}/inventory/movements`,
    );
    expect(ledgerRes.status).toBe(200);
    expect(ledgerRes.body.movements).toHaveLength(3);

    // Utilizador de outra loja não acede ao catálogo nem ao stock
    const crossRead = await outsider.agent.get(
      `/api/stores/${storeId}/inventory`,
    );
    expect(crossRead.status).toBe(403);
  });
});
