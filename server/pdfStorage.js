import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import express from 'express';

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const PDF_ID_PATTERN = /^[a-f\d-]{36}$/i;
const OWNER_EMAIL = 'dandapata459@gmail.com';
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'banded-coil-6j1d7';
const STORAGE_DIR = path.resolve(
  process.env.PDF_STORAGE_DIR || path.join(process.cwd(), 'storage', 'reference-pdfs')
);
const GOOGLE_KEYS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let signingKeys = new Map();
let signingKeysExpireAt = 0;

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function validTag(value) {
  return value === 'all' || value === '8085' || value === '8086';
}

function metadataPath(id) {
  return path.join(STORAGE_DIR, `${id}.json`);
}

function pdfPath(id, fileName = `${id}.pdf`) {
  if (path.basename(fileName) !== fileName || !fileName.toLowerCase().endsWith('.pdf')) {
    return null;
  }
  return path.join(STORAGE_DIR, fileName);
}

function publicRecord(record) {
  return {
    id: record.id,
    name: record.name,
    size: record.size,
    processorTag: record.processorTag,
    addedAt: record.addedAt,
  };
}

function importedPdfId(fileName) {
  const hash = createHash('sha256').update(fileName.toLowerCase()).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

async function hasPdfSignature(filePath) {
  const file = await fs.open(filePath, 'r');
  try {
    const header = Buffer.alloc(1024);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    return header.subarray(0, bytesRead).includes(Buffer.from('%PDF-'));
  } finally {
    await file.close();
  }
}

async function writeFileAtomically(filePath, contents) {
  const temporaryPath = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, contents, { flag: 'wx' });
    await fs.rename(temporaryPath, filePath);
  } catch (error) {
    await fs.rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

async function readPdfMetadata(id) {
  if (!PDF_ID_PATTERN.test(id)) return null;
  try {
    const data = JSON.parse(await fs.readFile(metadataPath(id), 'utf8'));
    if (data.id !== id || !validTag(data.processorTag)) return null;
    const fileName = typeof data.fileName === 'string' ? data.fileName : `${id}.pdf`;
    const storedPath = pdfPath(id, fileName);
    if (!storedPath) return null;
    const stat = await fs.stat(storedPath);
    if (!stat.isFile()) return null;
    return {
      id,
      name: String(data.name),
      size: stat.size,
      processorTag: data.processorTag,
      addedAt: Number(data.addedAt),
      fileName,
    };
  } catch {
    return null;
  }
}

async function findPdfRecords() {
  const entries = await fs.readdir(STORAGE_DIR, { withFileTypes: true });
  const metadataEntries = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.json'));
  const records = await Promise.all(
    metadataEntries.map((entry) => readPdfMetadata(entry.name.slice(0, -5)))
  );
  const validRecords = records.filter(Boolean);
  const knownFiles = new Set(validRecords.map((record) => record.fileName.toLowerCase()));

  for (const entry of entries) {
    if (
      !entry.isFile() ||
      !entry.name.toLowerCase().endsWith('.pdf') ||
      entry.name.length < 5 ||
      entry.name.length > 180 ||
      knownFiles.has(entry.name.toLowerCase())
    ) {
      continue;
    }

    const filePath = pdfPath('imported', entry.name);
    if (!filePath) continue;
    const stat = await fs.stat(filePath).catch(() => null);
    if (!stat?.isFile() || stat.size <= 0 || stat.size > MAX_PDF_BYTES) continue;
    if (!(await hasPdfSignature(filePath).catch(() => false))) continue;

    const id = importedPdfId(entry.name);
    const record = {
      id,
      name: entry.name,
      size: stat.size,
      processorTag: /8085/i.test(entry.name) && !/8086/i.test(entry.name)
        ? '8085'
        : /8086/i.test(entry.name) && !/8085/i.test(entry.name)
          ? '8086'
          : 'all',
      addedAt: Math.floor(stat.mtimeMs),
      fileName: entry.name,
    };
    await writeFileAtomically(metadataPath(id), JSON.stringify(record, null, 2));
    validRecords.push(record);
    knownFiles.add(entry.name.toLowerCase());
  }

  return validRecords.sort((a, b) => b.addedAt - a.addedAt);
}

async function loadSigningKeys(forceRefresh = false) {
  if (!forceRefresh && signingKeys.size > 0 && Date.now() < signingKeysExpireAt) {
    return signingKeys;
  }

  const response = await fetch(GOOGLE_KEYS_URL);
  if (!response.ok) throw new Error('Could not check the Google sign-in token.');
  const result = await response.json();
  if (!Array.isArray(result.keys)) throw new Error('Google sign-in keys are unavailable.');

  signingKeys = new Map(result.keys.filter((key) => key.kid).map((key) => [key.kid, key]));
  const maxAge = Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1] || 3600);
  signingKeysExpireAt = Date.now() + maxAge * 1000;
  return signingKeys;
}

