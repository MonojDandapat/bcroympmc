import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PDF_BYTES,
  OWNER_ADMIN_EMAIL,
  formatFileSize,
  inferProcessorTag,
  isAuthorizedUploader,
  isOwnerEmail,
  reassembleBase64Chunks,
  splitBytesIntoBase64Chunks,
  validatePdfFile,
} from './pdfLibrary';

test('validatePdfFile validates PDF extension, mime type, filename length, and 10 MB limit', () => {
  assert.deepEqual(
    validatePdfFile({ name: '8085_notes.pdf', type: 'application/pdf', size: 1024 }),
    { ok: true }
  );
  assert.deepEqual(
    validatePdfFile({ name: 'manual.PDF', type: '', size: MAX_PDF_BYTES }),
    { ok: true }
  );

  const nonPdf = validatePdfFile({ name: 'notes.txt', type: 'text/plain', size: 100 });
  assert.equal(nonPdf.ok, false);

  const emptyPdf = validatePdfFile({ name: 'blank.pdf', type: 'application/pdf', size: 0 });
  assert.equal(emptyPdf.ok, false);

  const oversized = validatePdfFile({
    name: 'huge.pdf',
    type: 'application/pdf',
    size: MAX_PDF_BYTES + 1,
  });
  assert.equal(oversized.ok, false);

  const shortName = validatePdfFile({
    name: '.pdf',
    type: 'application/pdf',
    size: 512,
  });
  assert.equal(shortName.ok, false);
});

test('inferProcessorTag and formatFileSize format metadata clearly', () => {
  assert.equal(inferProcessorTag('Intel_8085_Architecture.pdf'), '8085');
  assert.equal(inferProcessorTag('8086_addressing_modes.pdf'), '8086');
  assert.equal(inferProcessorTag('8085_and_8086_handbook.pdf'), 'all');
  assert.equal(inferProcessorTag('microprocessor_notes.pdf'), 'all');

  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(2.5 * 1024 * 1024), '2.50 MB');
});

test('owner authorization allows only verified owner email', () => {
  assert.equal(isOwnerEmail(OWNER_ADMIN_EMAIL), true);
  assert.equal(isOwnerEmail('DANDAPATA459@GMAIL.COM'), true);
  assert.equal(isOwnerEmail('student@example.com'), false);
  assert.equal(isOwnerEmail(null), false);

  assert.equal(
    isAuthorizedUploader({ email: OWNER_ADMIN_EMAIL, emailVerified: true }),
    true
  );
  assert.equal(
    isAuthorizedUploader({ email: OWNER_ADMIN_EMAIL, emailVerified: false }),
    false
  );
  assert.equal(
    isAuthorizedUploader({ email: 'student@example.com', emailVerified: true }),
    false
  );
  assert.equal(isAuthorizedUploader(null), false);
});

test('splitBytesIntoBase64Chunks and reassembleBase64Chunks preserve exact PDF binary', () => {
  const sample = new Uint8Array(1250);
  for (let i = 0; i < sample.length; i++) {
    sample[i] = (i * 37 + 11) & 0xff;
  }

  const chunks = splitBytesIntoBase64Chunks(sample.buffer, 400);
  assert.equal(chunks.length, 4);

  const restored = new Uint8Array(reassembleBase64Chunks(chunks, sample.byteLength));
  assert.deepEqual(restored, sample);

  assert.throws(() => reassembleBase64Chunks(chunks, sample.byteLength + 10));
});
