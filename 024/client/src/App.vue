<template>
  <div class="app">
    <header class="header">
      <h1>🌐 WebRTC P2P 分布式缓存共享平台</h1>
      <p class="subtitle">类似BT的网页资源共享系统</p>
      <div class="status-bar">
        <span class="status" :class="{ connected: signalingConnected }">
          <span class="dot"></span>
          信令服务器: {{ signalingConnected ? '已连接' : '未连接' }}
        </span>
        <span class="peer-id" v-if="peerId">ID: {{ peerId }}</span>
      </div>
    </header>

    <main class="main">
      <section class="card download-section">
        <h2>📥 下载资源</h2>
        <div class="tabs">
          <button 
            @click="downloadTab = 'url'" 
            class="tab-btn"
            :class="{ active: downloadTab === 'url' }"
          >
            URL 下载
          </button>
          <button 
            @click="downloadTab = 'code'" 
            class="tab-btn"
            :class="{ active: downloadTab === 'code' }"
          >
            短码下载
          </button>
        </div>

        <div v-if="downloadTab === 'url'" class="tab-content">
          <div class="input-group">
            <input
              v-model="resourceUrl"
              type="text"
              placeholder="输入资源URL (如: https://example.com/app.js)"
              class="url-input"
              @keyup.enter="handleDownload"
            />
            <button 
              @click="handleDownload" 
              class="btn btn-primary"
              :disabled="!resourceUrl || isDownloading"
            >
              {{ isDownloading ? '下载中...' : '开始下载' }}
            </button>
          </div>
        </div>

        <div v-else class="tab-content">
          <div class="input-group">
            <input
              v-model="shareCodeInput"
              type="text"
              placeholder="输入分享短码 (如: ABC12345)"
              class="url-input"
              @keyup.enter="handleResolveCode"
            />
            <button 
              @click="handleResolveCode" 
              class="btn btn-primary"
              :disabled="!shareCodeInput || isResolving"
            >
              {{ isResolving ? '解析中...' : '解析短码' }}
            </button>
          </div>
          <div v-if="resolvedResource" class="resolved-info">
            <div class="resolved-header">
              <span class="resolved-name">{{ resolvedResource.resourceName || getResourceName(resolvedResource.resourceUrl) }}</span>
              <span class="resolved-peers">{{ resolvedResource.onlinePeers }} 个在线对等端</span>
            </div>
            <div class="resolved-details">
              <span>大小: {{ formatSize(resolvedResource.resourceSize) }}</span>
              <span>SHA-256: {{ resolvedResource.resourceHash?.substring(0, 16) }}...</span>
            </div>
            <button 
              @click="downloadResolvedResource" 
              class="btn btn-primary btn-full mt-10"
              :disabled="isDownloading"
            >
              {{ isDownloading ? '下载中...' : '下载此资源' }}
            </button>
          </div>
        </div>

        <div v-if="currentResource" class="download-info">
          <div class="resource-header">
            <span class="resource-name">{{ currentResource.name }}</span>
            <span class="resource-size">{{ formatSize(currentResource.totalSize) }}</span>
          </div>
          <div class="progress-container">
            <div class="progress-bar">
              <div 
                class="progress-fill" 
                :style="{ width: currentResource.progress + '%' }"
                :class="{ 'from-peer': currentResource.source === 'peer' }"
              ></div>
            </div>
            <div class="progress-details">
              <span class="progress-text">
                {{ currentResource.progress }}% 
                <span v-if="currentResource.source">
                  ({{ currentResource.source === 'peer' ? 'P2P' : '服务器' }})
                </span>
              </span>
              <span v-if="currentResource.downloadSpeed > 0" class="download-speed">
                {{ formatSize(currentResource.downloadSpeed) }}/s
              </span>
              <span v-if="currentResource.estimatedTime !== null" class="estimated-time">
                剩余: {{ formatTime(currentResource.estimatedTime) }}
              </span>
            </div>
          </div>
          <div class="block-info">
            <span>块: {{ currentResource.downloadedBlocks }} / {{ currentResource.blockCount }}</span>
            <span v-if="currentResource.resumed">断点续传 ✓</span>
          </div>
        </div>
      </section>

      <div class="grid">
        <section class="card peers-section">
          <h2>👥 对等端 ({{ roomPeers.length }})</h2>
          <div class="room-info" v-if="roomId">
            <span>房间ID: {{ roomId }}</span>
            <span>资源: {{ currentRoomUrl || '无' }}</span>
          </div>
          <div class="my-stats" v-if="myStats">
            <div class="stat-row">
              <span class="stat-label">我的信誉分:</span>
              <span class="reputation-score" :class="getReputationClass(myStats.reputation)">
                {{ (myStats.reputation * 100).toFixed(0) }}%
              </span>
            </div>
            <div class="stat-row">
              <span class="stat-label">上传量:</span>
              <span>{{ formatSize(myStats.totalUploaded) }}</span>
            </div>
            <div class="stat-row">
              <span class="stat-label">下载量:</span>
              <span>{{ formatSize(myStats.totalDownloaded) }}</span>
            </div>
          </div>
          <div class="peers-list" v-if="roomPeers.length > 0">
            <div 
              v-for="peer in roomPeers" 
              :key="peer.id" 
              class="peer-item"
              :class="{ 'has-resource': peer.hasResource, connected: isPeerConnected(peer.id) }"
            >
              <span class="peer-dot" :class="getConnectionStateClass(peer.id)"></span>
              <div class="peer-info">
                <span class="peer-name">{{ peer.id }}</span>
                <div class="peer-meta">
                  <span class="connection-badge" :class="getConnectionMode(peer.id)">
                    {{ getConnectionLabel(peer.id) }}
                  </span>
                  <span v-if="peer.hasResource" class="resource-badge">📦 有资源</span>
                  <span v-if="getPeerReputation(peer.id) !== null" class="peer-reputation">
                    ⭐ {{ (getPeerReputation(peer.id) * 100).toFixed(0) }}%
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div v-else class="empty-state">
            <p>暂无对等端</p>
            <p class="hint">打开多个浏览器标签页进行测试</p>
          </div>
        </section>

        <section class="card cache-section">
          <h2>💾 本地缓存</h2>
          <div class="cache-stats" v-if="cacheStats">
            <div class="stat-item">
              <span class="stat-value">{{ cacheStats.resourceCount }}</span>
              <span class="stat-label">资源数</span>
            </div>
            <div class="stat-item">
              <span class="stat-value">{{ cacheStats.completeCount }}</span>
              <span class="stat-label">完整资源</span>
            </div>
            <div class="stat-item">
              <span class="stat-value">{{ formatSize(cacheStats.totalSize) }}</span>
              <span class="stat-label">总大小</span>
            </div>
            <div class="stat-item">
              <span class="stat-value">{{ cacheStats.completeness }}%</span>
              <span class="stat-label">完整度</span>
            </div>
          </div>
          <div class="cache-list" v-if="cachedResources.length > 0">
            <div 
              v-for="resource in cachedResources" 
              :key="resource.url" 
              class="cache-item"
            >
              <div class="cache-info">
                <span class="cache-name">{{ getResourceName(resource.url) }}</span>
                <span class="cache-size">{{ formatSize(resource.totalSize) }}</span>
              </div>
              <div class="cache-progress">
                <div class="mini-progress">
                  <div 
                    class="mini-progress-fill" 
                    :style="{ width: (resource.downloadedBlocks / resource.blockCount * 100) + '%' }"
                    :class="{ complete: resource.complete }"
                  ></div>
                </div>
                <span class="cache-blocks">
                  {{ resource.downloadedBlocks }}/{{ resource.blockCount }} 块
                </span>
              </div>
              <div class="cache-actions">
                <button 
                  @click="previewResource(resource)" 
                  class="btn btn-small"
                  :disabled="!resource.complete"
                >
                  预览
                </button>
                <button 
                  @click="publishResource(resource)" 
                  class="btn btn-small btn-success"
                  :disabled="!resource.complete || publishing"
                >
                  {{ publishing && publishingUrl === resource.url ? '发布中...' : '发布' }}
                </button>
                <button 
                  @click="deleteResource(resource.url)" 
                  class="btn btn-small btn-danger"
                >
                  删除
                </button>
              </div>
              <div v-if="resource.shareCode" class="share-code-display">
                <span class="share-label">分享码:</span>
                <span class="share-code">{{ resource.shareCode }}</span>
                <button 
                  @click="copyShareCode(resource.shareCode)" 
                  class="btn btn-small btn-copy"
                >
                  复制
                </button>
              </div>
            </div>
          </div>
          <div v-else class="empty-state">
            <p>暂无缓存资源</p>
          </div>
          <button 
            @click="clearCache" 
            class="btn btn-danger btn-full mt-10"
            v-if="cachedResources.length > 0"
          >
            清空缓存
          </button>
        </section>
      </div>

      <section class="card logs-section">
        <div class="logs-header">
          <h2>📋 日志</h2>
          <button @click="clearLogs" class="btn btn-small">清空</button>
        </div>
        <div class="logs-container" ref="logsContainer">
          <div 
            v-for="(log, index) in logs" 
            :key="index" 
            class="log-item"
            :class="log.type"
          >
            <span class="log-time">{{ log.time }}</span>
            <span class="log-message">{{ log.message }}</span>
          </div>
        </div>
      </section>
    </main>

    <div v-if="showPreview" class="preview-modal" @click.self="closePreview">
      <div class="preview-content">
        <div class="preview-header">
          <h3>资源预览</h3>
          <button @click="closePreview" class="btn btn-small">关闭</button>
        </div>
        <div class="preview-body" v-if="previewData">
          <div v-if="isTextType(previewData.mimeType)" class="text-preview">
            <pre>{{ previewText }}</pre>
          </div>
          <div v-else class="binary-preview">
            <p>文件类型: {{ previewData.mimeType }}</p>
            <p>文件大小: {{ formatSize(previewData.totalSize) }}</p>
            <p>SHA-256: {{ previewData.hash }}</p>
            <button @click="downloadFile" class="btn btn-primary">下载文件</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, onMounted, onUnmounted, watch, nextTick } from 'vue';
