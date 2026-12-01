const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { body } = require('express-validator');
const { authenticate, allow } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { allowOnly } = require('../middleware/requestShape');
const audit = require('../utils/audit');

const UPLOAD_ROOT = path.resolve(__dirname, '../../uploads');
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf'
};

fs.mkdirSync(UPLOAD_ROOT, { recursive: true });

// POST /api/uploads — accept a base64-encoded file reference (no multer dependency).
// Body: { data: "<base64>", contentType: "image/png" | "image/jpeg" | "image/webp" | "application/pdf" }
router.post('/', authenticate, allow('ADMIN', 'COMMITTEE', 'TECHNICIAN'), [
  body('data').isString().isLength({ min: 1 }),
  body('contentType').isString().isIn(Object.keys(ALLOWED)),
  body('filename').optional({ nullable: true }).isString().isLength({ max: 200 })
], allowOnly('body', ['data', 'contentType', 'filename']), validate, async (req, res, next) => {
  try {
    const ext = ALLOWED[req.body.contentType];
    const raw = req.body.data.replace(/^data:[^;]+;base64,/, '');
    if (!/^[A-Za-z0-9+/=\s]+$/.test(raw)) return res.status(400).json({ error: 'Invalid base64 payload.' });
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.length === 0 || buffer.length > MAX_BYTES) return res.status(413).json({ error: 'File exceeds the 5MB limit or is empty.' });
    // Verify magic bytes to prevent disguised content.
    const signatureOk =
      (ext === 'jpg' && buffer[0] === 0xff && buffer[1] === 0xd8) ||
      (ext === 'png' && buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) ||
      (ext === 'webp' && buffer.slice(0, 4).toString() === 'RIFF' && buffer.slice(8, 12).toString() === 'WEBP') ||
      (ext === 'pdf' && buffer.slice(0, 5).toString() === '%PDF-');
    if (!signatureOk) return res.status(400).json({ error: 'File content does not match its declared type.' });
    const name = `${crypto.randomUUID()}.${ext}`;
    await fs.promises.writeFile(path.join(UPLOAD_ROOT, name), buffer);
    const reference = `/uploads/${name}`;
    await audit(req, 'UPLOAD', 'Upload', name, { contentType: req.body.contentType, bytes: buffer.length });
    res.status(201).json({ reference, name, bytes: buffer.length, contentType: req.body.contentType });
  } catch (err) { next(err); }
});

// GET /api/uploads/:name — authenticated retrieval (files are not publicly served).
router.get('/:name', authenticate, (req, res, next) => {
  const name = path.basename(req.params.name);
  if (!/^[a-f0-9-]{36}\.(jpg|png|webp|pdf)$/i.test(name)) return res.status(400).json({ error: 'Invalid file reference.' });
  const filePath = path.join(UPLOAD_ROOT, name);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found.' });
  const ext = path.extname(name).slice(1);
  const type = ext === 'jpg' ? 'image/jpeg' : ext === 'pdf' ? 'application/pdf' : `image/${ext}`;
  res.type(type);
  fs.createReadStream(filePath).pipe(res);
});

module.exports = router;