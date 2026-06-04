<template>
  <div class="pdf-viewer">
    <div class="toolbar">
      <button class="btn-back" @click="goBack">← 返回</button>
      <h2 class="doc-title">{{ pdfName }}</h2>
      <div class="toolbar-right">
        <div class="tool-group">
          <span class="tool-label">批注工具:</span>
          <button 
            v-for="tool in tools" 
            :key="tool.type"
            :class="['tool-btn', { active: currentTool === tool.type }]"
            @click="selectTool(tool.type)"
          >
            {{ tool.icon }} {{ tool.name }}
          </button>
        </div>
        <div class="color-group">
          <span class="tool-label">颜色:</span>
          <button 
            v-for="color in colors" 
            :key="color"
            :class="['color-btn', { active: currentColor === color }]"
            :style="{ background: color }"
            @click="currentColor = color"
          ></button>
        </div>
        <button class="btn-export" @click="exportAnnotations">📦 导出批注</button>
      </div>
    </div>

    <div class="main-content">
      <div class="sidebar">
        <h3>批注列表 ({{ annotations.length }})</h3>
        <div class="annotation-list">
          <div 
            v-for="ann in annotations" 
            :key="ann.id"
            class="annotation-item"
            @click="scrollToAnnotation(ann)"
          >
            <div class="ann-type" :style="{ color: ann.color }">
              {{ getToolIcon(ann.type) }} {{ getToolName(ann.type) }}
            </div>
            <div class="ann-page">第 {{ ann.pageNumber }} 页</div>
            <div class="ann-user">{{ ann.createdBy }}</div>
            <button class="btn-delete" @click.stop="deleteAnnotation(ann.id)">✕</button>
          </div>
          <div v-if="annotations.length === 0" class="empty-ann">
            暂无批注，选择工具开始标注
          </div>
        </div>
      </div>

      <div 
        class="pdf-container" 
        ref="pdfContainer"
        @mouseup="handleGlobalMouseUp"
        @mousemove="handleGlobalMouseMove"
      >
        <div 
          v-for="(page, index) in pages" 
          :key="index"
          class="page-wrapper"
          :data-page="index + 1"
        >
          <div 
            class="page-inner"
            :ref="el => setPageInner(el, index + 1)"
          >
            <canvas :ref="el => setPageCanvas(el, index + 1)" class="pdf-canvas"></canvas>
            <canvas 
              :ref="el => setHighlightCanvas(el, index + 1)" 
              class="highlight-canvas"
            ></canvas>
            <div 
              class="annotation-layer" 
              :ref="el => setAnnotationLayer(el, index + 1)"
              @mousedown="handleMouseDown($event, index + 1)"
            >
              <div
                v-for="ann in getNonHighlightAnnotations(index + 1)"
                :key="ann.id"
                class="annotation"
                :class="ann.type"
                :style="getAnnotationStyle(ann)"
              >
                <div class="ann-tooltip">
                  {{ getToolName(ann.type) }} - {{ ann.createdBy }}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div v-if="loading" class="loading">加载中...</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import * as pdfjsLib from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.entry';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { v4 as uuidv4 } from 'uuid';
import html2canvas from 'html2canvas';
import JSZip from 'jszip';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const route = useRoute();
const router = useRouter();
const pdfId = route.params.id;

const pdfContainer = ref(null);
const pdfDoc = ref(null);
const pages = ref([]);
const loading = ref(true);
const pdfName = ref('未命名文档');
const pageCanvases = ref({});
const highlightCanvases = ref({});
const annotationLayers = ref({});
const pageInners = ref({});
const pageViewports = ref({});

const RENDER_SCALE = 1.5;

const currentTool = ref('highlight');
const currentColor = ref('#ffff00');
const isDrawing = ref(false);
const startPos = ref(null);
const drawingPageNum = ref(null);

const ydoc = ref(null);
const yarray = ref(null);
const provider = ref(null);
const annotations = ref([]);

const userId = ref('user_' + Math.random().toString(36).substr(2, 9));