import { signalingClient } from './utils/SignalingClient.js';
import { peerManager } from './utils/PeerManager.js';
import { resourceManager } from './utils/ResourceManager.js';
import { cacheStore } from './utils/CacheStore.js';
import { shareApi } from './utils/ShareApi.js';

const resourceUrl = ref('');
const isDownloading = ref(false);
const signalingConnected = ref(false);
const peerId = ref('');
const roomId = ref('');
const currentRoomUrl = ref('');
const roomPeers = ref([]);
const cachedResources = ref([]);
const cacheStats = ref(null);
const logs = ref([]);
const showPreview = ref(false);
const previewData = ref(null);
const previewText = ref('');
const logsContainer = ref(null);

const downloadTab = ref('url');
const shareCodeInput = ref('');
const isResolving = ref(false);
const resolvedResource = ref(null);
const publishing = ref(false);
const publishingUrl = ref('');

const myStats = ref(null);
const peerReputations = ref(new Map());
const peerConnectionStates = ref(new Map());

const currentResource = reactive({
  name: '',
  totalSize: 0,
  blockCount: 0,
  downloadedBlocks: 0,
  progress: 0,
  source: '',
  downloadSpeed: 0,
  estimatedTime: null,
  resumed: false
});

function addLog(message, type = 'info') {
  const time = new Date().toLocaleTimeString();
  logs.value.unshift({ time, message, type });
  if (logs.value.length > 100) {
    logs.value.pop();
  }
  nextTick(() => {
    if (logsContainer.value) {
      logsContainer.value.scrollTop = 0;
    }
  });
}

