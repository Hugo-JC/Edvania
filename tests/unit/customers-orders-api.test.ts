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
    password: "OrdersPassword123!",
  });
  expect(res.status).toBe(201);
  return { agent, csrfToken: res.body.csrfToken as string };
}

describe("Clientes, encomendas, snapshots, reservas e matriz D-022 (API)", () => {
  it("aplica ciclo completo de clientes e encomendas, snapshot de preço, idempotência, D-022 e isolamento", async () => {
    const env = parseServerEnv({ NODE_ENV: "test" });
    const container = createAppContainer();
    const app = createApiApp(env, undefined, container);

    const ownerA = await registerAndLogin(
      app,
      "owner.orders.a@edvania.test",
      "Owner Loja A",
    );
    const staffA = await registerAndLogin(
      app,
      "staff.orders.a@edvania.test",
      "Staff Loja A",
    );
    const viewerA = await registerAndLogin(
      app,
      "viewer.orders.a@edvania.test",
      "Viewer Loja A",
    );
    const ownerB = await registerAndLogin(
      app,
      "owner.orders.b@edvania.test",
      "Owner Loja B",
    );

    // Owner A cria Loja A; Owner B cria Loja B
    const storeARes = await ownerA.agent
      .post("/api/stores")
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ name: "Mercearia Ordens A", timezone: "Africa/Luanda" });
    expect(storeARes.status).toBe(201);
    const storeAId = storeARes.body.store.id as string;

    const storeBRes = await ownerB.agent
      .post("/api/stores")
      .set("X-CSRF-Token", ownerB.csrfToken)
      .send({ name: "Mercearia Ordens B", timezone: "Africa/Luanda" });
    expect(storeBRes.status).toBe(201);
    const storeBId = storeBRes.body.store.id as string;

    // Convida Staff e Viewer para Loja A
    const invStaff = await ownerA.agent
      .post(`/api/stores/${storeAId}/invitations`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ email: "staff.orders.a@edvania.test", role: "staff" });
    expect(invStaff.status).toBe(201);

    const invViewer = await ownerA.agent
      .post(`/api/stores/${storeAId}/invitations`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ email: "viewer.orders.a@edvania.test", role: "viewer" });
    expect(invViewer.status).toBe(201);

    await staffA.agent
      .post(`/api/stores/invitations/${invStaff.body.invitation.id}/accept`)
      .set("X-CSRF-Token", staffA.csrfToken);
    await staffA.agent
      .post("/api/stores/active")
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({ storeId: storeAId });

    await viewerA.agent
      .post(`/api/stores/invitations/${invViewer.body.invitation.id}/accept`)
      .set("X-CSRF-Token", viewerA.csrfToken);
    await viewerA.agent
      .post("/api/stores/active")
      .set("X-CSRF-Token", viewerA.csrfToken)
      .send({ storeId: storeAId });

    // Produto com variante em unidade discreta (un) e entrada de 10 unidades
    const prodRes = await ownerA.agent
      .post(`/api/stores/${storeAId}/catalog/products`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({
        name: "Sumo Natural 1L",
        status: "active",
        initialVariant: {
          label: "Garrafa 1L",
          sku: "SUMO-1L",
          unit: "un",
          priceAoa: 1500,
          isActive: true,
        },
      });
    expect(prodRes.status).toBe(201);
    const variantId = prodRes.body.initialVariant.id as string;

    const inboundRes = await ownerA.agent
      .post(`/api/stores/${storeAId}/inventory/movements`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({
        variantId,
        movementType: "inbound",
        quantityDelta: 10,
        reason: "Stock inicial",
        confirmed: true,
      });
    expect(inboundRes.status).toBe(201);

    // Staff cria cliente sintético e valida duplicado de telefone
    const custRes = await staffA.agent
      .post(`/api/stores/${storeAId}/customers`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        displayName: "Cliente Sintético A",
        phoneE164: "+244900111222",
        notes: "Cliente habitual",
      });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.customer.id as string;

    const dupPhone = await staffA.agent
      .post(`/api/stores/${storeAId}/customers`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        displayName: "Duplicado",
        phoneE164: "+244900111222",
      });
    expect(dupPhone.status).toBe(409);
    expect(dupPhone.body.error.code).toBe("DUPLICATE_CUSTOMER_PHONE");

    // Staff não pode eliminar cliente (apenas Owner)
    const staffDelCust = await staffA.agent
      .delete(`/api/stores/${storeAId}/customers/${customerId}`)
      .set("X-CSRF-Token", staffA.csrfToken);
    expect(staffDelCust.status).toBe(403);

    // Viewer não pode criar cliente nem encomenda
    const viewerCreateCust = await viewerA.agent
      .post(`/api/stores/${storeAId}/customers`)
      .set("X-CSRF-Token", viewerA.csrfToken)
      .send({ displayName: "Viewer Fail" });
    expect(viewerCreateCust.status).toBe(403);

    const viewerCreateOrder = await viewerA.agent
      .post(`/api/stores/${storeAId}/orders`)
      .set("X-CSRF-Token", viewerA.csrfToken)
      .send({ items: [{ variantId, quantity: 1 }] });
    expect(viewerCreateOrder.status).toBe(403);

    // Quantidade fracionária rejeitada para unidade discreta ("un")
    const decimalOrder = await staffA.agent
      .post(`/api/stores/${storeAId}/orders`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({ items: [{ variantId, quantity: 1.5 }] });
    expect(decimalOrder.status).toBe(400);

    // Staff cria encomenda pending com idempotencyKey (nasce pending e sem reservar ainda)
    const idemKey = "order-idem-key-0001";
    const orderCreate = await staffA.agent
      .post(`/api/stores/${storeAId}/orders`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        customerId,
        items: [{ variantId, quantity: 4 }],
        notes: "Pedido pelo balcão",
        idempotencyKey: idemKey,
      });
    expect(orderCreate.status).toBe(201);
    expect(orderCreate.body.order.status).toBe("pending");
    expect(orderCreate.body.order.totalAoa).toBe(6000);
    expect(orderCreate.body.order.items[0].unitPriceSnapshotAoa).toBe(1500);
    const orderId = orderCreate.body.order.id as string;

    // Replay idempotente devolve 200 sem duplicar
    const orderReplay = await staffA.agent
      .post(`/api/stores/${storeAId}/orders`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        customerId,
        items: [{ variantId, quantity: 4 }],
        idempotencyKey: idemKey,
      });
    expect(orderReplay.status).toBe(200);
    expect(orderReplay.body.idempotentReplay).toBe(true);
    expect(orderReplay.body.order.id).toBe(orderId);

    // Conflito de idempotência com outro payload
    const orderConflict = await staffA.agent
      .post(`/api/stores/${storeAId}/orders`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({
        customerId,
        items: [{ variantId, quantity: 2 }],
        idempotencyKey: idemKey,
      });
    expect(orderConflict.status).toBe(409);

    // Preço sobe no catálogo para 2000 AOA — encomenda existente mantém snapshot 1500 AOA / 6000 AOA
    const priceChange = await ownerA.agent
      .patch(`/api/stores/${storeAId}/catalog/variants/${variantId}`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ priceAoa: 2000 });
    expect(priceChange.status).toBe(200);

    // Staff NÃO pode aprovar, rejeitar, completar ou cancelar encomendas (D-022)
    expect(
      (
        await staffA.agent
          .post(`/api/stores/${storeAId}/orders/${orderId}/approve`)
          .set("X-CSRF-Token", staffA.csrfToken)
      ).status,
    ).toBe(403);
    expect(
      (
        await staffA.agent
          .post(`/api/stores/${storeAId}/orders/${orderId}/reject`)
          .set("X-CSRF-Token", staffA.csrfToken)
          .send({ reason: "Tentativa indevida" })
      ).status,
    ).toBe(403);

    // Isolamento cross-tenant: Owner B não vê nem aprova dados da Loja A
    expect(
      (await ownerB.agent.get(`/api/stores/${storeAId}/customers`)).status,
    ).toBe(403);
    expect(
      (
        await ownerB.agent
          .post(`/api/stores/${storeAId}/orders/${orderId}/approve`)
          .set("X-CSRF-Token", ownerB.csrfToken)
      ).status,
    ).toBe(403);
    expect(
      (await ownerB.agent.get(`/api/stores/${storeBId}/orders`)).body.orders,
    ).toEqual([]);

    // Owner A não pode concluir encomenda ainda pending
    const invalidComplete = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${orderId}/complete`)
      .set("X-CSRF-Token", ownerA.csrfToken);
    expect(invalidComplete.status).toBe(409);
    expect(invalidComplete.body.error.code).toBe("INVALID_ORDER_TRANSITION");

    // Owner A aprova encomenda -> reserva 4 unidades (onHand=10, reserved=4, available=6)
    const approveRes = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${orderId}/approve`)
      .set("X-CSRF-Token", ownerA.csrfToken);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.order.status).toBe("approved");
    expect(approveRes.body.order.totalAoa).toBe(6000);
    expect(approveRes.body.order.items[0].unitPriceSnapshotAoa).toBe(1500);

    let balAfterApprove = await ownerA.agent.get(
      `/api/stores/${storeAId}/inventory`,
    );
    expect(balAfterApprove.body.balances[0].quantityOnHand).toBe(10);
    expect(balAfterApprove.body.balances[0].quantityReserved).toBe(4);
    expect(balAfterApprove.body.balances[0].availableQuantity).toBe(6);

    // Encomenda que pede 8 unidades nasce como pending com stockWarnings (disponível é 6), mas falha ao aprovar
    const bigOrderRes = await staffA.agent
      .post(`/api/stores/${storeAId}/orders`)
      .set("X-CSRF-Token", staffA.csrfToken)
      .send({ items: [{ variantId, quantity: 8 }] });
    expect(bigOrderRes.status).toBe(201);
    expect(bigOrderRes.body.stockWarnings).toHaveLength(1);
    const bigOrderId = bigOrderRes.body.order.id as string;

    const failApproveBig = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${bigOrderId}/approve`)
      .set("X-CSRF-Token", ownerA.csrfToken);
    expect(failApproveBig.status).toBe(409);
    expect(failApproveBig.body.error.code).toBe("INSUFFICIENT_AVAILABLE_STOCK");

    // Owner rejeita a encomenda grande com motivo obrigatório
    const rejectBig = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${bigOrderId}/reject`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ reason: "Stock insuficiente no armazém" });
    expect(rejectBig.status).toBe(200);
    expect(rejectBig.body.order.status).toBe("rejected");

    // Transição após estado final falha
    const reApproveRejected = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${bigOrderId}/approve`)
      .set("X-CSRF-Token", ownerA.csrfToken);
    expect(reApproveRejected.status).toBe(409);

    // Owner conclui a primeira venda -> onHand=6, reserved=0 e movimento 'sale' no ledger
    const completeRes = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${orderId}/complete`)
      .set("X-CSRF-Token", ownerA.csrfToken);
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.order.status).toBe("completed");

    balAfterApprove = await ownerA.agent.get(
      `/api/stores/${storeAId}/inventory`,
    );
    expect(balAfterApprove.body.balances[0].quantityOnHand).toBe(6);
    expect(balAfterApprove.body.balances[0].quantityReserved).toBe(0);

    const movRes = await ownerA.agent.get(
      `/api/stores/${storeAId}/inventory/movements`,
    );
    const saleMov = movRes.body.movements.find(
      (m: { movementType: string }) => m.movementType === "sale",
    );
    expect(saleMov).toBeDefined();
    expect(saleMov.previousBalance).toBe(10);
    expect(saleMov.quantityDelta).toBe(-4);
    expect(saleMov.newBalance).toBe(6);
    expect(saleMov.referenceType).toBe("order");
    expect(saleMov.referenceId).toBe(orderId);

    // Cria outra encomenda de 3 un, aprova e cancela -> liberta reserva
    const order3 = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ items: [{ variantId, quantity: 3 }] });
    const order3Id = order3.body.order.id as string;

    await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${order3Id}/approve`)
      .set("X-CSRF-Token", ownerA.csrfToken);
    expect(
      (await ownerA.agent.get(`/api/stores/${storeAId}/inventory`)).body
        .balances[0].quantityReserved,
    ).toBe(3);

    const cancel3 = await ownerA.agent
      .post(`/api/stores/${storeAId}/orders/${order3Id}/cancel`)
      .set("X-CSRF-Token", ownerA.csrfToken)
      .send({ reason: "Cliente desistiu da recolha" });
    expect(cancel3.status).toBe(200);
    expect(cancel3.body.order.status).toBe("cancelled");

    const balAfterCancel = await ownerA.agent.get(
      `/api/stores/${storeAId}/inventory`,
    );
    expect(balAfterCancel.body.balances[0].quantityReserved).toBe(0);
    expect(balAfterCancel.body.balances[0].quantityOnHand).toBe(6);

    // Owner consegue eliminar cliente sintético
    const ownerDelCust = await ownerA.agent
      .delete(`/api/stores/${storeAId}/customers/${customerId}`)
      .set("X-CSRF-Token", ownerA.csrfToken);
    expect(ownerDelCust.status).toBe(200);
  });
});
