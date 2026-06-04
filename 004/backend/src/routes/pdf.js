const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { pool } = require('../config/database');

const router = express.Router();

const uploadDir = process.env.UPLOAD_DIR || './uploads';
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${uuidv4()}_${file.originalname}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only PDF files are allowed'));
    }
  }
});

router.post('/upload', upload.single('pdf'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const pdfId = uuidv4();
    const { originalname, filename } = req.file;

    await pool.query(
      'INSERT INTO pdf_documents (id, name, file_path) VALUES ($1, $2, $3)',
      [pdfId, originalname, filename]
    );

    res.json({
      id: pdfId,
      name: originalname,
      filename
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Failed to upload PDF' });
  }
});

router.get('/list', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, created_at, updated_at FROM pdf_documents ORDER BY created_at DESC'
    );
    res.json(result.rows);
  } catch (error) {
    console.error('List error:', error);
    res.status(500).json({ error: 'Failed to get PDF list' });
  }
});

router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT * FROM pdf_documents WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'PDF not found' });
    }

    const pdf = result.rows[0];
    const filePath = path.join(__dirname, '../../', uploadDir, pdf.file_path);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'PDF file not found' });
    }

    res.setHeader('Content-Type', 'application/pdf');
    fs.createReadStream(filePath).pipe(res);
  } catch (error) {
    console.error('Get PDF error:', error);
    res.status(500).json({ error: 'Failed to get PDF' });
  }
});

router.get('/:id/info', async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT id, name, created_at, updated_at FROM pdf_documents WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'PDF not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Get PDF info error:', error);
    res.status(500).json({ error: 'Failed to get PDF info' });
  }
});

module.exports = router;