function clearLogs() {
  logs.value = [];
}

function formatSize(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function formatTime(seconds) {
  if (!seconds || seconds <= 0) return '--';
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
  return `${Math.floor(seconds / 3600)} 小时 ${Math.floor((seconds % 3600) / 60)} 分`;
}

function getResourceName(url) {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    return pathname.substring(pathname.lastIndexOf('/') + 1) || url;
  } catch {
    return url;
  }
}

function isPeerConnected(id) {
  return peerManager.getConnectedPeers().includes(id);
}

function getConnectionState(peerId) {
  return peerManager.getPeerConnectionState(peerId);
}

function getConnectionMode(peerId) {
  const state = getConnectionState(peerId);
  return state.mode || 'disconnected';
}

function getConnectionLabel(peerId) {
  const state = getConnectionState(peerId);
  if (!state.isConnected) {
    if (state.state === 'connecting') return '连接中...';
    return '未连接';
  }
  return state.mode === 'direct' ? '⚡ 直连' : '🔄 中继';
}

function getConnectionStateClass(peerId) {
  const state = getConnectionState(peerId);
  if (state.state === 'connecting') return 'connecting';
  if (state.isConnected) {
    return state.mode === 'direct' ? 'connected-direct' : 'connected-relay';
  }
  return 'disconnected';
}

function getPeerReputation(peerId) {
  const rep = peerReputations.value.get(peerId);
  return rep !== undefined ? rep : null;
}

