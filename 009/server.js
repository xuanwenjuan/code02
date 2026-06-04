const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const EXPORT_DIR = path.join(__dirname, 'exports');

app.use(cors());
app.use(express.json({ limit: '100mb' }));
app.use(express.static(path.join(__dirname, 'public')));

if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
}

app.get('/api/exports', (req, res) => {
    fs.readdir(EXPORT_DIR, (err, files) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to read export directory' });
        }
        res.json({ files });
    });
});

app.post('/api/export/obj', (req, res) => {
    try {
        const { objData, filename } = req.body;
        const safeFilename = (filename || `terrain_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_') + '.obj';
        const filePath = path.join(EXPORT_DIR, safeFilename);
        
        fs.writeFileSync(filePath, objData, 'utf8');
        res.json({ 
            success: true, 
            filename: safeFilename,
            size: Buffer.byteLength(objData, 'utf8')
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.post('/api/export/csv', (req, res) => {
    try {
        const { csvData, filename } = req.body;
        const safeFilename = (filename || `water_flow_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_') + '.csv';
        const filePath = path.join(EXPORT_DIR, safeFilename);
        
        fs.writeFileSync(filePath, csvData, 'utf8');
        res.json({ 
            success: true, 
            filename: safeFilename,
            size: Buffer.byteLength(csvData, 'utf8')
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/download/:filename', (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(EXPORT_DIR, filename);
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'File not found' });
    }
    
    res.download(filePath, filename, (err) => {
        if (err) {
            res.status(500).json({ error: 'Failed to download file' });
        }
    });
});

app.delete('/api/exports/:filename', (req, res) => {
    const filename = req.params.filename;
    const filePath = path.join(EXPORT_DIR, filename);
    
    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'File not found' });
    }
    
    fs.unlink(filePath, (err) => {
        if (err) {
            return res.status(500).json({ error: 'Failed to delete file' });
        }
        res.json({ success: true });
    });
});

app.listen(PORT, () => {
    console.log(`\n========================================`);
    console.log(`🚀 Terrain Sculpting Server Running`);
    console.log(`📍 http://localhost:${PORT}`);
    console.log(`📁 Export directory: ${EXPORT_DIR}`);
    console.log(`========================================\n`);
});
