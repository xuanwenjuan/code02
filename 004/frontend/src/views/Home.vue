<template>
  <div class="home">
    <header class="header">
      <h1>📄 PDF批注协同平台</h1>
      <p class="subtitle">基于Yjs CRDT的实时多人协作</p>
    </header>

    <div class="container">
      <section class="upload-section">
        <h2>上传PDF</h2>
        <div 
          class="upload-area"
          @dragover.prevent="handleDragOver"
          @drop.prevent="handleDrop"
          @click="triggerFileInput"
        >
          <input 
            ref="fileInput"
            type="file" 
            accept=".pdf" 
            @change="handleFileChange"
            style="display: none"
          />
          <div class="upload-icon">📁</div>
          <p>点击或拖拽PDF文件到此处上传</p>
          <p class="hint">支持多人同时批注、高亮、下划线</p>
        </div>
        <div v-if="uploading" class="uploading">
          上传中...
        </div>
      </section>

      <section class="pdf-list-section">
        <h2>文档列表</h2>
        <div v-if="pdfList.length === 0" class="empty-state">
          暂无文档，请上传PDF
        </div>
        <div v-else class="pdf-list">
          <div 
            v-for="pdf in pdfList" 
            :key="pdf.id" 
            class="pdf-item"
            @click="openPDF(pdf.id)"
          >
            <div class="pdf-icon">📕</div>
            <div class="pdf-info">
              <div class="pdf-name">{{ pdf.name }}</div>
              <div class="pdf-date">{{ formatDate(pdf.created_at) }}</div>
            </div>
            <div class="pdf-action">打开 →</div>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import axios from 'axios';

const router = useRouter();
const fileInput = ref(null);
const uploading = ref(false);
const pdfList = ref([]);

const handleDragOver = (e) => {
  e.dataTransfer.dropEffect = 'copy';
};

const handleDrop = (e) => {
  const files = e.dataTransfer.files;
  if (files.length > 0 && files[0].type === 'application/pdf') {
    uploadPDF(files[0]);
  }
};

const triggerFileInput = () => {
  fileInput.value.click();
};

const handleFileChange = (e) => {
  const file = e.target.files[0];
  if (file) {
    uploadPDF(file);
  }
};

const uploadPDF = async (file) => {
  uploading.value = true;
  try {
    const formData = new FormData();
    formData.append('pdf', file);
    
    const response = await axios.post('/api/pdf/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });
    
    await loadPDFList();
    router.push(`/pdf/${response.data.id}`);
  } catch (error) {
    console.error('Upload error:', error);
    alert('上传失败，请重试');
  } finally {
    uploading.value = false;
  }
};

const loadPDFList = async () => {
  try {
    const response = await axios.get('/api/pdf/list');
    pdfList.value = response.data;
  } catch (error) {
    console.error('Load list error:', error);
  }
};

const openPDF = (id) => {
  router.push(`/pdf/${id}`);
};

const formatDate = (dateStr) => {
  const date = new Date(dateStr);
  return date.toLocaleString('zh-CN');
};

onMounted(() => {
  loadPDFList();
});
</script>

<style scoped>
.home {
  min-height: 100vh;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
}

.header {
  text-align: center;
  padding: 40px 20px;
  color: white;
}

.header h1 {
  font-size: 2.5rem;
  margin-bottom: 10px;
}

.subtitle {
  font-size: 1.1rem;
  opacity: 0.9;
}

.container {
  max-width: 800px;
  margin: 0 auto;
  padding: 20px;
}

.upload-section, .pdf-list-section {
  background: white;
  border-radius: 12px;
  padding: 24px;
  margin-bottom: 24px;
  box-shadow: 0 4px 20px rgba(0,0,0,0.1);
}

.upload-section h2, .pdf-list-section h2 {
  margin-bottom: 16px;
  color: #333;
}

.upload-area {
  border: 2px dashed #667eea;
  border-radius: 8px;
  padding: 40px;
  text-align: center;
  cursor: pointer;
  transition: all 0.3s;
  background: #f8f9ff;
}

.upload-area:hover {
  background: #eef1ff;
  border-color: #5a6fd6;
}

.upload-icon {
  font-size: 48px;
  margin-bottom: 16px;
}

.upload-area p {
  color: #666;
  margin-bottom: 8px;
}

.hint {
  font-size: 0.85rem;
  color: #999;
}

.uploading {
  text-align: center;
  padding: 16px;
  color: #667eea;
  font-weight: 500;
}

.empty-state {
  text-align: center;
  padding: 40px;
  color: #999;
}

.pdf-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pdf-item {
  display: flex;
  align-items: center;
  padding: 16px;
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.3s;
}

.pdf-item:hover {
  border-color: #667eea;
  background: #f8f9ff;
  transform: translateX(4px);
}

.pdf-icon {
  font-size: 32px;
  margin-right: 16px;
}

.pdf-info {
  flex: 1;
}

.pdf-name {
  font-weight: 500;
  color: #333;
  margin-bottom: 4px;
}

.pdf-date {
  font-size: 0.85rem;
  color: #999;
}

.pdf-action {
  color: #667eea;
  font-weight: 500;
}
</style>