function getReputationClass(score) {
  if (score >= 0.8) return 'excellent';
  if (score >= 0.6) return 'good';
  if (score >= 0.3) return 'fair';
  return 'poor';
}

function updateMyStats() {
  resourceManager.getStats().then(stats => {
    myStats.value = stats.myStats;
  });
}

function updatePeerConnectionStates() {
  const states = new Map();
  for (const peer of roomPeers.value) {
    states.set(peer.id, peerManager.getPeerConnectionState(peer.id));
  }
  peerConnectionStates.value = states;
}

function updatePeerReputations() {
  const reputations = resourceManager.getPeerReputations();
  const map = new Map();
  for (const rep of reputations) {
    map.set(rep.peerId, rep.score);
  }
  peerReputations.value = map;
}

function isTextType(mimeType) {
  return mimeType && (
    mimeType.startsWith('text/') || 
    mimeType.includes('javascript') || 
    mimeType.includes('json') ||
    mimeType.includes('xml') ||
    mimeType.includes('css')
  );
}

async function handleDownload() {
  if (!resourceUrl.value.trim() || isDownloading.value) return;

  const url = resourceUrl.value.trim();
  isDownloading.value = true;
  
  currentResource.name = getResourceName(url);
  currentResource.progress = 0;
  currentResource.downloadedBlocks = 0;
  currentResource.source = '';
  currentResource.downloadSpeed = 0;
  currentResource.estimatedTime = null;
  currentResource.resumed = false;

  addLog(`开始下载: ${url}`, 'info');

  try {
    const hasResource = await cacheStore.hasResource(url);
    const existingResource = await cacheStore.getResource(url);
    const bitfield = existingResource?.blockMap;
    const blockCount = existingResource?.blockCount;
    
    if (existingResource && !hasResource) {
      currentResource.resumed = true;
      currentResource.downloadedBlocks = existingResource.blockMap.filter(b => b).length;
      addLog(`检测到未完成下载，从块 ${currentResource.downloadedBlocks} 继续`, 'info');
    }
    
    const joinResponse = await signalingClient.joinRoom(url, hasResource, bitfield, blockCount);
    
    roomId.value = joinResponse.roomId;
    currentRoomUrl.value = url;
    roomPeers.value = joinResponse.roomInfo.peers.filter(p => p.id !== peerId.value);
    
    addLog(`加入房间: ${joinResponse.roomId}`, 'success');
    addLog(`房间内对等端: ${roomPeers.value.length} 个`, 'info');

    if (joinResponse.bitfieldStats) {
      addLog(`Tracker统计: ${joinResponse.bitfieldStats.totalPeers} 个对等端持有资源`, 'info');
    }

    for (const peer of roomPeers.value) {
      if (peer.id !== peerId.value) {
        addLog(`尝试连接到对等端: ${peer.id}`, 'info');
        try {
          await peerManager.connectToPeer(peer.id, peerId.value);
        } catch (e) {
          addLog(`连接到 ${peer.id} 失败: ${e.message}`, 'error');
        }
      }
    }

    const result = await resourceManager.downloadResource(url);
    
    currentResource.progress = 100;
    currentResource.totalSize = result.totalSize;
    currentResource.blockCount = result.blockCount;
    currentResource.downloadedBlocks = currentResource.blockCount;
    currentResource.estimatedTime = 0;
    
    addLog(`下载完成! 大小: ${formatSize(result.totalSize)}, SHA-256: ${result.hash.substring(0, 16)}...`, 'success');
    
    signalingClient.updateResourceStatus(true);
    await refreshCache();

  } catch (error) {
    addLog(`下载失败: ${error.message}`, 'error');
    console.error(error);
  } finally {
    isDownloading.value = false;
  }
}

function onDownloadProgress(data) {
  if (data.resourceUrl === resourceUrl.value.trim()) {
    currentResource.progress = parseFloat(data.progress);
    currentResource.blockCount = data.blockCount;
    currentResource.downloadedBlocks = data.downloadedBlocks || (data.blockIndex + 1);
    currentResource.source = data.source;
    
    if (data.downloadSpeed !== undefined) {
      currentResource.downloadSpeed = data.downloadSpeed;
    }
    if (data.estimatedTime !== undefined) {
      currentResource.estimatedTime = data.estimatedTime;
    }
    if (data.totalSize) {
      currentResource.totalSize = data.totalSize;
    }
  }
}

