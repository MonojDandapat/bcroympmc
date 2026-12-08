import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pdfDirectory = path.join(projectRoot, 'public', 'reference-pdfs');
const manifestPath = path.join(pdfDirectory, 'index.json');
const maxPdfBytes = 10 * 1024 * 1024;

function inferProcessorTag(name) {
  const has8085 = /8085/i.test(name);
  const has8086 = /8086/i.test(name);
  if (has8085 && !has8086) return '8085';
  if (has8086 && !has8085) return '8086';
  return 'all';
}

function hasPdfSignature(filePath) {
  return fs.readFileSync(filePath).subarray(0, 1024).includes(Buffer.from('%PDF-'));
}

fs.mkdirSync(pdfDirectory, { recursive: true });

let previousRecords = new Map();
try {
  const previous = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (Array.isArray(previous)) {
    previousRecords = new Map(previous.map((record) => [record.name, record]));
  }
} catch {
  // A new project can build its first manifest from the PDFs in this folder.
}

const pdfFiles = fs
  .readdirSync(pdfDirectory, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.pdf'));

const records = pdfFiles.map((entry) => {
  const name = entry.name.trim();
  const filePath = path.join(pdfDirectory, entry.name);
  const stat = fs.statSync(filePath);
  if (name.length < 5 || name.length > 180) {
    throw new Error(`PDF filename must be 5 to 180 characters: ${name}`);
  }
  if (stat.size <= 0 || stat.size > maxPdfBytes) {
    throw new Error(`PDF must be between 1 byte and 10 MB: ${name}`);
  }
  if (!hasPdfSignature(filePath)) {
    throw new Error(`File does not contain a PDF signature: ${name}`);
  }

  const previous = previousRecords.get(name);
  return {
    id: typeof previous?.id === 'string' ? previous.id : name,
    name,
    size: stat.size,
    processorTag:
      previous?.processorTag === '8085' || previous?.processorTag === '8086'
        ? previous.processorTag
        : inferProcessorTag(name),
    addedAt:
      Number.isFinite(previous?.addedAt) && previous.addedAt > 0
        ? previous.addedAt
        : Math.floor(stat.mtimeMs),
    url: `/reference-pdfs/${encodeURIComponent(name)}`,
  };
});

fs.writeFileSync(manifestPath, `${JSON.stringify(records, null, 2)}\n`, 'utf8');
console.log(`Prepared ${records.length} public PDF${records.length === 1 ? '' : 's'}.`);