const tools = [
  { type: 'highlight', name: '高亮', icon: '🖍️' },
  { type: 'underline', name: '下划线', icon: '🖊️' },
  { type: 'wavy', name: '波浪线', icon: '〰️' }
];

const colors = ['#ffff00', '#ff9900', '#ff6666', '#66ff66', '#66ccff', '#ff99ff'];

const getToolIcon = (type) => {
  const tool = tools.find(t => t.type === type);
  return tool ? tool.icon : '📝';
};

const getToolName = (type) => {
  const tool = tools.find(t => t.type === type);
  return tool ? tool.name : type;
};

const setPageCanvas = (el, pageNum) => {
  if (el) pageCanvases.value[pageNum] = el;
};

const setHighlightCanvas = (el, pageNum) => {
  if (el) highlightCanvases.value[pageNum] = el;
};

const setAnnotationLayer = (el, pageNum) => {
  if (el) annotationLayers.value[pageNum] = el;
};

const setPageInner = (el, pageNum) => {
  if (el) pageInners.value[pageNum] = el;
};

const getPageAnnotations = (pageNum) => {
  return annotations.value.filter(a => a.pageNumber === pageNum);
};

const getNonHighlightAnnotations = (pageNum) => {
  return annotations.value.filter(a => a.pageNumber === pageNum && a.type !== 'highlight');
};

const normalizeRect = (rect, viewport) => {
  return {
    nx: rect.x / viewport.width,
    ny: rect.y / viewport.height,
    nw: rect.width / viewport.width,
    nh: rect.height / viewport.height
  };
};

const denormalizeRect = (ann, viewport) => {
  return {
    x: ann.rect.nx * viewport.width,
    y: ann.rect.ny * viewport.height,
    width: ann.rect.nw * viewport.width,
    height: ann.rect.nh * viewport.height
  };
};

const getAnnotationPixelRect = (ann) => {
  const vp = pageViewports.value[ann.pageNumber];
  if (!vp) return ann.rect;
  return denormalizeRect(ann, vp);
};

const getAnnotationStyle = (ann) => {
  const pixelRect = getAnnotationPixelRect(ann);
  const style = {
    left: pixelRect.x + 'px',
    top: pixelRect.y + 'px',
    width: pixelRect.width + 'px',
    height: pixelRect.height + 'px',
    backgroundColor: 'transparent'
  };
  
  if (ann.type === 'underline') {
    style.borderBottom = `3px solid ${ann.color}`;
  } else if (ann.type === 'wavy') {
    style.backgroundImage = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='4'%3E%3Cpath d='M0,2 Q2.5,0 5,2 T10,2' fill='none' stroke='${encodeURIComponent(ann.color)}' stroke-width='1.5'/%3E%3C/svg%3E")`;
    style.backgroundRepeat = 'repeat-x';
    style.backgroundPosition = 'bottom';
  }
  
  return style;
};

const hexToRgb = (hex) => {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result ? {
    r: parseInt(result[1], 16),
    g: parseInt(result[2], 16),
    b: parseInt(result[3], 16)
  } : null;
};

const rectsIntersect = (r1, r2) => {
  return !(r1.x + r1.width < r2.x || 
           r2.x + r2.width < r1.x || 
           r1.y + r1.height < r2.y || 
           r2.y + r2.height < r1.y);
};

const getIntersectionRect = (r1, r2) => {
  const x = Math.max(r1.x, r2.x);
  const y = Math.max(r1.y, r2.y);
  const width = Math.min(r1.x + r1.width, r2.x + r2.width) - x;
  const height = Math.min(r1.y + r1.height, r2.y + r2.height) - y;
  return { x, y, width, height };
};

