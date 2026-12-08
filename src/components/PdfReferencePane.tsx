import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  FileUp,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatFileSize,
  type PdfProcessorTag,
  type ReferencePdfRecord,
} from '../utils/pdfLibrary';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

interface PdfReferencePaneProps {
  pdfs: ReferencePdfRecord[];
  pdfsLoading: boolean;
  isStaticLibrary: boolean;
  selectedPdfId: string | null;
  onSelectPdf: (id: string | null) => void;
  onLoadPdfBytes: (pdf: ReferencePdfRecord) => Promise<ArrayBuffer>;
  onUploadFiles: (files: FileList | File[]) => Promise<{ addedIds: string[]; errors: string[] }>;
  onDeletePdf: (id: string) => Promise<void>;
  onUpdateTag: (id: string, tag: PdfProcessorTag) => Promise<void>;
  isOwnerAdmin: boolean;
  authReady: boolean;
  authUserEmail: string | null;
  authLoading: boolean;
  authError: string | null;
  onOwnerSignIn: () => Promise<void>;
  onOwnerSignOut: () => Promise<void>;
  initialFilter?: PdfProcessorTag;
}

function formatProcessorLabel(tag: PdfProcessorTag): string {
  if (tag === '8085') return 'Intel 8085';
  if (tag === '8086') return 'Intel 8086';
  return 'General (8085 & 8086)';
}