async function verifyOwnerToken(token) {
  if (!token || token.length > 12_000) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return false;

    let key = (await loadSigningKeys()).get(header.kid);
    if (!key) key = (await loadSigningKeys(true)).get(header.kid);
    if (!key) return false;

    const now = Math.floor(Date.now() / 1000);
    if (
      claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}` ||
      claims.aud !== FIREBASE_PROJECT_ID ||
      typeof claims.sub !== 'string' ||
      claims.sub.length === 0 ||
      claims.sub.length > 128 ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= now - 30 ||
      !Number.isFinite(claims.iat) ||
      claims.iat > now + 30 ||
      String(claims.email || '').toLowerCase() !== OWNER_EMAIL ||
      claims.email_verified !== true
    ) {
      return false;
    }

    const signedValue = Buffer.from(`${parts[0]}.${parts[1]}`);
    const signature = Buffer.from(parts[2], 'base64url');
    return verify(
      'RSA-SHA256',
      signedValue,
      createPublicKey({ key, format: 'jwk' }),
      signature
    );
  } catch {
    return false;
  }
}

const requireOwner = asyncRoute(async (req, res, next) => {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!(await verifyOwnerToken(token))) {
    res.status(401).json({ error: 'Sign in with the verified site owner account to manage PDFs.' });
    return;
  }
  next();
});

export function createPdfStorageApi() {
  const router = express.Router();

  router.get(
    '/reference-pdfs',
    asyncRoute(async (_req, res) => {
      await fs.mkdir(STORAGE_DIR, { recursive: true });
      const records = await findPdfRecords();
      res.json(records.map(publicRecord));
    })
  );

  router.get(
    '/reference-pdfs/:id/file',
    asyncRoute(async (req, res) => {
      const record = await readPdfMetadata(req.params.id);
      if (!record) {
        res.status(404).json({ error: 'This PDF is no longer available.' });
        return;
      }
      res
        .type('application/pdf')
        .set({
          'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(record.name)}`,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'public, max-age=3600',
        })
        .sendFile(pdfPath(record.id, record.fileName));
    })
  );

  router.post(
    '/reference-pdfs',
    requireOwner,
    express.raw({ type: 'application/pdf', limit: MAX_PDF_BYTES }),
    asyncRoute(async (req, res) => {
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: 'Choose a non-empty PDF file to upload.' });
        return;
      }

      let name;
      try {
        name = decodeURIComponent(req.get('x-pdf-name') || '').trim();
      } catch {
        res.status(400).json({ error: 'The PDF filename is not valid.' });
        return;
      }
      const tag = req.get('x-pdf-processor');
      if (!name.toLowerCase().endsWith('.pdf') || name.length < 5 || name.length > 180) {
        res.status(400).json({ error: 'PDF filenames must be 5 to 180 characters long.' });
        return;
      }
      if (!validTag(tag)) {
        res.status(400).json({ error: 'Choose a valid processor tag for this PDF.' });
        return;
      }
      const signature = req.body.subarray(0, Math.min(req.body.length, 1024));
      if (!signature.includes(Buffer.from('%PDF-'))) {
        res.status(400).json({ error: 'This file does not look like a PDF.' });
        return;
      }

      await fs.mkdir(STORAGE_DIR, { recursive: true });
      const id = randomUUID();
      const record = {
        id,
        name,
        size: req.body.length,
        processorTag: tag,
        addedAt: Date.now(),
        fileName: `${id}.pdf`,
      };
      await writeFileAtomically(pdfPath(id, record.fileName), req.body);
      try {
        await writeFileAtomically(metadataPath(id), JSON.stringify(record, null, 2));
      } catch (error) {
        await fs.rm(pdfPath(id, record.fileName), { force: true }).catch(() => undefined);
        throw error;
      }
      res.status(201).json(publicRecord(record));
    })
  );

  router.patch(
    '/reference-pdfs/:id',
    requireOwner,
    express.json({ limit: '2kb' }),
    asyncRoute(async (req, res) => {
      const record = await readPdfMetadata(req.params.id);
      if (!record) {
        res.status(404).json({ error: 'This PDF is no longer available.' });
        return;
      }
      if (!validTag(req.body?.processorTag)) {
        res.status(400).json({ error: 'Choose a valid processor tag for this PDF.' });
        return;
      }
      await writeFileAtomically(
        metadataPath(record.id),
        JSON.stringify({ ...record, processorTag: req.body.processorTag }, null, 2)
      );
      res.json({ ok: true });
    })
  );

  router.delete(
    '/reference-pdfs/:id',
    requireOwner,
    asyncRoute(async (req, res) => {
      const record = await readPdfMetadata(req.params.id);
      if (!record) {
        res.status(404).json({ error: 'This PDF is no longer available.' });
        return;
      }
      await Promise.all([
        fs.rm(pdfPath(record.id, record.fileName)),
        fs.rm(metadataPath(record.id)),
      ]);
      res.json({ ok: true });
    })
  );

  router.use((error, _req, res, _next) => {
    if (res.headersSent) return;
    const status = error.status === 413 ? 413 : 500;
    const message = status === 413 ? 'PDF files must be 10 MB or smaller.' : 'Could not save or load the PDF files.';
    if (status === 500) console.error('PDF storage error:', error);
    res.status(status).json({ error: message });
  });

  app.use(router);
  return app;
}
