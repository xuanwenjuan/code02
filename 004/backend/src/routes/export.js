const express = require('express');
const archiver = require('archiver');
const path = require('path');
const fs = require('fs');
const { pool } = require('../config/database');

const router = express.Router();

const exportDir = process.env.EXPORT_DIR || './exports';
if (!fs.existsSync(exportDir)) {
  fs.mkdirSync(exportDir, { recursive: true });
}

router.get('/:pdfId/annotations', async (req, res) => {
  try {
    const { pdfId } = req.params;
    
    const pdfResult = await pool.query(
      'SELECT name FROM pdf_documents WHERE id = $1',
      [pdfId]
    );

    if (pdfResult.rows.length === 0) {
      return res.status(404).json({ error: 'PDF not found' });
    }

    const annotationsResult = await pool.query(
      `SELECT id, page_number, type, content, color, rect, created_by, created_at 
       FROM annotations WHERE pdf_id = $1 ORDER BY page_number, created_at`,
      [pdfId]
    );

    const pdfName = pdfResult.rows[0].name.replace('.pdf', '');
    const annotations = annotationsResult.rows;

    const exportData = {
      pdfId,
      pdfName,
      exportedAt: new Date().toISOString(),
      annotations: annotations.map(ann => ({
        id: ann.id,
        pageNumber: ann.page_number,
        type: ann.type,
        content: ann.content,
        color: ann.color,
        rect: ann.rect,
        createdBy: ann.created_by,
        createdAt: ann.created_at
      }))
    };

    const zipFileName = `${pdfName}_annotations_${Date.now()}.zip`;
    const zipFilePath = path.join(exportDir, zipFileName);

    const output = fs.createWriteStream(zipFilePath);
    const archive = archiver('zip', { zlib: { level: 9 } });

    output.on('close', () => {
      res.download(zipFilePath, zipFileName, (err) => {
        if (err) console.error('Download error:', err);
        setTimeout(() => {
          fs.unlink(zipFilePath, () => {});
        }, 60000);
      });
    });

    archive.on('error', (err) => {
      throw err;
    });

    archive.pipe(output);
    archive.append(JSON.stringify(exportData, null, 2), { name: 'annotations.json' });
    archive.finalize();

  } catch (error) {
    console.error('Export error:', error);
    res.status(500).json({ error: 'Failed to export annotations' });
  }
});

module.exports = router;