export const PdfReferencePane: React.FC<PdfReferencePaneProps> = ({
  pdfs,
  pdfsLoading,
  isStaticLibrary,
  selectedPdfId,
  onSelectPdf,
  onLoadPdfBytes,
  onUploadFiles,
  onDeletePdf,
  onUpdateTag,
  isOwnerAdmin,
  authReady,
  authUserEmail,
  authLoading,
  authError,
  onOwnerSignIn,
  onOwnerSignOut,
  initialFilter = 'all',
}) => {
  const canManagePdfs = isOwnerAdmin && !isStaticLibrary;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewerContainerRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [tagFilter, setTagFilter] = useState<PdfProcessorTag>(initialFilter);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [uploadErrors, setUploadErrors] = useState<string[]>([]);

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [zoom, setZoom] = useState(1.1);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [renderingPage, setRenderingPage] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [showTextPane, setShowTextPane] = useState(false);
  const [pageText, setPageText] = useState('');

  const filteredPdfs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return pdfs.filter((pdf) => {
      if (tagFilter !== 'all' && pdf.processorTag !== 'all' && pdf.processorTag !== tagFilter) {
        return false;
      }
      if (!q) return true;
      return pdf.name.toLowerCase().includes(q);
    });
  }, [pdfs, tagFilter, searchQuery]);

  const selectedPdf = useMemo(
    () => pdfs.find((p) => p.id === selectedPdfId) ?? filteredPdfs[0] ?? null,
    [pdfs, selectedPdfId, filteredPdfs]
  );

  useEffect(() => {
    if (!selectedPdfId && filteredPdfs.length > 0) {
      onSelectPdf(filteredPdfs[0].id);
    }
  }, [selectedPdfId, filteredPdfs, onSelectPdf]);

  // Lazy-fetch selected PDF bytes (if not cached) and load into pdf.js
  useEffect(() => {
    let cancelled = false;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

    const load = async () => {
      if (!selectedPdf) {
        setPdfDoc(null);
        setNumPages(0);
        setPageNumber(1);
        setPageInput('1');
        setPageText('');
        setViewerError(null);
        return;
      }

      setLoadingDoc(true);
      setViewerError(null);
      try {
        const buffer = await onLoadPdfBytes(selectedPdf);
        if (cancelled) return;
        const clonedBytes = new Uint8Array(buffer.slice(0));
        loadingTask = pdfjsLib.getDocument({ data: clonedBytes });
        const loadedDoc = await loadingTask.promise;
        if (cancelled) {
          await loadingTask.destroy();
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setPageNumber(1);
        setPageInput('1');
      } catch (err) {
        if (!cancelled) {
          setPdfDoc(null);
          setNumPages(0);
          setViewerError(
            err instanceof Error
              ? `Could not render PDF: ${err.message}`
              : 'Could not render this PDF file.'
          );
        }
      } finally {
        if (!cancelled) {
          setLoadingDoc(false);
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [selectedPdf?.id, onLoadPdfBytes]);

  // Render active page to canvas and extract copyable text
  useEffect(() => {
    let cancelled = false;

    const renderPage = async () => {
      const canvas = canvasRef.current;
      if (!pdfDoc || !canvas || pageNumber < 1 || pageNumber > pdfDoc.numPages) {
        return;
      }

      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation error
        }
        renderTaskRef.current = null;
      }

      setRenderingPage(true);
      setViewerError(null);

      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
        const task = page.render({
          canvasContext: ctx,
          canvas,
          viewport,
          transform,
        });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;

        // Extract plain text for accessibility & quick copying
        try {
          const textContent = await page.getTextContent();
          if (!cancelled) {
            const lines = textContent.items
              .map((item) => ('str' in item ? item.str : ''))
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            setPageText(lines);
          }
        } catch {
          if (!cancelled) setPageText('');
        }
      } catch (err) {
        const isCancel =
          err instanceof Error &&
          (err.name === 'RenderingCancelledException' ||
            err.message.toLowerCase().includes('cancel'));
        if (!cancelled && !isCancel) {
          setViewerError(
            err instanceof Error ? err.message : 'Failed to render PDF page.'
          );
        }
      } finally {
        if (!cancelled) {
          setRenderingPage(false);
        }
      }
    };

    void renderPage();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel();
        } catch {
          // Ignore cancellation error
        }
        renderTaskRef.current = null;
      }
    };
  }, [pdfDoc, pageNumber, zoom]);

  const handleFilesSelected = useCallback(
    async (files: FileList | File[] | null) => {
      if (!canManagePdfs || !files || files.length === 0) return;
      setIsUploading(true);
      setUploadErrors([]);
      try {
        const result = await onUploadFiles(files);
        if (result.errors.length > 0) {
          setUploadErrors(result.errors);
        }
        if (result.addedIds.length > 0) {
          onSelectPdf(result.addedIds[0]);
        }
      } finally {
        setIsUploading(false);
      }
    },
    [canManagePdfs, onUploadFiles, onSelectPdf]
  );

  const handleFitWidth = async () => {
    if (!pdfDoc || !viewerContainerRef.current) return;
    try {
      const page = await pdfDoc.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const availableWidth = Math.max(280, viewerContainerRef.current.clientWidth - 40);
      const nextZoom = Math.min(2.4, Math.max(0.5, availableWidth / baseViewport.width));
      setZoom(Number(nextZoom.toFixed(2)));
    } catch {
      // Ignore fit error
    }
  };

  const handleDownloadPdf = async (pdf: ReferencePdfRecord) => {
    setDownloadingId(pdf.id);
    try {
      const bytes = await onLoadPdfBytes(pdf);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = pdf.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setViewerError(
        err instanceof Error ? err.message : `Failed to download "${pdf.name}".`
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const goToPage = (next: number) => {
    if (numPages <= 0) return;
    const clamped = Math.min(numPages, Math.max(1, next));
    setPageNumber(clamped);
    setPageInput(String(clamped));
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* Hidden multi-file input rendered only for verified owner */}
      {canManagePdfs && (
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          multiple
          aria-label="Upload PDF study files"
          className="hidden"
          onChange={(e) => {
            void handleFilesSelected(e.target.files);
            e.target.value = '';
          }}
        />
      )}

      {/* Top Controls & Role-Gated Access Bar */}
      <div
        onDragOver={
          canManagePdfs
            ? (e) => {
                e.preventDefault();
                setIsDragging(true);
              }
            : undefined
        }
        onDragLeave={canManagePdfs ? () => setIsDragging(false) : undefined}
        onDrop={
          canManagePdfs
            ? (e) => {
                e.preventDefault();
                setIsDragging(false);
                void handleFilesSelected(e.dataTransfer.files);
              }
            : undefined
        }
        className={`flex flex-wrap items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 transition-colors ${
          isDragging && canManagePdfs
            ? 'border-sky-500 bg-sky-50'
            : 'border-slate-200 bg-slate-50/80'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {canManagePdfs ? (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
              >
                {isUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {isUploading ? 'Uploading...' : 'Upload PDF'}
              </button>
              <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                Owner Mode ({authUserEmail})
              </span>
              <button
                type="button"
                onClick={() => void onOwnerSignOut()}
                disabled={authLoading}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <LogOut className="h-3 w-3" aria-hidden="true" />
                Sign Out
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700">
                <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                {isStaticLibrary
                  ? 'Static PDF library — updates require a new deployment'
                  : authUserEmail
                  ? `Read-only (${authUserEmail}) — Owner only uploads`
                  : 'Read-only library — Owner only uploads'}
              </span>
              {authUserEmail ? (
                <button
                  type="button"
                  onClick={() => void onOwnerSignOut()}
                  disabled={authLoading}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <LogOut className="h-3 w-3" aria-hidden="true" />
                  Sign Out
                </button>
              ) : !isStaticLibrary ? (
                <button
                  type="button"
                  onClick={() => void onOwnerSignIn()}
                  disabled={!authReady || authLoading}
                  className="inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {authLoading ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="h-3 w-3" aria-hidden="true" />
                  )}
                  Owner Sign-In
                </button>
              ) : null}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-md border border-slate-200 bg-white p-0.5 text-[11px]">
            {(['all', '8085', '8086'] as const).map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setTagFilter(tag)}
                className={`rounded px-2 py-1 font-semibold cursor-pointer transition-colors ${
                  tagFilter === tag
                    ? 'bg-sky-50 text-sky-700'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tag === 'all' ? 'All' : tag}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter PDFs..."
              aria-label="Filter uploaded PDFs"
              className="w-40 sm:w-48 rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {isStaticLibrary && (
        <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
          To publish more PDFs, add them to <code className="font-mono">public/reference-pdfs</code>,
          then build and deploy the site again.
        </div>
      )}

      {/* Auth / Validation Errors */}
      {(authError || uploadErrors.length > 0) && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          <div className="flex items-start gap-2">
            <XCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" aria-hidden="true" />
            <div className="space-y-0.5">
              {authError && <div>{authError}</div>}
              {uploadErrors.map((err, i) => (
                <div key={i}>{err}</div>
              ))}
            </div>
          </div>
          {uploadErrors.length > 0 && (
            <button
              type="button"
              onClick={() => setUploadErrors([])}
              className="text-[11px] font-semibold text-rose-700 hover:underline cursor-pointer shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Main Split View: Library List + PDF Reader */}
      {pdfsLoading ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-slate-200 bg-slate-50/50 p-8 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-sky-600 mb-2" aria-hidden="true" />
          <p className="text-xs font-medium text-slate-600">Loading study PDFs...</p>
        </div>
      ) : pdfs.length === 0 ? (
        <div
          onDragOver={
            canManagePdfs
              ? (e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }
              : undefined
          }
          onDragLeave={canManagePdfs ? () => setIsDragging(false) : undefined}
          onDrop={
            canManagePdfs
              ? (e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void handleFilesSelected(e.dataTransfer.files);
                }
              : undefined
          }
          className={`flex flex-1 flex-col items-center justify-center rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
            isDragging && canManagePdfs
              ? 'border-sky-500 bg-sky-50/70'
              : 'border-slate-200 bg-slate-50/50'
          }`}
        >
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-sky-100 text-sky-700 mb-3">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-semibold text-slate-900">
            {canManagePdfs ? 'No study PDFs uploaded yet' : 'No study PDFs published yet'}
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-600 leading-relaxed">
            {isStaticLibrary
              ? 'Add PDF files to the project’s public/reference-pdfs folder, then rebuild and redeploy the site to publish them.'
              : canManagePdfs
              ? 'Upload your 8085 or 8086 datasheets, textbook chapters, or lab handouts (up to 10 MB per PDF). Students can read and download them here.'
              : 'Only the site owner can upload study guides. Once published, all 8085/8086 PDFs appear here for viewing and download.'}
          </p>
          {canManagePdfs ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 transition-colors cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              Choose PDF Files
            </button>
          ) : (
            !isStaticLibrary && !authUserEmail && (
              <button
                type="button"
                onClick={() => void onOwnerSignIn()}
                disabled={!authReady || authLoading}
                className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-sky-200 bg-white px-4 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                Owner Sign-In to Upload
              </button>
            )
          )}
        </div>
      ) : (
        <div className="flex flex-1 min-h-0 flex-col md:flex-row gap-3">
          {/* PDF Library List */}
          <div className="flex w-full md:w-64 shrink-0 flex-col rounded-lg border border-slate-200 bg-slate-50/60 overflow-hidden max-h-36 md:max-h-none">
            <div className="border-b border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 flex items-center justify-between">
              <span>Study PDFs ({filteredPdfs.length})</span>
              <span className="text-slate-400 font-normal">
                {canManagePdfs ? 'Owner edit' : 'Read-only'}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {filteredPdfs.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  No PDFs match the current filter.
                </div>
              ) : (
                filteredPdfs.map((pdf) => {
                  const isActive = selectedPdf?.id === pdf.id;
                  return (
                    <div
                      key={pdf.id}
                      className={`rounded-md border p-2.5 transition-colors ${
                        isActive
                          ? 'border-sky-400 bg-white shadow-xs'
                          : 'border-slate-200 bg-white/80 hover:border-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectPdf(pdf.id)}
                        className="flex w-full items-start gap-2 text-left cursor-pointer"
                      >
                        <FileText
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            isActive ? 'text-sky-600' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-slate-900">
                            {pdf.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                            {formatFileSize(pdf.size)} ·{' '}
                            {new Date(pdf.addedAt).toLocaleDateString()}
                          </div>
                        </div>
                      </button>

                      <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-1.5">
                        {canManagePdfs ? (
                          <>
                            <label className="sr-only" htmlFor={`pdf-tag-${pdf.id}`}>
                              Topic tag for {pdf.name}
                            </label>
                            <select
                              id={`pdf-tag-${pdf.id}`}
                              aria-label={`Topic tag for ${pdf.name}`}
                              value={pdf.processorTag}
                              onChange={(e) =>
                                void onUpdateTag(pdf.id, e.target.value as PdfProcessorTag)
                              }
                              className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 cursor-pointer focus:border-sky-600 focus:outline-none"
                            >
                              <option value="all">General (8085 & 8086)</option>
                              <option value="8085">Intel 8085</option>
                              <option value="8086">Intel 8086</option>
                            </select>
                          </>
                        ) : (
                          <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {formatProcessorLabel(pdf.processorTag)}
                          </span>
                        )}

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDownloadPdf(pdf)}
                            disabled={downloadingId === pdf.id}
                            aria-label={`Download ${pdf.name}`}
                            title="Download PDF"
                            className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-sky-700 disabled:opacity-40 cursor-pointer"
                          >
                            {downloadingId === pdf.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                          {canManagePdfs && (
                            <button
                              type="button"
                              onClick={() => void onDeletePdf(pdf.id)}
                              aria-label={`Delete ${pdf.name}`}
                              title="Remove PDF"
                              className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Interactive PDF Viewer */}
          <div className="flex flex-1 min-w-0 min-h-[240px] flex-col rounded-lg border border-slate-200 bg-slate-100 overflow-hidden">
            {!selectedPdf ? (
              <div className="flex flex-1 items-center justify-center p-6 text-xs text-slate-500">
                Select a PDF from the list to start reading.
              </div>
            ) : (
              <>
                {/* Viewer Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2 text-xs shrink-0">
                  <div className="font-semibold text-slate-800 truncate max-w-[200px] sm:max-w-xs">
                    {selectedPdf.name}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => goToPage(pageNumber - 1)}
                      disabled={pageNumber <= 1 || numPages === 0}
                      aria-label="Previous PDF page"
                      className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const parsed = Number.parseInt(pageInput, 10);
                        if (Number.isFinite(parsed)) goToPage(parsed);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-600 tabular-nums"
                    >
                      <span>Page</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="PDF page number"
                        value={pageInput}
                        onChange={(e) => setPageInput(e.target.value)}
                        onBlur={() => {
                          const parsed = Number.parseInt(pageInput, 10);
                          if (Number.isFinite(parsed)) goToPage(parsed);
                          else setPageInput(String(pageNumber));
                        }}
                        className="w-10 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-center font-mono text-[11px] text-slate-900 focus:border-sky-600 focus:outline-none"
                      />
                      <span>of {numPages || 1}</span>
                    </form>

                    <button
                      type="button"
                      onClick={() => goToPage(pageNumber + 1)}
                      disabled={pageNumber >= numPages || numPages === 0}
                      aria-label="Next PDF page"
                      className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    >
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>

                    <div className="h-4 w-px bg-slate-200 mx-0.5" aria-hidden="true" />

                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                      aria-label="Zoom out PDF"
                      className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <span className="min-w-[42px] text-center font-mono text-[11px] text-slate-700 tabular-nums">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.15).toFixed(2))))}
                      aria-label="Zoom in PDF"
                      className="rounded border border-slate-200 bg-white p-1 text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleFitWidth()}
                      className="rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Fit
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowTextPane((v) => !v)}
                      className={`rounded border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
                        showTextPane
                          ? 'border-sky-500 bg-sky-50 text-sky-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Page Text
                    </button>
                  </div>
                </div>

                {/* Page Render Area */}
                <div className="flex flex-1 min-h-0 overflow-hidden">
                  <div
                    ref={viewerContainerRef}
                    className="relative flex-1 overflow-auto p-3 sm:p-4"
                  >
                    {(loadingDoc || renderingPage) && (
                      <div className="mx-auto mb-2 flex w-fit items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] text-slate-600 shadow-xs">
                        <Loader2 className="h-3 w-3 animate-spin text-sky-600" aria-hidden="true" />
                        {loadingDoc ? 'Loading PDF...' : `Rendering page ${pageNumber}...`}
                      </div>
                    )}

                    {viewerError ? (
                      <div
                        role="alert"
                        className="mx-auto my-8 max-w-md rounded-lg border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-800"
                      >
                        {viewerError}
                      </div>
                    ) : (
                      <canvas
                        ref={canvasRef}
                        data-testid="pdf-page-canvas"
                        className="mx-auto block rounded border border-slate-300 bg-white shadow-sm"
                      />
                    )}
                  </div>

                  {showTextPane && (
                    <div className="w-64 shrink-0 border-l border-slate-200 bg-white p-3 overflow-y-auto">
                      <div className="mb-2 text-[11px] font-semibold text-slate-700">
                        Extracted Text — Page {pageNumber}
                      </div>
                      <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-wrap select-text">
                        {pageText || 'No selectable text detected on this page.'}
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