async function refreshCache() {
  cachedResources.value = await resourceManager.getAllResources();
  cacheStats.value = await resourceManager.getStats();
}

async function previewResource(resource) {
  try {
    const result = await cacheStore.assembleResource(resource.url);
    previewData.value = result;
    
    if (isTextType(result.mimeType)) {
      const decoder = new TextDecoder();
      previewText.value = decoder.decode(result.data);
      if (previewText.value.length > 10000) {
        previewText.value = previewText.value.substring(0, 10000) + '\n\n... (内容已截断)';
      }
    }
    
    showPreview.value = true;
  } catch (error) {
    addLog(`预览失败: ${error.message}`, 'error');
  }
}

function closePreview() {
  showPreview.value = false;
  previewData.value = null;
  previewText.value = '';
}

function downloadFile() {
  if (!previewData.value) return;
  
  const blob = new Blob([previewData.value.data], { type: previewData.value.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = getResourceName(currentRoomUrl.value || resourceUrl.value);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function publishResource(resource) {
  if (!resource.complete || !peerId.value) return;

  publishing.value = true;
  publishingUrl.value = resource.url;
  addLog(`正在发布资源: ${getResourceName(resource.url)}`, 'info');

  try {
    const result = await shareApi.publishResource(
      resource.url,
      getResourceName(resource.url),
      resource.totalSize,
      resource.hash,
      peerId.value
    );

    if (result.success) {
      resource.shareCode = result.code;
      addLog(`发布成功! 分享码: ${result.code}`, 'success');
    } else {
      addLog(`发布失败: ${result.error}`, 'error');
    }
  } catch (error) {
    addLog(`发布失败: ${error.message}`, 'error');
  } finally {
    publishing.value = false;
    publishingUrl.value = '';
  }
}

async function handleResolveCode() {
  const code = shareCodeInput.value.trim();
  if (!code) return;

  isResolving.value = true;
  resolvedResource.value = null;
  addLog(`正在解析分享码: ${code}`, 'info');

  try {
    const result = await shareApi.resolveShareCode(code);
    
    if (result.success) {
      resolvedResource.value = result;
      addLog(`解析成功! 发现 ${result.onlinePeers} 个在线对等端`, 'success');
    } else {
      addLog(`解析失败: ${result.error}`, 'error');
    }
  } catch (error) {
    addLog(`解析失败: ${error.message}`, 'error');
  } finally {
    isResolving.value = false;
  }
}

async function downloadResolvedResource() {
  if (!resolvedResource.value) return;

  resourceUrl.value = resolvedResource.value.resourceUrl;
  resolvedResource.value = null;
  shareCodeInput.value = '';
  
  await handleDownload();
}

function copyShareCode(code) {
  navigator.clipboard.writeText(code).then(() => {
    addLog(`分享码已复制: ${code}`, 'success');
  }).catch((error) => {
    addLog(`复制失败: ${error.message}`, 'error');
  });
}

async function deleteResource(url) {
  if (confirm('确定要删除这个资源吗?')) {
    try {
      await resourceManager.deleteResource(url);
      await refreshCache();
      addLog(`已删除资源: ${getResourceName(url)}`, 'success');
    } catch (error) {
      addLog(`删除失败: ${error.message}`, 'error');
    }
  }
}

async function clearCache() {
  if (confirm('确定要清空所有缓存吗?')) {
    try {
      await resourceManager.clearCache();
      await refreshCache();
      addLog('缓存已清空', 'success');
    } catch (error) {
      addLog(`清空缓存失败: ${error.message}`, 'error');
    }
  }
}

async function init() {
  addLog('正在连接信令服务器...', 'info');
  
  signalingClient.on('connected', ({ peerId: id }) => {
    signalingConnected.value = true;
    peerId.value = id;
    addLog(`信令服务器已连接，ID: ${id}`, 'success');
  });

  signalingClient.on('disconnected', () => {
    signalingConnected.value = false;
    peerId.value = '';
    addLog('与信令服务器断开连接', 'error');
  });

  signalingClient.on('peer-joined', ({ peerId: id, hasResource, roomInfo }) => {
    roomPeers.value = roomInfo.peers.filter(p => p.id !== peerId.value);
    addLog(`对等端加入: ${id} ${hasResource ? '(有资源)' : ''}`, 'info');
  });

  signalingClient.on('peer-left', ({ peerId: id, roomInfo }) => {
    roomPeers.value = roomInfo.peers.filter(p => p.id !== peerId.value);
    addLog(`对等端离开: ${id}`, 'warning');
  });

  signalingClient.on('peer-status-updated', ({ peerId: id, hasResource, roomInfo }) => {
    roomPeers.value = roomInfo.peers.filter(p => p.id !== peerId.value);
    addLog(`对等端 ${id} 状态更新: ${hasResource ? '有资源' : '无资源'}`, 'info');
  });

  peerManager.on('peer-connected', ({ peerId: id, mode }) => {
    addLog(`P2P连接已建立: ${id} (${mode === 'direct' ? '直连' : '中继'})`, 'success');
    updatePeerConnectionStates();
    updatePeerReputations();
    updateMyStats();
  });

  peerManager.on('peer-disconnected', ({ peerId: id }) => {
    addLog(`P2P连接已断开: ${id}`, 'warning');
    updatePeerConnectionStates();
  });

  peerManager.on('peer-connection-state-change', ({ peerId: id, state, mode }) => {
    console.log(`Peer ${id} connection state: ${state}, mode: ${mode}`);
    updatePeerConnectionStates();
  });

  peerManager.on('peer-connection-failed', ({ peerId: id, reason }) => {
    addLog(`P2P连接失败: ${id} (${reason})`, 'warning');
    updatePeerConnectionStates();
  });

  peerManager.on('block-request', ({ peerId: id, blockIndex }) => {
    addLog(`收到块请求: ${blockIndex} 来自 ${id}`, 'info');
  });

  peerManager.on('block-response', ({ peerId: id, blockIndex }) => {
    addLog(`收到块响应: ${blockIndex} 来自 ${id}`, 'success');
    updateMyStats();
    updatePeerReputations();
  });

  resourceManager.on('peer-reputation', ({ peerId: id, stats }) => {
    updatePeerReputations();
  });

  resourceManager.on('download-progress', onDownloadProgress);
  resourceManager.on('block-received', ({ blockIndex, source }) => {
    addLog(`块 ${blockIndex} 已下载 (${source === 'peer' ? 'P2P' : '服务器'})`, 'info');
  });

  try {
    await signalingClient.connect();
    await refreshCache();
    addLog('系统初始化完成', 'success');
  } catch (error) {
    addLog(`初始化失败: ${error.message}`, 'error');
  }
}

onMounted(() => {
  init();
});

onUnmounted(() => {
  resourceManager.off('download-progress', onDownloadProgress);
  peerManager.closeAll();
  signalingClient.disconnect();
});
</script>

<style scoped>
.app {
  min-height: 100vh;
  padding: 20px;
}

.header {
  text-align: center;
  color: white;
  margin-bottom: 30px;
}

.header h1 {
  font-size: 2.5rem;
  margin-bottom: 10px;
  text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.2);
}

.subtitle {
  font-size: 1.1rem;
  opacity: 0.9;
  margin-bottom: 20px;
}

.status-bar {
  display: flex;
  justify-content: center;
  gap: 30px;
  flex-wrap: wrap;
}

.status {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  background: rgba(255, 255, 255, 0.2);
  border-radius: 20px;
  font-size: 0.9rem;
}

.status.connected .dot {
  background: #4ade80;
}

.dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #f87171;
  animation: pulse 2s infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.peer-id {
  font-family: monospace;
  font-size: 0.85rem;
  opacity: 0.9;
}

.main {
  max-width: 1200px;
  margin: 0 auto;
}

.card {
  background: white;
  border-radius: 16px;
  padding: 24px;
  margin-bottom: 20px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.1);
}

.card h2 {
  margin-bottom: 16px;
  color: #1f2937;
  font-size: 1.3rem;
}

.download-section {
  margin-bottom: 20px;
}

.input-group {
  display: flex;
  gap: 12px;
  margin-bottom: 20px;
}

.url-input {
  flex: 1;
  padding: 14px 18px;
  border: 2px solid #e5e7eb;
  border-radius: 10px;
  font-size: 1rem;
  transition: all 0.3s;
}

.url-input:focus {
  outline: none;
  border-color: #667eea;
  box-shadow: 0 0 0 3px rgba(102, 126, 234, 0.1);
}

.url-input:disabled {
  background: #f3f4f6;
}

.btn {
  padding: 14px 28px;
  border: none;
  border-radius: 10px;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.3s;
}

.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.btn-primary {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
}

.btn-primary:hover:not(:disabled) {
  transform: translateY(-2px);
  box-shadow: 0 6px 20px rgba(102, 126, 234, 0.4);
}

.btn-danger {
  background: #ef4444;
  color: white;
}

.btn-danger:hover:not(:disabled) {
  background: #dc2626;
}

.btn-small {
  padding: 8px 14px;
  font-size: 0.85rem;
}

.btn-full {
  width: 100%;
}

.mt-10 {
  margin-top: 10px;
}

.download-info {
  background: #f9fafb;
  border-radius: 10px;
  padding: 16px;
}

.resource-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.resource-name {
  font-weight: 600;
  color: #1f2937;
}

.resource-size {
  color: #6b7280;
  font-size: 0.9rem;
}

.progress-container {
  margin-bottom: 8px;
}

.progress-bar {
  width: 100%;
  height: 12px;
  background: #e5e7eb;
  border-radius: 6px;
  overflow: hidden;
  margin-bottom: 8px;
}

.progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #667eea, #764ba2);
  border-radius: 6px;
  transition: width 0.3s ease;
}

