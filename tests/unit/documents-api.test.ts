import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { createAppContainer } from "../../src/server/container.ts";

describe("API de Documentos, OCR, D-014, D-022 e Histórico Comercial (Fase 7)", () => {
  let tmpStorageDir: string;
  let container: ReturnType<typeof createAppContainer>;
  let app: ReturnType<typeof createApiApp>;

  beforeAll(() => {
    tmpStorageDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "edvania-phase7-api-"),
    );
    const env = parseServerEnv({
      NODE_ENV: "test",
      DB_DRIVER: "memory",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: tmpStorageDir,
      STORAGE_SIGNED_URL_SECRET: "phase7-test-signing-secret-32chars!",
    });
    container = createAppContainer({
      storageLocalDir: tmpStorageDir,
      storageSignedUrlSecret: env.STORAGE_SIGNED_URL_SECRET,
    });
    app = createApiApp(env, undefined, container);
  });

  afterAll(async () => {
    await container.close();
    fs.rmSync(tmpStorageDir, { recursive: true, force: true });
  });

  it("aplica D-022 no upload/histórico, executa OCR com validação e garante D-014 na revisão humana", async () => {
    const owner = request.agent(app);
    const staff = request.agent(app);

    const regOwner = await owner.post("/api/auth/register").send({
      email: "phase7.owner@edvania.test",
      displayName: "Owner Fase 7",
      password: "OwnerPhase7Password123!",
    });
    const csrfOwner = regOwner.body.csrfToken as string;

    const storeRes = await owner
      .post("/api/stores")
      .set("X-CSRF-Token", csrfOwner)
      .send({ name: "Loja Documentos Teste", timezone: "Africa/Luanda" });
    const storeId = storeRes.body.store.id as string;

    // Registar Staff e convidar
    const regStaff = await staff.post("/api/auth/register").send({
      email: "phase7.staff@edvania.test",
      displayName: "Staff Fase 7",
      password: "StaffPhase7Password123!",
    });
    const csrfStaff = regStaff.body.csrfToken as string;

    await owner
      .post(`/api/stores/${storeId}/invitations`)
      .set("X-CSRF-Token", csrfOwner)
      .send({ email: "phase7.staff@edvania.test", role: "staff" });

    const pending = await staff.get("/api/stores/invitations/pending");
    await staff
      .post(`/api/stores/invitations/${pending.body.invitations[0].id}/accept`)
      .set("X-CSRF-Token", csrfStaff)
      .send({});
    await staff
      .post("/api/auth/active-store")
      .set("X-CSRF-Token", csrfStaff)
      .send({ storeId });

    // Criar produto, repor stock inicial e criar encomenda pendente
    const prodRes = await owner
      .post(`/api/stores/${storeId}/catalog/products`)
      .set("X-CSRF-Token", csrfOwner)
      .send({
        name: "Arroz 25kg",
        description: "Saco",
        status: "active",
        initialVariant: {
          label: "Saco 25kg",
          unit: "saco",
          priceAoa: 24500,
          isActive: true,
        },
      });
    const variantId = prodRes.body.initialVariant.id as string;

    await owner
      .post(`/api/stores/${storeId}/inventory/movements`)
      .set("X-CSRF-Token", csrfOwner)
      .send({
        variantId,
        movementType: "inbound",
        quantityDelta: 10,
        reason: "Stock inicial teste",
        confirmed: true,
      });

    const orderRes = await staff
      .post(`/api/stores/${storeId}/orders`)
      .set("X-CSRF-Token", csrfStaff)
      .send({
        items: [{ variantId, quantity: 1 }],
        notes: "Encomenda para comprovar",
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.id as string;

    // Staff faz upload de comprovativo de pagamento (PDF válido com marcadores OCR)
    const proofPdfBase64 = Buffer.from(
      [
        "%PDF-1.4",
        "ISSUER: Banco BAI Teste",
        "REF: TRF-2026-900",
        "SUBTOTAL: 24500",
        "TAX: 0",
        "TOTAL: 24500",
      ].join("\n"),
      "utf8",
    ).toString("base64");

    const uploadProof = await staff
      .post(`/api/stores/${storeId}/documents`)
      .set("X-CSRF-Token", csrfStaff)
      .send({
        originalFilename: "comprovativo-bai.pdf",
        mimeType: "application/pdf",
        docType: "payment_proof",
        contentBase64: proofPdfBase64,
      });
    expect(uploadProof.status).toBe(201);
    const proofId = uploadProof.body.document.id as string;

    // Staff é bloqueado em leitura financeira, extração, revisão e filtro document do histórico (D-022)
    const staffExtract = await staff
      .post(`/api/stores/${storeId}/documents/${proofId}/extract`)
      .set("X-CSRF-Token", csrfStaff)
      .send({});
    expect(staffExtract.status).toBe(403);

    const staffReview = await staff
      .post(`/api/stores/${storeId}/documents/${proofId}/review`)
      .set("X-CSRF-Token", csrfStaff)
      .send({ decision: "approved" });
    expect(staffReview.status).toBe(403);

    const staffHistoryDocFilter = await staff.get(
      `/api/stores/${storeId}/commercial-history?type=document`,
    );
    expect(staffHistoryDocFilter.status).toBe(403);

    const staffHistoryAll = await staff.get(
      `/api/stores/${storeId}/commercial-history?type=all`,
    );
    expect(staffHistoryAll.status).toBe(200);
    expect(
      staffHistoryAll.body.entries.some(
        (e: { entryType: string }) => e.entryType === "document",
      ),
    ).toBe(false);

    // Owner executa OCR: estado passa para 'extracted' (NUNCA 'approved' automaticamente)
    const extractRes = await owner
      .post(`/api/stores/${storeId}/documents/${proofId}/extract`)
      .set("X-CSRF-Token", csrfOwner)
      .send({});
    expect(extractRes.status).toBe(200);
    expect(extractRes.body.document.status).toBe("extracted");
    expect(extractRes.body.extraction.arithmeticValid).toBe(true);
    expect(extractRes.body.extraction.extractedData.totalAoa).toBe(24500);

    // Owner aprova documento associando à encomenda (D-014)
    const reviewRes = await owner
      .post(`/api/stores/${storeId}/documents/${proofId}/review`)
      .set("X-CSRF-Token", csrfOwner)
      .send({
        decision: "approved",
        note: "Comprovativo conferido",
        relatedOrderId: orderId,
      });
    expect(reviewRes.status).toBe(200);
    expect(reviewRes.body.document.status).toBe("approved");
    expect(reviewRes.body.orderPaymentUpdatedToPendingReview).toBe(true);

    // D-014: Stock permanece inalterado (10) e paymentStatus passa no máximo a 'pending_review', NUNCA 'confirmed'
    const invAfter = await owner.get(`/api/stores/${storeId}/inventory`);
    expect(invAfter.body.balances[0].quantityOnHand).toBe(10);

    const ordersAfter = await owner.get(`/api/stores/${storeId}/orders`);
    expect(ordersAfter.body.orders[0].paymentStatus).toBe("pending_review");
    expect(ordersAfter.body.orders[0].status).toBe("pending");

    // Upload de documento com erro aritmético coloca status em 'pending_review'
    const badMathPdfBase64 = Buffer.from(
      [
        "%PDF-1.4",
        "ISSUER: Fornecedor Divergente",
        "REF: FT-2026-BAD",
        "ITEM: Produto X | 2 | 1000 | 2000",
        "SUBTOTAL: 2000",
        "TAX: 0",
        "TOTAL: 9999",
      ].join("\n"),
      "utf8",
    ).toString("base64");

    const badUpload = await owner
      .post(`/api/stores/${storeId}/documents`)
      .set("X-CSRF-Token", csrfOwner)
      .send({
        originalFilename: "fatura-divergente.pdf",
        mimeType: "application/pdf",
        docType: "invoice",
        contentBase64: badMathPdfBase64,
      });
    const badDocId = badUpload.body.document.id as string;

    const badExtract = await owner
      .post(`/api/stores/${storeId}/documents/${badDocId}/extract`)
      .set("X-CSRF-Token", csrfOwner)
      .send({});
    expect(badExtract.status).toBe(200);
    expect(badExtract.body.document.status).toBe("pending_review");
    expect(badExtract.body.extraction.arithmeticValid).toBe(false);

    // Owner consulta histórico comercial unificado vendo encomendas, inventário, documentos e auditoria
    const ownerHistory = await owner.get(
      `/api/stores/${storeId}/commercial-history?type=all`,
    );
    expect(ownerHistory.status).toBe(200);
    const types = new Set(
      ownerHistory.body.entries.map((e: { entryType: string }) => e.entryType),
    );
    expect(types.has("order")).toBe(true);
    expect(types.has("inventory")).toBe(true);
    expect(types.has("document")).toBe(true);
    expect(types.has("audit")).toBe(true);
  });
});
