import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApiApp } from "../../src/server/app.ts";
import { parseServerEnv } from "../../src/server/config/env.ts";
import { createPersistentAppContainer } from "../../src/server/container.ts";
import { LocalPrivateObjectStorage } from "../../src/server/modules/storage/service.ts";

// Cabeçalhos válidos reais para magic bytes
const VALID_PDF_BASE64 = Buffer.from(
  "%PDF-1.4\n%Edvania-Test\n",
  "utf8",
).toString("base64");
const VALID_PNG_BASE64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]).toString("base64");
const SPOOFED_HTML_AS_PDF_BASE64 = Buffer.from(
  "<html><script>alert(1)</script></html>",
  "utf8",
).toString("base64");

describe("Storage privado por loja, validação binária e isolamento cross-tenant", () => {
  let tempStorageDir: string;
  let container: Awaited<ReturnType<typeof createPersistentAppContainer>>;
  let app: ReturnType<typeof createApiApp>;

  beforeAll(async () => {
    tempStorageDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "edvania-storage-test-"),
    );
    const env = parseServerEnv({
      NODE_ENV: "test",
      DB_DRIVER: "pglite",
      PGLITE_DATA_DIR: ":memory:",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: tempStorageDir,
      STORAGE_SIGNED_URL_SECRET: "test-signing-secret-with-min-32-chars",
    });
    container = await createPersistentAppContainer(env);
    app = createApiApp(env, undefined, container);
  });

  afterAll(async () => {
    await container.close();
    fs.rmSync(tempStorageDir, { recursive: true, force: true });
  });

  it("valida magic bytes, bloqueia path traversal, isola ficheiros entre Loja A e Loja B e aplica D-022", async () => {
    const ownerA = request.agent(app);
    const staffA = request.agent(app);
    const ownerB = request.agent(app);

    const regA = await ownerA.post("/api/auth/register").send({
      email: "storage.owner.a@edvania.test",
      displayName: "Owner Storage A",
      password: "PasswordStorageA123!",
    });
    const csrfA = regA.body.csrfToken as string;

    const storeARes = await ownerA
      .post("/api/stores")
      .set("X-CSRF-Token", csrfA)
      .send({ name: "Loja Storage A", timezone: "Africa/Luanda" });
    const storeAId = storeARes.body.store.id as string;

    // Registar Staff A e convidá-lo
    const regStaff = await staffA.post("/api/auth/register").send({
      email: "storage.staff.a@edvania.test",
      displayName: "Staff Storage A",
      password: "PasswordStaffA123!",
    });
    const csrfStaff = regStaff.body.csrfToken as string;

    await ownerA
      .post(`/api/stores/${storeAId}/invitations`)
      .set("X-CSRF-Token", csrfA)
      .send({ email: "storage.staff.a@edvania.test", role: "staff" });

    const pendingStaff = await staffA.get("/api/stores/invitations/pending");
    await staffA
      .post(
        `/api/stores/invitations/${pendingStaff.body.invitations[0].id}/accept`,
      )
      .set("X-CSRF-Token", csrfStaff)
      .send({});

    // Registar Owner B com Loja B
    const regB = await ownerB.post("/api/auth/register").send({
      email: "storage.owner.b@edvania.test",
      displayName: "Owner Storage B",
      password: "PasswordStorageB123!",
    });
    const csrfB = regB.body.csrfToken as string;
    const storeBRes = await ownerB
      .post("/api/stores")
      .set("X-CSRF-Token", csrfB)
      .send({ name: "Loja Storage B", timezone: "Africa/Luanda" });
    const storeBId = storeBRes.body.store.id as string;

    // 1. Rejeita PDF falso (magic bytes HTML)
    const spoofRes = await staffA
      .post(`/api/stores/${storeAId}/documents`)
      .set("X-CSRF-Token", csrfStaff)
      .send({
        originalFilename: "fatura.pdf",
        mimeType: "application/pdf",
        docType: "invoice",
        contentBase64: SPOOFED_HTML_AS_PDF_BASE64,
      });
    expect(spoofRes.status).toBe(400);
    expect(spoofRes.body.error.code).toBe("FILE_SIGNATURE_MISMATCH");

    // 2. Staff A faz upload válido (PNG) mesmo tentando path traversal no nome original
    const staffUpload = await staffA
      .post(`/api/stores/${storeAId}/documents`)
      .set("X-CSRF-Token", csrfStaff)
      .send({
        originalFilename: "../../etc/comprovativo.png",
        mimeType: "image/png",
        docType: "payment_proof",
        contentBase64: VALID_PNG_BASE64,
      });
    expect(staffUpload.status).toBe(201);
    const docId = staffUpload.body.document.id as string;
    expect(staffUpload.body.document.storagePath).toMatch(
      new RegExp(`^stores/${storeAId}/documents/[0-9a-f-]+\\.png$`),
    );

    // 3. Staff A NÃO pode listar nem emitir URL assinado (D-022)
    const staffList = await staffA.get(`/api/stores/${storeAId}/documents`);
    expect(staffList.status).toBe(403);

    const staffSigned = await staffA
      .post(`/api/stores/${storeAId}/documents/${docId}/signed-url`)
      .set("X-CSRF-Token", csrfStaff)
      .send({});
    expect(staffSigned.status).toBe(403);

    // 4. Owner A lista e gera URL assinado e descarrega o conteúdo binário exato
    const ownerList = await ownerA.get(`/api/stores/${storeAId}/documents`);
    expect(ownerList.status).toBe(200);
    expect(ownerList.body.documents).toHaveLength(1);

    const signedRes = await ownerA
      .post(`/api/stores/${storeAId}/documents/${docId}/signed-url`)
      .set("X-CSRF-Token", csrfA)
      .send({ expiresInSeconds: 30 });
    expect(signedRes.status).toBe(200);
    const signedUrl = signedRes.body.url as string;

    const downloadRes = await ownerA.get(signedUrl);
    expect(downloadRes.status).toBe(200);
    expect(Buffer.from(downloadRes.body).toString("base64")).toBe(
      VALID_PNG_BASE64,
    );

    // 5. Owner B NÃO consegue enumerar, gerar URL ou usar token da Loja A na Loja B
    const crossList = await ownerB.get(`/api/stores/${storeAId}/documents`);
    expect(crossList.status).toBe(403);

    const crossSigned = await ownerB
      .post(`/api/stores/${storeBId}/documents/${docId}/signed-url`)
      .set("X-CSRF-Token", csrfB)
      .send({});
    expect(crossSigned.status).toBe(404);

    const tokenParam = new URL(`http://localhost${signedUrl}`).searchParams.get(
      "token",
    );
    const crossTokenDownload = await ownerB.get(
      `/api/stores/${storeBId}/documents/download?token=${encodeURIComponent(tokenParam ?? "")}`,
    );
    expect(crossTokenDownload.status).toBe(403);
    expect(crossTokenDownload.body.error.code).toBe(
      "CROSS_TENANT_STORAGE_DENIED",
    );

    // 6. Owner A faz upload de PDF válido e confirma também path confinement direto no backend
    const pdfUpload = await ownerA
      .post(`/api/stores/${storeAId}/documents`)
      .set("X-CSRF-Token", csrfA)
      .send({
        originalFilename: "fatura.pdf",
        mimeType: "application/pdf",
        docType: "invoice",
        contentBase64: VALID_PDF_BASE64,
      });
    expect(pdfUpload.status).toBe(201);

    const localStorage = new LocalPrivateObjectStorage(
      tempStorageDir,
      "test-signing-secret-with-min-32-chars",
    );
    await expect(
      localStorage.getObject({
        bucket: "store-documents",
        objectKey: "stores/../../etc/passwd",
      }),
    ).rejects.toMatchObject({ code: "PATH_TRAVERSAL_BLOCKED" });
  });
});