.progress-fill.from-peer {
  background: linear-gradient(90deg, #10b981, #059669);
}

.progress-details {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.progress-text {
  font-size: 0.85rem;
  color: #6b7280;
  font-weight: 600;
}

.download-speed {
  font-size: 0.85rem;
  color: #667eea;
  font-weight: 600;
}

.estimated-time {
  font-size: 0.85rem;
  color: #10b981;
  font-weight: 600;
}

.block-info {
  font-size: 0.85rem;
  color: #6b7280;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.block-info span:last-child {
  color: #10b981;
  font-weight: 600;
}

.grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-bottom: 20px;
}

@media (max-width: 768px) {
  .grid {
    grid-template-columns: 1fr;
  }
}

.room-info {
  display: flex;
  justify-content: space-between;
  padding: 10px 14px;
  background: #f3f4f6;
  border-radius: 8px;
  margin-bottom: 12px;
  font-size: 0.85rem;
  color: #4b5563;
  font-family: monospace;
}

.peers-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.my-stats {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 8px;
  padding: 12px;
  margin-bottom: 16px;
  color: white;
}

.my-stats .stat-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
  font-size: 0.85rem;
}

.my-stats .stat-label {
  opacity: 0.9;
}

.reputation-score {
  font-weight: bold;
  font-size: 1rem;
}