const renderHighlights = (pageNum) => {
  const canvas = highlightCanvases.value[pageNum];
  if (!canvas) return;
  
  const vp = pageViewports.value[pageNum];
  if (!vp) return;
  
  const ctx = canvas.getContext('2d');
  const pageAnnotations = getPageAnnotations(pageNum);
  const highlights = pageAnnotations.filter(a => a.type === 'highlight');
  
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  
  if (highlights.length === 0) return;
  
  const pixelHighlights = highlights.map(h => ({
    ...h,
    pixelRect: denormalizeRect(h, vp)
  }));
  
  const colorGroups = {};
  pixelHighlights.forEach(h => {
    if (!colorGroups[h.color]) {
      colorGroups[h.color] = [];
    }
    colorGroups[h.color].push(h);
  });
  
  Object.keys(colorGroups).forEach(color => {
    const colorHighlights = colorGroups[color];
    const rgb = hexToRgb(color);
    if (!rgb) return;
    
    const processed = new Set();
    
    const drawRect = (rect, depth) => {
      const alpha = Math.min(0.3 + depth * 0.2, 0.9);
      ctx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
      ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    };
    
    const processIntersections = (items, depth) => {
      if (items.length < 2) return;
      
      for (let i = 0; i < items.length; i++) {
        for (let j = i + 1; j < items.length; j++) {
          const key = `${items[i].id}-${items[j].id}`;
          if (processed.has(key)) continue;
          processed.add(key);
          
          const r1 = items[i].pixelRect || items[i];
          const r2 = items[j].pixelRect || items[j];
          
          if (rectsIntersect(r1, r2)) {
            const intersection = getIntersectionRect(r1, r2);
            
            if (intersection.width > 0 && intersection.height > 0) {
              drawRect(intersection, depth);
              
              const subItems = items
                .filter((_, idx) => idx !== i && idx !== j)
                .filter(item => rectsIntersect(item.pixelRect || item, intersection));
              
              if (subItems.length > 0) {
                processIntersections(
                  [...subItems, { pixelRect: intersection, id: 'intersection' }], 
                  depth + 1
                );
              }
            }
          }
        }
      }
    };
    
    colorHighlights.forEach(h => {
      drawRect(h.pixelRect, 0);
    });
    
    processIntersections(colorHighlights, 1);
  });
  
  ctx.globalCompositeOperation = 'source-over';
};

const renderAllHighlights = () => {
  nextTick(() => {
    for (let i = 1; i <= pages.value.length; i++) {
      renderHighlights(i);
    }
  });
};

const selectTool = (tool) => {
  currentTool.value = tool;
};

const getPageNumFromEvent = (e) => {
  const layer = e.target.closest('.annotation-layer');
  if (!layer) return null;
  const pageInner = layer.closest('.page-inner');
  if (!pageInner) return null;
  const wrapper = pageInner.closest('.page-wrapper');
  if (!wrapper) return null;
  return parseInt(wrapper.dataset.page) || null;
};

const getLayerLocalCoords = (e, pageNum) => {
  const layer = annotationLayers.value[pageNum];
  if (!layer) return null;
  const rect = layer.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top
  };
};

const handleMouseDown = (e, pageNum) => {
  if (currentTool.value === 'none') return;
  e.preventDefault();
  isDrawing.value = true;
  drawingPageNum.value = pageNum;
  const coords = getLayerLocalCoords(e, pageNum);
  if (!coords) return;
  startPos.value = coords;
};

const handleGlobalMouseMove = (e) => {
  if (!isDrawing.value) return;
};

const handleGlobalMouseUp = (e) => {
  if (!isDrawing.value || !startPos.value || !drawingPageNum.value) {
    isDrawing.value = false;
    startPos.value = null;
    drawingPageNum.value = null;
    return;
  }
  
  const pageNum = drawingPageNum.value;
  const vp = pageViewports.value[pageNum];
  if (!vp) {
    isDrawing.value = false;
    startPos.value = null;
    drawingPageNum.value = null;
    return;
  }
  
  const endCoords = getLayerLocalCoords(e, pageNum);
  if (!endCoords) {
    isDrawing.value = false;
    startPos.value = null;
    drawingPageNum.value = null;
    return;
  }
  
  const pixelRect = {
    x: Math.min(startPos.value.x, endCoords.x),
    y: Math.min(startPos.value.y, endCoords.y),
    width: Math.abs(endCoords.x - startPos.value.x),
    height: Math.max(Math.abs(endCoords.y - startPos.value.y), 20)
  };
  
  if (pixelRect.width > 5 && pixelRect.height > 5) {
    const normalizedRect = normalizeRect(pixelRect, vp);
    
    const newAnnotation = {
      id: uuidv4(),
      type: currentTool.value,
      color: currentColor.value,
      pageNumber: pageNum,
      rect: normalizedRect,
      createdBy: userId.value,
      createdAt: new Date().toISOString()
    };
    
    if (yarray.value) {
      yarray.value.push([newAnnotation]);
    } else {
      annotations.value.push(newAnnotation);
    }
  }
  
  isDrawing.value = false;
  startPos.value = null;
  drawingPageNum.value = null;
};

