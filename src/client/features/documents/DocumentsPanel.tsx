import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSearch,
  FileText,
  History,
  Lock,
  RefreshCw,
  ScanText,
  Upload,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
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
  apiClient,
  type CommercialHistoryEntryDto,
  type CommercialHistoryEntryType,
  type DocumentExtractionDto,
  type DocumentSummaryDto,
  type OrderDto,
  type StoreSummaryDto,
} from "@/src/client/lib/api-client.ts";
import {
  CURRENCY_SYMBOL,
  DOCUMENT_TYPES,
  type DocumentStatus,
  type DocumentType,
} from "@/src/shared/constants.ts";

interface DocumentsPanelProps {
  store: StoreSummaryDto;
  canUploadDocuments: boolean;
  canReadFinancialDocs: boolean;
  canReviewDocuments: boolean;
  canReadOrders: boolean;
  canReadAudit: boolean;
}

const DOC_TYPE_LABELS: Record<DocumentType, string> = {
  invoice: "Fatura",
  receipt: "Recibo",
  purchase_note: "Nota de compra",
  payment_proof: "Comprovativo de pagamento",
  other: "Outro",
};

const DOC_STATUS_LABELS: Record<DocumentStatus, string> = {
  uploaded: "Carregado",
  extracted: "OCR extraído",
  pending_review: "Requer revisão",
  approved: "Aprovado",
  rejected: "Rejeitado",
};

const DOC_STATUS_TEXT_CLASSES: Record<DocumentStatus, string> = {
  uploaded: "text-muted-foreground font-medium",
  extracted: "text-primary font-medium",
  pending_review: "text-amber-700 dark:text-amber-400 font-medium",
  approved: "text-emerald-700 dark:text-emerald-400 font-medium",
  rejected: "text-destructive font-medium",
};

const HISTORY_TYPE_LABELS: Record<CommercialHistoryEntryType, string> = {
  order: "Encomenda",
  inventory: "Inventário",
  document: "Documento",
  audit: "Auditoria",
};

function formatAoa(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) {
    return "—";
  }
  return `${new Intl.NumberFormat("pt-AO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} ${CURRENCY_SYMBOL}`;
}