.reputation-score.excellent {
  color: #34d399;
}

.reputation-score.good {
  color: #60a5fa;
}

.reputation-score.fair {
  color: #fbbf24;
}

.reputation-score.poor {
  color: #f87171;
}

.peer-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  background: #f9fafb;
  border-radius: 8px;
  border: 2px solid transparent;
  transition: all 0.3s;
}

.peer-item.connected {
  border-color: #10b981;
  background: #ecfdf5;
}

.peer-item.has-resource {
  background: #f0fdf4;
}

.peer-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #fbbf24;
  flex-shrink: 0;
}

.peer-dot.connecting {
  background: #fbbf24;
  animation: pulse 1.5s infinite;
}

.peer-dot.connected-direct {
  background: #10b981;
  box-shadow: 0 0 8px #10b981;
}

.peer-dot.connected-relay {
  background: #667eea;
  box-shadow: 0 0 8px #667eea;
}

.peer-dot.disconnected {
  background: #ef4444;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.peer-info {
  flex: 1;
  min-width: 0;
}

.peer-name {
  font-family: monospace;
  font-size: 0.85rem;
  color: #374151;
  display: block;
  margin-bottom: 4px;
}

.peer-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

.connection-badge {
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 0.7rem;
  font-weight: 600;
}

.connection-badge.direct {
  background: #d1fae5;
  color: #065f46;
}

.connection-badge.relay {
  background: #e0e7ff;
  color: #3730a3;
}

.connection-badge.connecting {
  background: #fef3c7;
  color: #92400e;
}

.connection-badge.disconnected {
  background: #fee2e2;
  color: #991b1b;
}

.peer-reputation {
  font-size: 0.75rem;
  color: #6b7280;
  font-weight: 600;
}

.resource-badge {
  padding: 2px 8px;
  background: #10b981;
  color: white;
  border-radius: 10px;
  font-size: 0.7rem;
}

.cache-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}

.stat-item {
  text-align: center;
  padding: 12px;
  background: #f9fafb;
  border-radius: 8px;
}

.stat-value {
  display: block;
  font-size: 1.3rem;
  font-weight: 700;
  color: #667eea;
}

