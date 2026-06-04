class FluidPaintWorklet {
  static get inputProperties() {
    return [
      '--paint-width',
      '--paint-height',
      '--paint-data'
    ];
  }

  parseDataUrl(dataUrl) {
    if (!dataUrl || dataUrl === 'none' || dataUrl === '') {
      return null;
    }
    
    try {
      const base64 = dataUrl.split(',')[1];
      const binaryString = atob(base64);
      const bytes = new Uint8ClampedArray(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      return bytes;
    } catch (e) {
      return null;
    }
  }

  paint(ctx, geom, properties) {
    const width = parseInt(properties.get('--paint-width').toString()) || geom.width;
    const height = parseInt(properties.get('--paint-height').toString()) || geom.height;
    const dataUrl = properties.get('--paint-data').toString().trim();
    
    const pixelData = this.parseDataUrl(dataUrl);
    
    if (!pixelData || pixelData.length < 4) {
      return;
    }
    
    const gridW = Math.sqrt(pixelData.length / 4);
    const gridH = gridW;
    
    if (isNaN(gridW) || gridW < 2) {
      return;
    }
    
    const scaleX = geom.width / gridW;
    const scaleY = geom.height / gridH;
    
    const imageData = ctx.createImageData(geom.width, geom.height);
    const data = imageData.data;
    
    for (let y = 0; y < geom.height; y++) {
      for (let x = 0; x < geom.width; x++) {
        const gx = Math.min(gridW - 1, Math.floor(x / scaleX));
        const gy = Math.min(gridH - 1, Math.floor(y / scaleY));
        const gx1 = Math.min(gridW - 1, gx + 1);
        const gy1 = Math.min(gridH - 1, gy + 1);
        
        const fx = (x / scaleX) - gx;
        const fy = (y / scaleY) - gy;
        
        const idx00 = (gy * gridW + gx) * 4;
        const idx10 = (gy * gridW + gx1) * 4;
        const idx01 = (gy1 * gridW + gx) * 4;
        const idx11 = (gy1 * gridW + gx1) * 4;
        
        const r00 = pixelData[idx00];
        const g00 = pixelData[idx00 + 1];
        const b00 = pixelData[idx00 + 2];
        const a00 = pixelData[idx00 + 3];
        
        const r10 = pixelData[idx10];
        const g10 = pixelData[idx10 + 1];
        const b10 = pixelData[idx10 + 2];
        const a10 = pixelData[idx10 + 3];
        
        const r01 = pixelData[idx01];
        const g01 = pixelData[idx01 + 1];
        const b01 = pixelData[idx01 + 2];
        const a01 = pixelData[idx01 + 3];
        
        const r11 = pixelData[idx11];
        const g11 = pixelData[idx11 + 1];
        const b11 = pixelData[idx11 + 2];
        const a11 = pixelData[idx11 + 3];
        
        const r = Math.round(r00 * (1 - fx) * (1 - fy) + r10 * fx * (1 - fy) + r01 * (1 - fx) * fy + r11 * fx * fy);
        const g = Math.round(g00 * (1 - fx) * (1 - fy) + g10 * fx * (1 - fy) + g01 * (1 - fx) * fy + g11 * fx * fy);
        const b = Math.round(b00 * (1 - fx) * (1 - fy) + b10 * fx * (1 - fy) + b01 * (1 - fx) * fy + b11 * fx * fy);
        const a = Math.round(a00 * (1 - fx) * (1 - fy) + a10 * fx * (1 - fy) + a01 * (1 - fx) * fy + a11 * fx * fy);
        
        const outIdx = (y * geom.width + x) * 4;
        data[outIdx] = r;
        data[outIdx + 1] = g;
        data[outIdx + 2] = b;
        data[outIdx + 3] = a;
      }
    }
    
    ctx.putImageData(imageData, 0, 0);
  }
}

registerPaint('fluid-paint', FluidPaintWorklet);
