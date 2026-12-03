import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { createPersistentAppContainer } from "../../src/server/container.ts";

describe("Integração PGlite + RLS: Documentos, OCR, Duplicados e D-022 (Fase 7)", () => {
  let tmpStorageDir: string;
  let container: Awaited<ReturnType<typeof createPersistentAppContainer>>;
  let app: ReturnType<typeof createApiApp>;

  beforeAll(async () => {
    tmpStorageDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "edvania-phase7-rls-"),
    );
    const env = parseServerEnv({
      NODE_ENV: "test",
      DB_DRIVER: "pglite",
      PGLITE_DATA_DIR: ":memory:",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: tmpStorageDir,
      STORAGE_SIGNED_URL_SECRET: "phase7-rls-signing-secret-32chars!",
    });
    container = await createPersistentAppContainer(env);
    app = createApiApp(env, undefined, container);
  });

  afterAll(async () => {
    await container.close();
    fs.rmSync(tmpStorageDir, { recursive: true, force: true });
  });

  it("persiste extrações OCR e revisões em PGlite com RLS ativo, deteção de duplicados e bloqueio cross-tenant", async () => {
    const ownerA = request.agent(app);
    const staffA = request.agent(app);
    const ownerB = request.agent(app);

    const regA = await ownerA.post("/api/auth/register").send({
      email: "p7.rls.ownera@edvania.test",
      displayName: "Owner RLS A",
      password: "PasswordRlsA123!",
    });
    const csrfA = regA.body.csrfToken as string;
    const userAId = regA.body.user.id as string;

    const storeARes = await ownerA
      .post("/api/stores")
      .set("X-CSRF-Token", csrfA)
      .send({ name: "Loja RLS Docs A", timezone: "Africa/Luanda" });
    const storeAId = storeARes.body.store.id as string;

    const regStaff = await staffA.post("/api/auth/register").send({
      email: "p7.rls.staffa@edvania.test",
      displayName: "Staff RLS A",
      password: "PasswordRlsStaff123!",
    });
    const csrfStaff = regStaff.body.csrfToken as string;
    const staffAId = regStaff.body.user.id as string;

    await ownerA
      .post(`/api/stores/${storeAId}/invitations`)
      .set("X-CSRF-Token", csrfA)
      .send({ email: "p7.rls.staffa@edvania.test", role: "staff" });

    const pending = await staffA.get("/api/stores/invitations/pending");
    await staffA
      .post(`/api/stores/invitations/${pending.body.invitations[0].id}/accept`)
      .set("X-CSRF-Token", csrfStaff)
      .send({});
    await staffA
      .post("/api/auth/active-store")
      .set("X-CSRF-Token", csrfStaff)
      .send({ storeId: storeAId });

    const regB = await ownerB.post("/api/auth/register").send({
      email: "p7.rls.ownerb@edvania.test",
      displayName: "Owner RLS B",
      password: "PasswordRlsB123!",
    });
    const csrfB = regB.body.csrfToken as string;
    const userBId = regB.body.user.id as string;

    const storeBRes = await ownerB
      .post("/api/stores")
      .set("X-CSRF-Token", csrfB)
      .send({ name: "Loja RLS Docs B", timezone: "Africa/Luanda" });
    const storeBId = storeBRes.body.store.id as string;

    const invoice1Base64 = Buffer.from(
      [
        "%PDF-1.4",
        "ISSUER: Mercearia Central",
        "NIF: 5401112223",
        "REF: FT-2026-010",
        "ITEM: Açúcar 1kg | 4 | 1500 | 6000",
        "SUBTOTAL: 6000",
        "TAX: 0",
        "TOTAL: 6000",
      ].join("\n"),
      "utf8",
    ).toString("base64");

    // Staff envia fatura 1
    const upload1 = await staffA
      .post(`/api/stores/${storeAId}/documents`)
      .set("X-CSRF-Token", csrfStaff)
      .send({
        originalFilename: "fatura-010.pdf",
        mimeType: "application/pdf",
        docType: "invoice",
        contentBase64: invoice1Base64,
      });
    expect(upload1.status).toBe(201);
    const doc1Id = upload1.body.document.id as string;

    // Owner A extrai OCR e aprova
    const ext1 = await ownerA
      .post(`/api/stores/${storeAId}/documents/${doc1Id}/extract`)
      .set("X-CSRF-Token", csrfA)
      .send({});
    expect(ext1.status).toBe(200);
    expect(ext1.body.extraction.arithmeticValid).toBe(true);

    const rev1 = await ownerA
      .post(`/api/stores/${storeAId}/documents/${doc1Id}/review`)
      .set("X-CSRF-Token", csrfA)
      .send({ decision: "approved", note: "Conferido" });
    expect(rev1.status).toBe(200);
    expect(rev1.body.document.status).toBe("approved");

    // Staff envia ficheiro duplicado (mesmos bytes) — Staff não recebe dica de duplicado
    const upload2 = await staffA
      .post(`/api/stores/${storeAId}/documents`)
      .set("X-CSRF-Token", csrfStaff)
      .send({
        originalFilename: "fatura-010-copia.pdf",
        mimeType: "application/pdf",
        docType: "invoice",
        contentBase64: invoice1Base64,
      });
    expect(upload2.status).toBe(201);
    expect(upload2.body.document.duplicateOfDocumentId).toBeNull();
    const doc2Id = upload2.body.document.id as string;

    // Owner A executa OCR no documento 2 e vê sinal de duplicado + status pending_review
    const ext2 = await ownerA
      .post(`/api/stores/${storeAId}/documents/${doc2Id}/extract`)
      .set("X-CSRF-Token", csrfA)
      .send({});
    expect(ext2.status).toBe(200);
    expect(ext2.body.document.status).toBe("pending_review");
    expect(ext2.body.extraction.duplicateSignals).toHaveLength(1);
    expect(ext2.body.extraction.duplicateSignals[0].matchedDocumentId).toBe(
      doc1Id,
    );

    // Owner A rejeita o duplicado
    const rev2 = await ownerA
      .post(`/api/stores/${storeAId}/documents/${doc2Id}/review`)
      .set("X-CSRF-Token", csrfA)
      .send({
        decision: "rejected",
        note: "Documento duplicado da fatura 010",
      });
    expect(rev2.status).toBe(200);
    expect(rev2.body.document.status).toBe("rejected");

    // Owner B não acede a documentos nem extração da Loja A via API nem RLS
    const crossDetail = await ownerB.get(
      `/api/stores/${storeBId}/documents/${doc1Id}`,
    );
    expect(crossDetail.status).toBe(404);

    if (!container.db) {
      throw new Error("DB handle esperado em modo pglite.");
    }

    // Verificação direta em SQL sob FORCE RLS
    await container.db.withAppUser(staffAId, async (tx) => {
      const staffDocs = await tx.query(`SELECT id FROM public.documents`);
      expect(staffDocs.rows).toEqual([]);
      const staffExts = await tx.query(
        `SELECT id FROM public.document_extractions`,
      );
      expect(staffExts.rows).toEqual([]);
    });

    await container.db.withAppUser(userBId, async (tx) => {
      const bDocs = await tx.query(`SELECT id FROM public.documents`);
      expect(bDocs.rows).toEqual([]);
      const bExts = await tx.query(
        `SELECT id FROM public.document_extractions`,
      );
      expect(bExts.rows).toEqual([]);
    });

    await container.db.withAppUser(userAId, async (tx) => {
      const aView = await tx.query<{ id: string; status: string }>(
        `SELECT id, status FROM public.v_store_financial_documents ORDER BY created_at ASC`,
      );
      expect(aView.rows).toHaveLength(2);
      expect(aView.rows.map((r) => r.status)).toEqual(["approved", "rejected"]);
    });
  });
});
