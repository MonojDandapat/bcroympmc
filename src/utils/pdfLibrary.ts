import { auth, isOwnerEmail, isVerifiedOwnerUser, OWNER_ADMIN_EMAIL } from '../firebase';
import type { ProcessorType } from '../types/cpu';

export { OWNER_ADMIN_EMAIL, isOwnerEmail, isVerifiedOwnerUser };

export type PdfProcessorTag = 'all' | ProcessorType;

export interface ReferencePdfRecord {
  id: string;
  name: string;
  size: number;
  processorTag: PdfProcessorTag;
  addedAt: number;
  url?: string;
  chunkCount?: number;
  ownerUid?: string;
  data?: ArrayBuffer;
}

export const MAX_PDF_BYTES = 10 * 1024 * 1024; // 10 MB per PDF
export const PDF_CHUNK_BYTES = 500 * 1024; // 500 KB raw -> ~667 KB Base64 (< 750 KB rule cap)
export const MAX_PDF_CHUNKS = 25;

const pdfBytesCache = new Map<string, ArrayBuffer>();

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function inferProcessorTag(filename: string): PdfProcessorTag {
  if (/8085/i.test(filename) && !/8086/i.test(filename)) return '8085';
  if (/8086/i.test(filename) && !/8085/i.test(filename)) return '8086';
  return 'all';
}

export function isAuthorizedUploader(
  user: { email?: string | null; emailVerified?: boolean } | null | undefined
): boolean {
  return Boolean(user && user.emailVerified === true && isOwnerEmail(user.email));
}

export function validatePdfFile(file: {
  name: string;
  type?: string;
  size: number;
}): { ok: true } | { ok: false; error: string } {
  const trimmedName = file.name.trim();
  const isPdfExt = /\.pdf$/i.test(trimmedName);
  if (!isPdfExt) {
    return { ok: false, error: `"${file.name}" is not a PDF file.` };
  }
  if (trimmedName.length < 5 || trimmedName.length > 180) {
    return {
      ok: false,
      error: `"${file.name}" filename must be between 5 and 180 characters.`,
    };
  }
  if (file.size <= 0) {
    return { ok: false, error: `"${file.name}" is empty.` };
  }
  if (file.size > MAX_PDF_BYTES) {
    return {
      ok: false,
      error: `"${file.name}" exceeds the ${formatFileSize(MAX_PDF_BYTES)} size limit.`,
    };
  }
  return { ok: true };
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(base64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function splitBytesIntoBase64Chunks(
  buffer: ArrayBuffer,
  chunkSize = PDF_CHUNK_BYTES
): string[] {
  const view = new Uint8Array(buffer);
  if (view.byteLength <= 0 || view.byteLength > MAX_PDF_BYTES) {
    throw new Error(`PDF size must be between 1 byte and ${formatFileSize(MAX_PDF_BYTES)}.`);
  }
  const chunks: string[] = [];
  for (let offset = 0; offset < view.byteLength; offset += chunkSize) {
    const slice = view.subarray(offset, Math.min(offset + chunkSize, view.byteLength));
    chunks.push(uint8ArrayToBase64(slice));
  }
  if (chunks.length > MAX_PDF_CHUNKS) {
    throw new Error(`PDF exceeds maximum ${MAX_PDF_CHUNKS} storage chunks.`);
  }
  return chunks;
}

export function reassembleBase64Chunks(chunks: string[], expectedSize?: number): ArrayBuffer {
  const decodedParts = chunks.map((chunk) => base64ToUint8Array(chunk));
  const totalBytes = decodedParts.reduce((sum, part) => sum + part.byteLength, 0);
  if (typeof expectedSize === 'number' && expectedSize > 0 && totalBytes !== expectedSize) {
    throw new Error(
      `PDF data size mismatch (expected ${expectedSize} bytes, received ${totalBytes} bytes).`
    );
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const part of decodedParts) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return merged.buffer;
}

async function readApiResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `Request failed (${response.status}).`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Keep the status message if the server did not return JSON.
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

async function ownerHeaders(): Promise<HeadersInit> {
  if (!isVerifiedOwnerUser(auth.currentUser)) {
    throw new Error('Only the verified site owner can manage study PDFs.');
  }
  const token = await auth.currentUser!.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export async function loadReferencePdfsFromStorage(): Promise<ReferencePdfRecord[]> {
  const response = await fetch(
    import.meta.env.PROD ? '/reference-pdfs/index.json' : '/api/reference-pdfs',
    { cache: import.meta.env.PROD ? 'no-cache' : 'default' }
  );
  return readApiResponse<ReferencePdfRecord[]>(response);
}

export async function loadPdfBinaryFromStorage(pdf: ReferencePdfRecord): Promise<ArrayBuffer> {
  const cached = pdf.data ?? pdfBytesCache.get(pdf.id);
  if (cached) {
    return cached;
  }

  const response = await fetch(
    pdf.url ?? `/api/reference-pdfs/${encodeURIComponent(pdf.id)}/file`
  );
  if (!response.ok) {
    let message = `Could not load "${pdf.name}" (${response.status}).`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Keep the filename and status message if the server did not return JSON.
    }
    throw new Error(message);
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength !== pdf.size) {
    throw new Error(`PDF data size mismatch for "${pdf.name}".`);
  }
  pdfBytesCache.set(pdf.id, buffer);
  return buffer;
}

export async function uploadReferencePdfToStorage(params: {
  name: string;
  size: number;
  processorTag: PdfProcessorTag;
  addedAt: number;
  data: ArrayBuffer;
}): Promise<ReferencePdfRecord> {
  const trimmedName = params.name.trim();
  const headers = new Headers(await ownerHeaders());
  headers.set('Content-Type', 'application/pdf');
  headers.set('X-PDF-Name', encodeURIComponent(trimmedName));
  headers.set('X-PDF-Processor', params.processorTag);

  const response = await fetch('/api/reference-pdfs', {
    method: 'POST',
    headers,
    body: params.data,
  });
  const saved = await readApiResponse<ReferencePdfRecord>(response);
  pdfBytesCache.set(saved.id, params.data);
  return { ...saved, data: params.data };
}

export async function updateReferencePdfTagInStorage(
  id: string,
  processorTag: PdfProcessorTag
): Promise<void> {
  const headers = new Headers(await ownerHeaders());
  headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/reference-pdfs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ processorTag }),
  });
  await readApiResponse<{ ok: true }>(response);
}

export async function deleteReferencePdfFromStorage(id: string): Promise<void> {
  const response = await fetch(`/api/reference-pdfs/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: await ownerHeaders(),
  });
  await readApiResponse<{ ok: true }>(response);
  pdfBytesCache.delete(id);
}