const deleteAnnotation = (id) => {
  if (yarray.value) {
    const index = yarray.value.toArray().findIndex(a => a.id === id);
    if (index !== -1) {
      yarray.value.delete(index, 1);
    }
  } else {
    annotations.value = annotations.value.filter(a => a.id !== id);
  }
};

const scrollToAnnotation = (ann) => {
  const pageWrapper = document.querySelector(`[data-page="${ann.pageNumber}"]`);
  if (pageWrapper) {
    pageWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
};

const loadPDF = async () => {
  loading.value = true;
  try {
    const pdf = await pdfjsLib.getDocument(`/api/pdf/${pdfId}`).promise;
    pdfDoc.value = pdf;
    pages.value = new Array(pdf.numPages).fill(null);
    
    await nextTick();
    
    for (let i = 1; i <= pdf.numPages; i++) {
      await renderPage(i);
    }
    
    renderAllHighlights();
  } catch (error) {
    console.error('Load PDF error:', error);
  } finally {
    loading.value = false;
  }
};

const renderPage = async (pageNum) => {
  if (!pdfDoc.value) return;
  
  try {
    const page = await pdfDoc.value.getPage(pageNum);
    const viewport = page.getViewport({ scale: RENDER_SCALE });
    
    pageViewports.value[pageNum] = { width: viewport.width, height: viewport.height };
    
    const canvas = pageCanvases.value[pageNum];
    if (!canvas) return;
    
    const context = canvas.getContext('2d');
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    canvas.style.width = viewport.width + 'px';
    canvas.style.height = viewport.height + 'px';
    
    const highlightCanvas = highlightCanvases.value[pageNum];
    if (highlightCanvas) {
      highlightCanvas.height = viewport.height;
      highlightCanvas.width = viewport.width;
      highlightCanvas.style.width = viewport.width + 'px';
      highlightCanvas.style.height = viewport.height + 'px';
    }
    
    const layer = annotationLayers.value[pageNum];
    if (layer) {
      layer.style.width = viewport.width + 'px';
      layer.style.height = viewport.height + 'px';
    }
    
    const inner = pageInners.value[pageNum];
    if (inner) {
      inner.style.width = viewport.width + 'px';
      inner.style.height = viewport.height + 'px';
    }
    
    await page.render({
      canvasContext: context,
      viewport
    }).promise;
  } catch (error) {
    console.error(`Render page ${pageNum} error:`, error);
  }
};

const loadPDFInfo = async () => {
  try {
    const response = await fetch(`/api/pdf/${pdfId}/info`);
    const data = await response.json();
    pdfName.value = data.name;
  } catch (error) {
    console.error('Load PDF info error:', error);
  }
};

const initYjs = () => {
  ydoc.value = new Y.Doc();
  yarray.value = ydoc.value.getArray('annotations');
  
  const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${wsProtocol}//${window.location.host}/yjs`;
  
  provider.value = new WebsocketProvider(wsUrl, pdfId, ydoc.value);
  
  yarray.value.observe(() => {
    annotations.value = yarray.value.toArray();
  });
  
  provider.value.on('status', (event) => {
    console.log('Yjs connection status:', event.status);
  });
};

const exportAnnotations = async () => {
  try {
    const link = document.createElement('a');
    link.href = `/api/export/${pdfId}/annotations`;
    link.download = 'annotations.zip';
    link.click();
  } catch (error) {
    console.error('Export error:', error);
    alert('导出失败');
  }
};

const goBack = () => {
  router.push('/');
};

watch(annotations, () => {
  renderAllHighlights();
}, { deep: true });

onMounted(() => {
  loadPDFInfo();
  initYjs();
  loadPDF();
});

onUnmounted(() => {
  if (provider.value) {
    provider.value.disconnect();
  }
  if (ydoc.value) {
    ydoc.value.destroy();
  }
});
</script>

<style scoped>
.pdf-viewer {
  display: flex;
  flex-direction: column;
  height: 100vh;
  background: #f0f0f0;
}

.toolbar {
  display: flex;
  align-items: center;
  padding: 12px 20px;
  background: white;
  box-shadow: 0 2px 8px rgba(0,0,0,0.1);
  gap: 16px;
}

.btn-back {
  padding: 8px 16px;
  background: #667eea;
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
}

.doc-title {
  flex: 1;
  font-size: 18px;
  color: #333;
  font-weight: 500;
}

.toolbar-right {
  display: flex;
  align-items: center;
  gap: 20px;
}

.tool-group, .color-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tool-label {
  font-size: 14px;
  color: #666;
}

.tool-btn {
  padding: 6px 12px;
  border: 1px solid #ddd;
  background: white;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
  transition: all 0.2s;
}

.tool-btn.active {
  background: #667eea;
  color: white;
  border-color: #667eea;
}

.color-btn {
  width: 24px;
  height: 24px;
  border: 2px solid transparent;
  border-radius: 50%;
  cursor: pointer;
  transition: transform 0.2s;
}

.color-btn.active {
  border-color: #333;
  transform: scale(1.2);
}

.btn-export {
  padding: 8px 16px;
  background: #4caf50;
  color: white;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  font-size: 14px;
}

.main-content {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.sidebar {
  width: 280px;
  background: white;
  border-right: 1px solid #e0e0e0;
  display: flex;
  flex-direction: column;
}

.sidebar h3 {
  padding: 16px;
  font-size: 16px;
  border-bottom: 1px solid #e0e0e0;
  margin: 0;
}

.annotation-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
}

.annotation-item {
  padding: 12px;
  border: 1px solid #e0e0e0;
  border-radius: 6px;
  margin-bottom: 8px;
  cursor: pointer;
  position: relative;
  transition: all 0.2s;
}

.annotation-item:hover {
  background: #f5f5f5;
  border-color: #667eea;
}

.ann-type {
  font-size: 14px;
  font-weight: 500;
  margin-bottom: 4px;
}

.ann-page {
  font-size: 12px;
  color: #666;
  margin-bottom: 4px;
}

.ann-user {
  font-size: 11px;
  color: #999;
}

.btn-delete {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 20px;
  height: 20px;
  border: none;
  background: #ff6b6b;
  color: white;
  border-radius: 50%;
  cursor: pointer;
  font-size: 12px;
  opacity: 0;
  transition: opacity 0.2s;
}

.annotation-item:hover .btn-delete {
  opacity: 1;
}

.empty-ann {
  text-align: center;
  padding: 40px 20px;
  color: #999;
  font-size: 14px;
}

.pdf-container {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}

.page-wrapper {
  display: flex;
  justify-content: center;
  margin-bottom: 20px;
}

.page-inner {
  position: relative;
  line-height: 0;
}

.pdf-canvas {
  display: block;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
}

.highlight-canvas {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  z-index: 1;
}

.annotation-layer {
  position: absolute;
  top: 0;
  left: 0;
  cursor: crosshair;
  z-index: 2;
}

.annotation {
  position: absolute;
  pointer-events: none;
}

.annotation .ann-tooltip {
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(0,0,0,0.8);
  color: white;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 11px;
  white-space: nowrap;
  opacity: 0;
  transition: opacity 0.2s;
}

.annotation:hover .ann-tooltip {
  opacity: 1;
}

.loading {
  text-align: center;
  padding: 40px;
  color: #666;
}
</style>
