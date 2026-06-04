import React from 'react';

function HexViewer({ hex, bytesPerRow = 16 }) {
  if (!hex) return null;

  const bytes = [];
  for (let i = 0; i < hex.length; i += 2) {
    bytes.push(hex.slice(i, i + 2));
  }

  const rows = [];
  for (let i = 0; i < bytes.length; i += bytesPerRow) {
    const rowBytes = bytes.slice(i, i + bytesPerRow);
    const addr = i.toString(16).padStart(8, '0');
    const hexStr = rowBytes.join(' ').padEnd(bytesPerRow * 3 - 1, ' ');
    const asciiStr = rowBytes.map(b => {
      const code = parseInt(b, 16);
      return code >= 32 && code <= 126 ? String.fromCharCode(code) : '.';
    }).join('');

    rows.push(
      <div key={i} className="hex-row">
        <span className="hex-addr">{addr}</span>
        <span className="hex-bytes">{hexStr}</span>
        <span className="hex-ascii">{asciiStr}</span>
      </div>
    );
  }

  return (
    <div className="hex-viewer">
      <style>{`
        .hex-viewer {
          font-family: 'Courier New', monospace;
          font-size: 13px;
          background: #1e1e1e;
          color: #d4d4d4;
          padding: 12px;
          border-radius: 6px;
          overflow-x: auto;
        }
        .hex-row {
          display: flex;
          gap: 20px;
          line-height: 1.6;
        }
        .hex-addr {
          color: #569cd6;
          min-width: 90px;
        }
        .hex-bytes {
          color: #ce9178;
          min-width: 240px;
          letter-spacing: 1px;
        }
        .hex-ascii {
          color: #4ec9b0;
        }
      `}</style>
      {rows}
    </div>
  );
}

export default HexViewer;