.stat-label {
  font-size: 0.75rem;
  color: #6b7280;
}

.cache-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 300px;
  overflow-y: auto;
}

.cache-item {
  padding: 12px 14px;
  background: #f9fafb;
  border-radius: 8px;
}

.cache-info {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.cache-name {
  font-weight: 600;
  color: #1f2937;
  font-size: 0.9rem;
  word-break: break-all;
}

.cache-size {
  font-size: 0.85rem;
  color: #6b7280;
}

.cache-progress {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.mini-progress {
  flex: 1;
  height: 6px;
  background: #e5e7eb;
  border-radius: 3px;
  overflow: hidden;
}

.mini-progress-fill {
  height: 100%;
  background: #667eea;
  border-radius: 3px;
  transition: width 0.3s;
}

.mini-progress-fill.complete {
  background: #10b981;
}

.cache-blocks {
  font-size: 0.75rem;
  color: #6b7280;
  min-width: 80px;
  text-align: right;
}

.cache-actions {
  display: flex;
  gap: 8px;
}

.empty-state {
  text-align: center;
  padding: 30px;
  color: #9ca3af;
}

.empty-state p {
  margin: 4px 0;
}

.empty-state .hint {
  font-size: 0.8rem;
}

.logs-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.logs-container {
  max-height: 300px;
  overflow-y: auto;
  background: #1f2937;
  border-radius: 8px;
  padding: 12px;
}

.log-item {
  display: flex;
  gap: 12px;
  padding: 6px 0;
  font-size: 0.85rem;
  font-family: 'Consolas', 'Monaco', monospace;
  border-bottom: 1px solid #374151;
}

.log-item:last-child {
  border-bottom: none;
}

.log-time {
  color: #6b7280;
  min-width: 80px;
}

.log-message {
  color: #d1d5db;
  word-break: break-all;
}

.log-item.success .log-message {
  color: #4ade80;
}

.log-item.error .log-message {
  color: #f87171;
}

.log-item.warning .log-message {
  color: #fbbf24;
}

.preview-modal {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 20px;
}

.preview-content {
  background: white;
  border-radius: 16px;
  max-width: 800px;
  width: 100%;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.preview-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 20px 24px;
  border-bottom: 1px solid #e5e7eb;
}

.preview-header h3 {
  margin: 0;
  color: #1f2937;
}

.preview-body {
  padding: 24px;
  overflow-y: auto;
}

.text-preview {
  background: #1f2937;
  color: #d1d5db;
  padding: 16px;
  border-radius: 8px;
  overflow-x: auto;
  font-size: 0.85rem;
  line-height: 1.5;
}

.text-preview pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
}

.binary-preview {
  text-align: center;
  padding: 20px;
}

.binary-preview p {
  margin: 10px 0;
  color: #4b5563;
}

.tabs {
  display: flex;
  gap: 10px;
  margin-bottom: 16px;
}

.tab-btn {
  padding: 10px 20px;
  border: 2px solid #e5e7eb;
  background: white;
  border-radius: 8px;
  cursor: pointer;
  font-weight: 600;
  color: #6b7280;
  transition: all 0.3s;
}

.tab-btn:hover {
  border-color: #667eea;
  color: #667eea;
}

.tab-btn.active {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-color: transparent;
  color: white;
}

.tab-content {
  display: block;
}

.resolved-info {
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 10px;
  padding: 16px;
  margin-top: 16px;
}

.resolved-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}

.resolved-name {
  font-weight: 600;
  color: #166534;
  font-size: 1.05rem;
}

.resolved-peers {
  background: #10b981;
  color: white;
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 0.8rem;
  font-weight: 600;
}

.resolved-details {
  display: flex;
  gap: 20px;
  font-size: 0.85rem;
  color: #065f46;
}

.btn-success {
  background: #10b981;
  color: white;
}

.btn-success:hover:not(:disabled) {
  background: #059669;
}

.btn-copy {
  background: #667eea;
  color: white;
  padding: 4px 10px;
  font-size: 0.75rem;
}

.share-code-display {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: #fef3c7;
  border-radius: 6px;
  margin-top: 10px;
}

.share-label {
  font-size: 0.8rem;
  color: #92400e;
  font-weight: 600;
}

.share-code {
  font-family: monospace;
  font-size: 0.95rem;
  font-weight: 700;
  color: #78350f;
  letter-spacing: 1px;
}
</style>
