import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPdfStorageApi } from './server/pdfStorage.js';

const projectDir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(projectDir, 'dist');
const port = Number(process.env.PORT || 3000);
const app = express();

app.disable('x-powered-by');
app.use('/api', createPdfStorageApi());
app.use('/api', (_req, res) => res.status(404).json({ error: 'API route not found.' }));

if (!fs.existsSync(path.join(distDir, 'index.html'))) {
  console.error('Build the website first with "npm run build", then run "npm start".');
  process.exit(1);
}

app.use(express.static(distDir));
app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));

app.listen(port, '0.0.0.0', () => {
  console.log(`Bcroympmc is running on port ${port}.`);
  console.log(`PDF files are saved in ${process.env.PDF_STORAGE_DIR || path.join(projectDir, 'storage', 'reference-pdfs')}`);
});