function formatDateTime(iso: string, timezone: string): string {
  try {
    return new Intl.DateTimeFormat("pt-PT", {
      timeZone: timezone,
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function DocumentsPanel({
  store,
  canUploadDocuments,
  canReadFinancialDocs,
  canReviewDocuments,
  canReadOrders,
  canReadAudit,
}: DocumentsPanelProps) {
  const [documents, setDocuments] = useState<DocumentSummaryDto[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [selectedDocDetail, setSelectedDocDetail] = useState<{
    document: DocumentSummaryDto;
    extractions: DocumentExtractionDto[];
  } | null>(null);
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [historyEntries, setHistoryEntries] = useState<
    CommercialHistoryEntryDto[]
  >([]);

  const [loadingDocs, setLoadingDocs] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);

  // Formulário de upload
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadDocType, setUploadDocType] = useState<DocumentType>("invoice");
  const [uploadOrderId, setUploadOrderId] = useState("");

  // Hints opcionais para OCR
  const [hintIssuer, setHintIssuer] = useState("");
  const [hintRef, setHintRef] = useState("");
  const [hintTotal, setHintTotal] = useState("");

  // Formulário de revisão humana D-014
  const [reviewOrderId, setReviewOrderId] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  // Filtros do histórico comercial
  const [historyType, setHistoryType] = useState<
    "all" | CommercialHistoryEntryType
  >("all");
  const [historySearch, setHistorySearch] = useState("");

  const loadDocumentsAndOrders = useCallback(async () => {
    setErrorMessage(null);
    if (canReadFinancialDocs) {
      setLoadingDocs(true);
      try {
        const res = await apiClient.listDocuments(store.id);
        setDocuments(res.documents);
        setSelectedDocId((prev) =>
          prev && res.documents.some((d) => d.id === prev)
            ? prev
            : (res.documents[0]?.id ?? null),
        );
      } catch (err) {
        setErrorMessage(
          err instanceof ApiClientError
            ? err.message
            : "Erro ao carregar documentos privados.",
        );
      } finally {
        setLoadingDocs(false);
      }
    } else {
      setDocuments([]);
      setSelectedDocId(null);
      setSelectedDocDetail(null);
    }

    if (canReadOrders && canReadFinancialDocs) {
      try {
        const ordRes = await apiClient.listOrders(store.id);
        setOrders(ordRes.orders);
      } catch {
        setOrders([]);
      }
    } else {
      setOrders([]);
    }
  }, [canReadFinancialDocs, canReadOrders, store.id]);

  const loadSelectedDocDetail = useCallback(async () => {
    if (!canReadFinancialDocs || !selectedDocId) {
      setSelectedDocDetail(null);
      return;
    }
    try {
      const detail = await apiClient.getDocumentDetail(store.id, selectedDocId);
      setSelectedDocDetail(detail);
      setReviewOrderId(detail.document.relatedOrderId ?? "");
      setReviewNote(detail.document.reviewNote ?? "");
    } catch {
      setSelectedDocDetail(null);
    }
  }, [canReadFinancialDocs, selectedDocId, store.id]);

  const loadCommercialHistory = useCallback(async () => {
    if (!canReadOrders && !canReadFinancialDocs) {
      setHistoryEntries([]);
      return;
    }
    setLoadingHistory(true);
    try {
      const res = await apiClient.getCommercialHistory(store.id, {
        type: historyType,
        search: historySearch.trim() || undefined,
        limit: 50,
      });
      setHistoryEntries(res.entries);
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao carregar histórico comercial.",
      );
    } finally {
      setLoadingHistory(false);
    }
  }, [
    canReadFinancialDocs,
    canReadOrders,
    historySearch,
    historyType,
    store.id,
  ]);

  useEffect(() => {
    void loadDocumentsAndOrders();
  }, [loadDocumentsAndOrders]);

  useEffect(() => {
    void loadSelectedDocDetail();
  }, [loadSelectedDocDetail]);

  useEffect(() => {
    void loadCommercialHistory();
  }, [loadCommercialHistory]);

  async function handleUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) {
      setErrorMessage("Selecione um ficheiro PDF, PNG, JPEG ou WEBP.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const buffer = await selectedFile.arrayBuffer();
      const contentBase64 = arrayBufferToBase64(buffer);
      const res = await apiClient.uploadDocument(store.id, {
        originalFilename: selectedFile.name,
        mimeType: selectedFile.type || "application/octet-stream",
        docType: uploadDocType,
        relatedOrderId:
          canReadFinancialDocs && uploadOrderId ? uploadOrderId : null,
        contentBase64,
      });
      setSelectedFile(null);
      setUploadOrderId("");
      setFeedbackMessage(
        `Documento "${res.document.originalFilename}" enviado com segurança para o arquivo privado.`,
      );
      if (canReadFinancialDocs) {
        setSelectedDocId(res.document.id);
      }
      await loadDocumentsAndOrders();
      await loadCommercialHistory();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Falha no envio do documento.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExtractOcr(documentId: string) {
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const parsedHintTotal = hintTotal.trim()
        ? Number(hintTotal.trim().replace(",", "."))
        : undefined;
      const res = await apiClient.extractDocumentOcr(store.id, documentId, {
        hintIssuer: hintIssuer.trim() || undefined,
        hintReferenceNumber: hintRef.trim() || undefined,
        hintTotalAoa:
          parsedHintTotal !== undefined && Number.isFinite(parsedHintTotal)
            ? parsedHintTotal
            : undefined,
      });
      setSelectedDocDetail({
        document: res.document,
        extractions: [
          res.extraction,
          ...(selectedDocDetail?.extractions.filter(
            (e) => e.id !== res.extraction.id,
          ) ?? []),
        ],
      });
      setFeedbackMessage(
        res.extraction.arithmeticValid &&
          res.extraction.duplicateSignals.length === 0
          ? "Extração OCR concluída. Aguardando validação humana."
          : "Extração OCR concluída com alertas aritméticos ou de duplicação — revisão manual obrigatória.",
      );
      await loadDocumentsAndOrders();
      await loadCommercialHistory();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError ? err.message : "Erro ao executar OCR.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReview(decision: "approved" | "rejected") {
    if (!selectedDocDetail) return;
    setSubmitting(true);
    setErrorMessage(null);
    setFeedbackMessage(null);
    try {
      const res = await apiClient.reviewDocument(
        store.id,
        selectedDocDetail.document.id,
        {
          decision,
          note: reviewNote.trim() || undefined,
          relatedOrderId: reviewOrderId || null,
        },
      );
      setFeedbackMessage(
        decision === "approved"
          ? res.orderPaymentUpdatedToPendingReview
            ? "Documento aprovado e encomenda associada sinalizada para revisão de pagamento (não confirmado automaticamente)."
            : "Documento aprovado para registo comercial (D-014)."
          : "Documento rejeitado na revisão humana.",
      );
      await loadDocumentsAndOrders();
      await loadSelectedDocDetail();
      await loadCommercialHistory();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao registar revisão humana.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownload(documentId: string, filename: string) {
    setErrorMessage(null);
    try {
      const { url } = await apiClient.createDocumentSignedUrl(
        store.id,
        documentId,
        60,
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.rel = "noopener noreferrer";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : "Erro ao emitir URL assinado para descarga.",
      );
    }
  }

  const activeDoc = selectedDocDetail?.document ?? null;
  const activeExtraction =
    selectedDocDetail?.extractions[0] ?? activeDoc?.latestExtraction ?? null;

  return (
    <div className="space-y-6">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      )}

      {feedbackMessage && (
        <output className="block rounded-md border border-border bg-accent px-4 py-3 text-sm text-accent-foreground">
          {feedbackMessage}
        </output>
      )}

      {canUploadDocuments && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Upload className="size-4 text-primary" aria-hidden="true" />
              Envio Seguro de Documentos — {store.name}
            </CardTitle>
            <CardDescription>
              Envie faturas, recibos, notas de compra ou comprovativos (PDF,
              PNG, JPEG ou WEBP até 10 MB). A leitura financeira e revisão são
              restritas a Owner/Manager.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleUpload}
              className="grid gap-4 md:grid-cols-[1.5fr_1fr_1fr_auto] md:items-end"
            >
              <div className="space-y-1.5">
                <Label htmlFor="doc-file-input">Ficheiro privado</Label>
                <Input
                  id="doc-file-input"
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="doc-type-select">Tipo documental</Label>
                <select
                  id="doc-type-select"
                  value={uploadDocType}
                  onChange={(e) =>
                    setUploadDocType(e.target.value as DocumentType)
                  }
                  className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                >
                  {DOCUMENT_TYPES.map((typeOption) => (
                    <option key={typeOption} value={typeOption}>
                      {DOC_TYPE_LABELS[typeOption]}
                    </option>
                  ))}
                </select>
              </div>

              {canReadFinancialDocs ? (
                <div className="space-y-1.5">
                  <Label htmlFor="doc-order-select">
                    Encomenda associada (opcional)
                  </Label>
                  <select
                    id="doc-order-select"
                    value={uploadOrderId}
                    onChange={(e) => setUploadOrderId(e.target.value)}
                    className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                  >
                    <option value="">Sem encomenda associada</option>
                    {orders.map((ord) => (
                      <option key={ord.id} value={ord.id}>
                        {ord.orderCode} · {formatAoa(ord.totalAoa)}
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                  Modo envio isolado (D-022)
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting || !selectedFile}
                className="whitespace-nowrap shrink-0"
              >
                <Upload className="size-4" aria-hidden="true" />
                Enviar documento
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {canReadFinancialDocs && (
        <div className="grid gap-6 lg:grid-cols-[1.05fr_1.35fr]">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <FileText
                      className="size-4 text-primary"
                      aria-hidden="true"
                    />
                    Arquivo Documental Privado
                  </CardTitle>
                  <CardDescription>
                    Acesso restrito a Owner/Manager com URLs assinados de curta
                    duração.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadDocumentsAndOrders()}
                  disabled={loadingDocs}
                  className="whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Atualizar
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {loadingDocs ? (
                <p className="text-sm text-muted-foreground">
                  A carregar documentos...
                </p>
              ) : documents.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum documento enviado nesta loja.
                </p>
              ) : (
                documents.map((doc) => {
                  const isSelected = doc.id === selectedDocId;
                  const docTypeLabel =
                    DOC_TYPE_LABELS[doc.docType as DocumentType] ?? doc.docType;
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => setSelectedDocId(doc.id)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        isSelected
                          ? "border-primary bg-accent/60"
                          : "border-border hover:bg-muted/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-sm font-medium">
                          {doc.originalFilename}
                        </p>
                        <span
                          className={`text-xs whitespace-nowrap shrink-0 ${DOC_STATUS_TEXT_CLASSES[doc.status]}`}
                        >
                          {DOC_STATUS_LABELS[doc.status]}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {docTypeLabel} · {formatBytes(doc.sizeBytes)} ·{" "}
                        {formatDateTime(doc.createdAt, store.timezone)}
                      </p>
                      {doc.latestExtraction && (
                        <p className="mt-1 text-xs text-foreground tabular-nums">
                          Total OCR:{" "}
                          {formatAoa(
                            doc.latestExtraction.extractedData.totalAoa,
                          )}
                          {!doc.latestExtraction.arithmeticValid &&
                            " · Divergência aritmética"}
                          {doc.latestExtraction.duplicateSignals.length > 0 &&
                            " · Possível duplicado"}
                        </p>
                      )}
                      {!doc.latestExtraction && doc.duplicateOfDocumentId && (
                        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                          Hash idêntico a outro documento da loja
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileSearch
                  className="size-4 text-primary"
                  aria-hidden="true"
                />
                Extração OCR & Revisão Humana (D-014)
              </CardTitle>
              <CardDescription>
                Validação aritmética, deteção de duplicados e aprovação manual
                obrigatória.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {!activeDoc ? (
                <p className="text-sm text-muted-foreground">
                  Selecione um documento à esquerda para inspecionar ou extrair
                  dados.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {activeDoc.originalFilename}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Estado: {DOC_STATUS_LABELS[activeDoc.status]} · SHA-256:{" "}
                        {activeDoc.sha256Hash.slice(0, 12)}…
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void handleDownload(
                          activeDoc.id,
                          activeDoc.originalFilename,
                        )
                      }
                      className="whitespace-nowrap shrink-0"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      Descarregar (60s)
                    </Button>
                  </div>

                  {canReviewDocuments && (
                    <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium text-foreground">
                          Pipeline OCR determinístico (MockOCRProvider · 0 €)
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          disabled={submitting}
                          onClick={() => void handleExtractOcr(activeDoc.id)}
                          className="whitespace-nowrap shrink-0"
                        >
                          <ScanText className="size-3.5" aria-hidden="true" />
                          {activeExtraction ? "Re-executar OCR" : "Extrair OCR"}
                        </Button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Input
                          type="text"
                          value={hintIssuer}
                          onChange={(e) => setHintIssuer(e.target.value)}
                          placeholder="Emitente (opcional)"
                        />
                        <Input
                          type="text"
                          value={hintRef}
                          onChange={(e) => setHintRef(e.target.value)}
                          placeholder="Referência (opcional)"
                        />
                        <Input
                          type="text"
                          inputMode="decimal"
                          value={hintTotal}
                          onChange={(e) => setHintTotal(e.target.value)}
                          placeholder="Total AOA (opcional)"
                        />
                      </div>
                    </div>
                  )}

                  {activeExtraction && (
                    <div className="space-y-3">
                      {!activeExtraction.arithmeticValid && (
                        <div
                          role="alert"
                          className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300"
                        >
                          <p className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle
                              className="size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            Divergência aritmética detetada
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {activeExtraction.arithmeticWarnings.map((w) => (
                              <li key={w}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activeExtraction.duplicateSignals.length > 0 && (
                        <div
                          role="alert"
                          className="space-y-1 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                        >
                          <p className="flex items-center gap-1.5 font-semibold">
                            <AlertTriangle
                              className="size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            Sinal de duplicação detetado
                          </p>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {activeExtraction.duplicateSignals.map((sig) => (
                              <li key={`${sig.kind}-${sig.matchedDocumentId}`}>
                                {sig.message}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div className="grid gap-3 text-xs sm:grid-cols-2">
                        <div>
                          <span className="text-muted-foreground">
                            Emitente:
                          </span>{" "}
                          <span className="font-medium">
                            {activeExtraction.extractedData.issuerName ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">NIF:</span>{" "}
                          <span className="font-medium tabular-nums">
                            {activeExtraction.extractedData.issuerTaxId ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">
                            Referência:
                          </span>{" "}
                          <span className="font-medium tabular-nums">
                            {activeExtraction.extractedData.referenceNumber ??
                              "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">Data:</span>{" "}
                          <span className="font-medium tabular-nums">
                            {activeExtraction.extractedData.documentDate ?? "—"}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">
                            Subtotal / IVA:
                          </span>{" "}
                          <span className="font-medium tabular-nums">
                            {formatAoa(
                              activeExtraction.extractedData.subtotalAoa,
                            )}{" "}
                            / {formatAoa(activeExtraction.extractedData.taxAoa)}
                          </span>
                        </div>
                        <div>
                          <span className="text-muted-foreground">
                            Total extraído:
                          </span>{" "}
                          <span className="font-semibold tabular-nums">
                            {formatAoa(activeExtraction.extractedData.totalAoa)}
                          </span>
                        </div>
                      </div>

                      {activeExtraction.extractedData.items.length > 0 && (
                        <div className="overflow-x-auto rounded-md border border-border">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                              <tr>
                                <th className="px-2.5 py-1.5 font-medium">
                                  Descrição
                                </th>
                                <th className="px-2.5 py-1.5 font-medium text-right">
                                  Qtd
                                </th>
                                <th className="px-2.5 py-1.5 font-medium text-right">
                                  Unitário
                                </th>
                                <th className="px-2.5 py-1.5 font-medium text-right">
                                  Total linha
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-border tabular-nums">
                              {activeExtraction.extractedData.items.map(
                                (item) => (
                                  <tr
                                    key={`${item.description}-${item.quantity}-${item.unitPriceAoa}-${item.lineTotalAoa}`}
                                  >
                                    <td className="px-2.5 py-1.5">
                                      {item.description}
                                    </td>
                                    <td className="px-2.5 py-1.5 text-right">
                                      {item.quantity}
                                    </td>
                                    <td className="px-2.5 py-1.5 text-right">
                                      {formatAoa(item.unitPriceAoa)}
                                    </td>
                                    <td className="px-2.5 py-1.5 text-right">
                                      {formatAoa(item.lineTotalAoa)}
                                    </td>
                                  </tr>
                                ),
                              )}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {canReviewDocuments && (
                    <div className="space-y-3 border-t border-border pt-4">
                      <p className="text-xs text-muted-foreground">
                        Decisão humana (D-014): aprovar apenas regista o
                        documento e, em comprovativos associados a encomendas
                        por pagar, coloca o pagamento em revisão pendente —
                        nunca confirma pagamentos nem altera stock
                        automaticamente.
                      </p>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="review-order-select">
                            Associar a encomenda
                          </Label>
                          <select
                            id="review-order-select"
                            value={reviewOrderId}
                            onChange={(e) => setReviewOrderId(e.target.value)}
                            className="h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                          >
                            <option value="">Sem associação</option>
                            {orders.map((ord) => (
                              <option key={ord.id} value={ord.id}>
                                {ord.orderCode} · {formatAoa(ord.totalAoa)} (
                                {ord.paymentStatus})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="review-note-input">
                            Nota da revisão (obrigatória ao rejeitar)
                          </Label>
                          <Input
                            id="review-note-input"
                            type="text"
                            value={reviewNote}
                            onChange={(e) => setReviewNote(e.target.value)}
                            placeholder="Ex.: Fatura conferida com entrega"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={submitting}
                          onClick={() => void handleReview("approved")}
                          className="whitespace-nowrap shrink-0"
                        >
                          <CheckCircle2
                            className="size-3.5"
                            aria-hidden="true"
                          />
                          Aprovar registo
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={submitting}
                          onClick={() => void handleReview("rejected")}
                          className="whitespace-nowrap shrink-0"
                        >
                          <XCircle className="size-3.5" aria-hidden="true" />
                          Rejeitar documento
                        </Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {(canReadOrders || canReadFinancialDocs) && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <History className="size-4 text-primary" aria-hidden="true" />
                  Histórico Comercial Unificado
                </CardTitle>
                <CardDescription>
                  Linha temporal de encomendas, movimentos de stock
                  {canReadFinancialDocs ? ", documentos financeiros" : ""}
                  {canReadAudit ? " e auditoria" : ""}.
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filtrar tipo de histórico"
                  value={historyType}
                  onChange={(e) =>
                    setHistoryType(
                      e.target.value as "all" | CommercialHistoryEntryType,
                    )
                  }
                  className="h-9 rounded-md border border-border bg-background px-3 text-sm"
                >
                  <option value="all">Todos os eventos</option>
                  <option value="order">Encomendas</option>
                  <option value="inventory">Inventário</option>
                  {canReadFinancialDocs && (
                    <option value="document">Documentos</option>
                  )}
                  {canReadAudit && <option value="audit">Auditoria</option>}
                </select>
                <Input
                  type="search"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Pesquisar código ou título..."
                  className="w-56"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void loadCommercialHistory()}
                  disabled={loadingHistory}
                  className="whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Atualizar
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loadingHistory ? (
              <p className="text-sm text-muted-foreground">
                A carregar histórico comercial...
              </p>
            ) : historyEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum registo comercial encontrado para os filtros aplicados.
              </p>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border">
                {historyEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-medium">
                        <span className="text-xs text-muted-foreground mr-2">
                          {HISTORY_TYPE_LABELS[entry.entryType]} ·
                        </span>
                        {entry.title}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {entry.subtitle}
                      </p>
                    </div>
                    <div className="text-right text-xs tabular-nums shrink-0">
                      {entry.amountAoa !== null && (
                        <p className="font-semibold text-foreground">
                          {formatAoa(entry.amountAoa)}
                        </p>
                      )}
                      <p className="text-muted-foreground">
                        {entry.status} ·{" "}
                        {formatDateTime(entry.occurredAt, store.timezone)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
