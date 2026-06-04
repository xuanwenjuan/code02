import { CONFIG, MESSAGE_TYPES } from '../config.js';
import { peerManager } from './PeerManager.js';
import { cacheStore } from './CacheStore.js';
import { signalingClient } from './SignalingClient.js';
import { reputationManager } from './ReputationManager.js';

export class ResourceManager {
  constructor() {
    this.downloads = new Map();
    this.listeners = new Map();
    this.peerBitfields = new Map();
    this.expectedHashes = new Map();
    this.blockHashes = new Map();
    this._setupListeners();
    reputationManager.recordSessionStart();
  }

  _setupListeners() {
    peerManager.on('block-request', async (message) => {
      await this._handleBlockRequest(message);
    });

    peerManager.on('block-response', (message) => {
      this._handleBlockResponse(message);
    });

    peerManager.on('have-block', (message) => {
      this._handleHaveBlock(message);
    });

    peerManager.on('bitfield', (message) => {
      this._handleBitfield(message);
    });

    peerManager.on('bitfield-request', (message) => {
      this._handleBitfieldRequest(message);
    });

    peerManager.on('resource-info-request', async (message) => {
      await this._handleResourceInfoRequest(message);
    });

    peerManager.on('resource-info', (message) => {
      this._handleResourceInfo(message);
    });

    peerManager.on('reputation-request', async (message) => {
      await this._handleReputationRequest(message);
    });

    peerManager.on('reputation-response', (message) => {
      this._handleReputationResponse(message);
    });

    peerManager.on('peer-connected', async ({ peerId }) => {
      console.log('Peer connected, sending resource info and bitfield');
      
      for (const [resourceUrl, download] of this.downloads.entries()) {
        if (download.resourceInfo) {
          peerManager.sendResourceInfo(
            peerId,
            resourceUrl,
            download.resourceInfo.totalSize,
            download.resourceInfo.blockCount,
            download.resourceInfo.hash,
            download.resourceInfo.mimeType
          );
          
          const bitfield = await cacheStore.getBitfield(resourceUrl);
          if (bitfield) {
            peerManager.sendBitfield(peerId, resourceUrl, bitfield, download.resourceInfo.blockCount);
          }
        }
      }

      peerManager.sendReputationRequest(peerId);
    });

    peerManager.on('peer-disconnected', ({ peerId }) => {
      reputationManager.updatePeerReputation(peerId, 'disconnect');
    });

    signalingClient.on('bitfield-updated', (data) => {
      if (data.stats) {
        console.log('Received global bitfield stats:', data.stats);
        this.emit('tracker-stats', data.stats);
      }
    });

    window.addEventListener('beforeunload', () => {
      reputationManager.recordDisconnect();
    });
  }

  async hashData(data) {
    const buffer = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async verifyBlockHash(blockData, expectedHash) {
    let hash = 0;
    for (let i = 0; i < blockData.length; i++) {
      hash = ((hash << 5) - hash) + blockData[i];
      hash = hash & hash;
    }
    return hash.toString(16) === expectedHash;
  }

  async _verifyResourceIntegrity(resourceUrl) {
    console.log(`Verifying integrity for: ${resourceUrl}`);
    
    const resource = await cacheStore.getResource(resourceUrl);
    if (!resource || !resource.blockMap.every(b => b)) {
      console.log('Resource incomplete, skipping integrity check');
      return { valid: false, missingBlocks: [], invalidBlocks: [] };
    }

    const assembled = await cacheStore.assembleResource(resourceUrl);
    const actualHash = await this.hashData(assembled.data);
    
    console.log(`Expected hash: ${resource.hash}`);
    console.log(`Actual hash:   ${actualHash}`);

    if (actualHash === resource.hash) {
      console.log('Resource integrity verified successfully');
      return { valid: true, missingBlocks: [], invalidBlocks: [] };
    }

    console.warn('Resource integrity check failed! Checking individual blocks...');
    
    const invalidBlocks = [];
    for (let i = 0; i < resource.blockCount; i++) {
      const block = await cacheStore.getBlock(resourceUrl, i);
      if (!block) {
        console.log(`Block ${i} missing during integrity check`);
        continue;
      }
      
      if (this.blockHashes.has(`${resourceUrl}-${i}`)) {
        const expectedHash = this.blockHashes.get(`${resourceUrl}-${i}`);
        if (!await this.verifyBlockHash(block.data, expectedHash)) {
          invalidBlocks.push(i);
          console.log(`Block ${i} hash mismatch`);
        }
      }
    }

    return {
      valid: false,
      missingBlocks: [],
      invalidBlocks,
      actualHash,
      expectedHash: resource.hash
    };
  }

  async _redownloadInvalidBlocks(resourceUrl, invalidBlocks, blockCount) {
    console.log(`Redownloading ${invalidBlocks.length} invalid blocks...`);
    
    for (const blockIndex of invalidBlocks) {
      await cacheStore.deleteBlock(resourceUrl, blockIndex);
    }

    await this._downloadMissingBlocksRarestFirst(resourceUrl, invalidBlocks, blockCount);
  }

  _calculateBlockRarity(resourceUrl, blockCount) {
    const rarity = new Array(blockCount).fill(0);
    
    for (const [peerId, bitfield] of this.peerBitfields.entries()) {
      if (bitfield.resourceUrl === resourceUrl && bitfield.data) {
        for (let i = 0; i < Math.min(blockCount, bitfield.data.length); i++) {
          if (bitfield.data[i]) {
            rarity[i]++;
          }
        }
      }
    }
    
    return rarity;
  }

  async fetchResourceFromServer(resourceUrl, startBlock = 0) {
    console.log(`Fetching resource from server: ${resourceUrl}`);
    const response = await fetch(resourceUrl);
    
    if (!response.ok) {
      throw new Error(`Failed to fetch resource: ${response.statusText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const mimeType = response.headers.get('content-type') || 'application/octet-stream';
    const hash = await this.hashData(arrayBuffer);
    const totalSize = arrayBuffer.byteLength;
    const blockCount = Math.ceil(totalSize / CONFIG.CHUNK_SIZE);

    const existingResource = await cacheStore.getResource(resourceUrl);
    if (!existingResource) {
      const resourceInfo = {
        url: resourceUrl,
        hash,
        totalSize,
        blockCount,
        mimeType
      };
      await cacheStore.saveResource(resourceInfo);
    }

    this.expectedHashes.set(resourceUrl, hash);

    const bitfield = await cacheStore.getBitfield(resourceUrl);
    let downloadedCount = startBlock;

    for (let i = startBlock; i < blockCount; i++) {
      if (bitfield && bitfield[i]) {
        continue;
      }
      
      const start = i * CONFIG.CHUNK_SIZE;
      const end = Math.min(start + CONFIG.CHUNK_SIZE, totalSize);
      const chunk = arrayBuffer.slice(start, end);
      await cacheStore.saveBlock(resourceUrl, i, chunk);
      
      downloadedCount++;
      
      this.emit('download-progress', {
        resourceUrl,
        blockIndex: i,
        blockCount,
        progress: ((i + 1) / blockCount * 100).toFixed(2),
        source: 'server',
        downloadedBlocks: downloadedCount,
        remainingBlocks: blockCount - downloadedCount
      });

      signalingClient.sendHaveBlock(i);
      peerManager.broadcastHaveBlock(resourceUrl, i);
    }

    signalingClient.updateResourceStatus(true);
    peerManager.broadcastResourceInfo(resourceUrl, totalSize, blockCount, hash, mimeType);
    
    const finalBitfield = await cacheStore.getBitfield(resourceUrl);
    peerManager.broadcastBitfield(resourceUrl, finalBitfield, blockCount);

    console.log(`Resource downloaded from server and saved: ${resourceUrl}`);
    
    return {
      data: arrayBuffer,
      url: resourceUrl,
      hash,
      totalSize,
      blockCount,
      mimeType
    };
  }

  async downloadResource(resourceUrl) {
    if (this.downloads.has(resourceUrl)) {
      return this.downloads.get(resourceUrl).promise;
    }

    const downloadPromise = this._downloadResourceInternal(resourceUrl);
    this.downloads.set(resourceUrl, {
      promise: downloadPromise,
      resourceInfo: null,
      pendingRequests: new Map(),
      availableBlocks: new Map(),
      requestedBlocks: new Set(),
      startBlock: 0,
      startTime: Date.now(),
      downloadedCount: 0,
      integrityVerified: false
    });

    try {
      const result = await downloadPromise;
      return result;
    } finally {
      this.downloads.delete(resourceUrl);
    }
  }

  async _downloadResourceInternal(resourceUrl) {
    console.log(`Starting download for: ${resourceUrl}`);
    
    const existingResource = await cacheStore.getResource(resourceUrl);
    if (existingResource && existingResource.blockMap.every(b => b)) {
      const integrityResult = await this._verifyResourceIntegrity(resourceUrl);
      if (integrityResult.valid) {
        console.log('Resource already cached and verified, assembling...');
        const assembled = await cacheStore.assembleResource(resourceUrl);
        signalingClient.updateResourceStatus(true);
        return assembled;
      } else if (integrityResult.invalidBlocks.length > 0) {
        console.log(`Found ${integrityResult.invalidBlocks.length} invalid blocks, redownloading...`);
        await this._redownloadInvalidBlocks(
          resourceUrl, 
          integrityResult.invalidBlocks, 
          existingResource.blockCount
        );
      }
    }

    const download = this.downloads.get(resourceUrl);
    
    const peersWithResource = this._getPeersWithResource();
    console.log(`Peers with resource: ${peersWithResource.length}`);

    for (const peerId of peersWithResource) {
      peerManager.sendBitfieldRequest(peerId, resourceUrl);
    }

    await new Promise(resolve => setTimeout(resolve, 1000));

    if (peersWithResource.length === 0) {
      console.log('No peers with resource, fetching from server...');
      const result = await this.fetchResourceFromServer(resourceUrl, download.startBlock);
      
      const integrityCheck = await this._verifyResourceIntegrity(resourceUrl);
      if (!integrityCheck.valid && integrityCheck.invalidBlocks.length > 0) {
        console.error('Server downloaded resource failed integrity check!');
        throw new Error('Resource integrity check failed after server download');
      }
      
      download.integrityVerified = true;
      return result;
    }

    await this._requestResourceInfo(resourceUrl, peersWithResource);
    
    const resourceInfo = download.resourceInfo;
    if (!resourceInfo) {
      console.log('Could not get resource info from peers, fetching from server...');
      return await this.fetchResourceFromServer(resourceUrl, download.startBlock);
    }

    this.expectedHashes.set(resourceUrl, resourceInfo.hash);

    if (!existingResource) {
      await cacheStore.saveResource({
        url: resourceUrl,
        ...resourceInfo
      });
    }

    const bitfield = await cacheStore.getBitfield(resourceUrl);
    const missingBlocks = [];
    
    for (let i = 0; i < resourceInfo.blockCount; i++) {
      if (!bitfield || !bitfield[i]) {
        missingBlocks.push(i);
      } else {
        download.availableBlocks.set(i, true);
        download.downloadedCount++;
      }
    }

    download.startBlock = download.downloadedCount;
    
    console.log(`Missing blocks: ${missingBlocks.length}/${resourceInfo.blockCount} (resuming from ${download.startBlock})`);

    if (missingBlocks.length === 0) {
      const integrityCheck = await this._verifyResourceIntegrity(resourceUrl);
      if (!integrityCheck.valid && integrityCheck.invalidBlocks.length > 0) {
        console.log(`Found ${integrityCheck.invalidBlocks.length} invalid blocks in cache`);
        missingBlocks.push(...integrityCheck.invalidBlocks);
        for (const blockIndex of integrityCheck.invalidBlocks) {
          download.availableBlocks.delete(blockIndex);
          await cacheStore.deleteBlock(resourceUrl, blockIndex);
        }
        await this._downloadMissingBlocksRarestFirst(resourceUrl, missingBlocks, resourceInfo.blockCount);
      }
      
      signalingClient.updateResourceStatus(true);
      download.integrityVerified = true;
      return await cacheStore.assembleResource(resourceUrl);
    }

    const myBitfield = await cacheStore.getBitfield(resourceUrl);
    if (myBitfield) {
      signalingClient.sendUpdateBitfield(myBitfield, resourceInfo.blockCount);
      peerManager.broadcastBitfield(resourceUrl, myBitfield, resourceInfo.blockCount);
    }

    await this._downloadMissingBlocksRarestFirst(resourceUrl, missingBlocks, resourceInfo.blockCount);

    const hasAllBlocks = (await cacheStore.getResource(resourceUrl)).blockMap.every(b => b);
    if (!hasAllBlocks) {
      console.log('Still missing blocks after P2P download, fetching from server...');
      const result = await this.fetchResourceFromServer(resourceUrl);
      download.integrityVerified = true;
      return result;
    }

    const integrityResult = await this._verifyResourceIntegrity(resourceUrl);
    if (!integrityResult.valid && integrityResult.invalidBlocks.length > 0) {
      console.log(`Integrity check failed, redownloading ${integrityResult.invalidBlocks.length} blocks...`);
      
      for (const peerId of Object.keys(integrityResult.failedPeers || {})) {
        reputationManager.updatePeerReputation(peerId, 'invalid_block');
      }
      
      await this._redownloadInvalidBlocks(
        resourceUrl, 
        integrityResult.invalidBlocks, 
        resourceInfo.blockCount
      );

      const finalCheck = await this._verifyResourceIntegrity(resourceUrl);
      if (!finalCheck.valid) {
        console.error('Integrity check still failed after redownload, falling back to server...');
        const result = await this.fetchResourceFromServer(resourceUrl);
        download.integrityVerified = true;
        return result;
      }
    }

    download.integrityVerified = true;
    signalingClient.updateResourceStatus(true);
    peerManager.broadcastResourceInfo(
      resourceUrl,
      resourceInfo.totalSize,
      resourceInfo.blockCount,
      resourceInfo.hash,
      resourceInfo.mimeType
    );

    const finalBitfield = await cacheStore.getBitfield(resourceUrl);
    peerManager.broadcastBitfield(resourceUrl, finalBitfield, resourceInfo.blockCount);

    return await cacheStore.assembleResource(resourceUrl);
  }

  _getPeersWithResource() {
    const connections = peerManager.getAllConnections();
    return connections
      .filter(c => c.isConnected)
      .map(c => c.peerId);
  }

  _getPeersWithBlock(resourceUrl, blockIndex) {
    const peers = [];
    for (const [peerId, bitfield] of this.peerBitfields.entries()) {
      if (bitfield.resourceUrl === resourceUrl && 
          bitfield.data && 
          bitfield.data[blockIndex]) {
        peers.push(peerId);
      }
    }
    return reputationManager.sortPeersByReputation(peers);
  }

  async _requestResourceInfo(resourceUrl, peers) {
    const download = this.downloads.get(resourceUrl);
    if (!download) return;

    const sortedPeers = reputationManager.sortPeersByReputation(peers);
    
    let resolved = false;
    const timeout = setTimeout(() => {
      if (!resolved) {
        console.log('Resource info request timed out');
        resolved = true;
      }
    }, 5000);

    for (const peerId of sortedPeers) {
      if (resolved) break;
      peerManager.sendResourceInfoRequest(peerId, resourceUrl);
      await new Promise(resolve => setTimeout(resolve, 500));
      if (download.resourceInfo) {
        resolved = true;
        clearTimeout(timeout);
        break;
      }
    }
  }

  async _downloadMissingBlocksRarestFirst(resourceUrl, missingBlocks, blockCount) {
    const download = this.downloads.get(resourceUrl);
    if (!download) return;

    const maxConcurrent = 5;
    const activeRequests = new Map();
    const blockTimes = [];

    return new Promise((resolve) => {
      const updateProgress = () => {
        const totalDownloaded = download.availableBlocks.size + download.startBlock;
        const progress = (totalDownloaded / blockCount * 100).toFixed(2);
        
        let estimatedTime = null;
        if (blockTimes.length > 0 && missingBlocks.length > 0) {
          const avgTime = blockTimes.reduce((a, b) => a + b, 0) / blockTimes.length;
          const remaining = missingBlocks.length;
          estimatedTime = Math.ceil(avgTime * remaining / 1000);
        }

        this.emit('download-progress', {
          resourceUrl,
          blockCount,
          downloadedBlocks: totalDownloaded,
          progress,
          source: 'peer',
          estimatedTime,
          totalSize: download.resourceInfo?.totalSize,
          downloadSpeed: blockTimes.length > 0 ? (CONFIG.CHUNK_SIZE / (blockTimes[blockTimes.length - 1] / 1000)) : 0
        });
      };

      const requestNextBlock = () => {
        while (activeRequests.size < maxConcurrent && missingBlocks.length > 0) {
          const rarity = this._calculateBlockRarity(resourceUrl, blockCount);
          
          let rarestBlock = -1;
          let minRarity = Infinity;
          
          for (const blockIndex of missingBlocks) {
            if (download.availableBlocks.has(blockIndex)) continue;
            if (activeRequests.has(blockIndex)) continue;
            
            const peersWithBlock = this._getPeersWithBlock(resourceUrl, blockIndex);
            if (peersWithBlock.length === 0) continue;
            
            const currentRarity = peersWithBlock.length;
            if (currentRarity < minRarity) {
              minRarity = currentRarity;
              rarestBlock = blockIndex;
            }
          }

          if (rarestBlock === -1) {
            for (const blockIndex of missingBlocks) {
              if (!download.availableBlocks.has(blockIndex) && !activeRequests.has(blockIndex)) {
                rarestBlock = blockIndex;
                break;
              }
            }
          }

          if (rarestBlock === -1) break;

          const blockIndex = missingBlocks.indexOf(rarestBlock);
          if (blockIndex > -1) {
            missingBlocks.splice(blockIndex, 1);
          }

          this._requestBlock(resourceUrl, rarestBlock);
          activeRequests.set(rarestBlock, {
            startTime: Date.now(),
            retries: 0
          });
        }

        updateProgress();
      };

      const onBlockReceived = (receivedResourceUrl, blockIndex) => {
        if (receivedResourceUrl !== resourceUrl) return;
        
        const request = activeRequests.get(blockIndex);
        if (request) {
          const elapsed = Date.now() - request.startTime;
          blockTimes.push(elapsed);
          activeRequests.delete(blockIndex);
        }
        
        download.pendingRequests.delete(blockIndex);
        download.availableBlocks.set(blockIndex, Date.now());
        download.downloadedCount++;

        reputationManager.recordDownload(CONFIG.CHUNK_SIZE);

        signalingClient.sendHaveBlock(blockIndex);

        updateProgress();
        
        if (download.availableBlocks.size + download.startBlock >= blockCount) {
          resolve();
          return;
        }

        requestNextBlock();
      };

      const onBlockFailed = (receivedResourceUrl, blockIndex) => {
        if (receivedResourceUrl !== resourceUrl) return;
        
        const request = activeRequests.get(blockIndex);
        if (request) {
          activeRequests.delete(blockIndex);
          
          if (request.retries < CONFIG.MAX_RETRIES) {
            request.retries++;
            missingBlocks.push(blockIndex);
            console.log(`Retrying block ${blockIndex} (attempt ${request.retries})`);
          } else {
            console.log(`Block ${blockIndex} failed after ${CONFIG.MAX_RETRIES} retries`);
            download.pendingRequests.delete(blockIndex);
          }
        }

        requestNextBlock();
      };

      this.on('block-received', onBlockReceived);
      this.on('block-failed', onBlockFailed);

      requestNextBlock();

      const checkTimeout = setTimeout(() => {
        this.off('block-received', onBlockReceived);
        this.off('block-failed', onBlockFailed);
        resolve();
      }, 120000);

      const checkComplete = setInterval(() => {
        if (download.availableBlocks.size + download.startBlock >= blockCount) {
          clearTimeout(checkTimeout);
          clearInterval(checkComplete);
          this.off('block-received', onBlockReceived);
          this.off('block-failed', onBlockFailed);
          resolve();
        }
      }, 500);
    });
  }

  _requestBlock(resourceUrl, blockIndex) {
    const peersWithBlock = this._getPeersWithBlock(resourceUrl, blockIndex);
    const peers = peersWithBlock.length > 0 ? peersWithBlock : this._getPeersWithResource();
    
    const trustedPeers = reputationManager.getPeersAboveThreshold(peers);
    const finalPeers = trustedPeers.length > 0 ? trustedPeers : peers;
    
    if (finalPeers.length === 0) {
      this.emit('block-failed', { resourceUrl, blockIndex });
      return;
    }

    const peerId = finalPeers[0];
    const offset = blockIndex * CONFIG.CHUNK_SIZE;
    const length = CONFIG.CHUNK_SIZE;

    console.log(`Requesting block ${blockIndex} from ${peerId} (rarity: ${peersWithBlock.length}, reputation: ${reputationManager.getPeerReputation(peerId).score.toFixed(2)})`);
    
    const success = peerManager.sendBlockRequest(peerId, resourceUrl, blockIndex, offset, length);
    
    if (!success) {
      this.emit('block-failed', { resourceUrl, blockIndex });
      return;
    }

    const download = this.downloads.get(resourceUrl);
    if (download) {
      download.pendingRequests.set(blockIndex, { retries: 0, timestamp: Date.now(), peerId });
      
      const timeout = setTimeout(() => {
        if (download.pendingRequests.has(blockIndex)) {
          console.log(`Block ${blockIndex} request timed out from ${peerId}`);
          reputationManager.updatePeerReputation(peerId, 'failed_upload');
          this.emit('block-failed', { resourceUrl, blockIndex });
        }
      }, CONFIG.REQUEST_TIMEOUT);
      
      download.pendingRequests.get(blockIndex).timeout = timeout;
    }
  }

  async _handleBlockRequest(message) {
    const { peerId, resourceUrl, blockIndex, offset, length, requestId } = message;
    
    if (!reputationManager.shouldServePeer(peerId)) {
      console.log(`Rejecting block ${blockIndex} request from ${peerId} (low reputation)`);
      return;
    }
    
    try {
      const block = await cacheStore.getBlock(resourceUrl, blockIndex);
      
      if (!block) {
        console.log(`Block ${blockIndex} not found for request from ${peerId}`);
        return;
      }

      const data = block.data;
      const slicedData = offset === 0 && length >= data.length
        ? data
        : data.slice(offset, offset + length);

      peerManager.sendBlockResponse(peerId, requestId, resourceUrl, blockIndex, slicedData);
      console.log(`Sent block ${blockIndex} to ${peerId}`);
      
      const rep = reputationManager.getPeerReputation(peerId);
      rep.totalDownloadedFromMe += slicedData.length;
    } catch (error) {
      console.error('Error handling block request:', error);
      reputationManager.recordFailedUpload();
    }
  }

  async _handleBlockResponse(message) {
    const { peerId, resourceUrl, blockIndex, data, blockHash } = message;
    
    try {
      const uint8Data = new Uint8Array(data);
      
      if (blockHash) {
        this.blockHashes.set(`${resourceUrl}-${blockIndex}`, blockHash);
      }
      
      await cacheStore.saveBlock(resourceUrl, blockIndex, uint8Data);
      
      reputationManager.updatePeerReputation(peerId, 'uploaded_to_me');
      const rep = reputationManager.getPeerReputation(peerId);
      rep.totalUploadedToMe += uint8Data.length;
      
      this.emit('block-received', { resourceUrl, blockIndex, peerId });
      peerManager.broadcastHaveBlock(resourceUrl, blockIndex);
    } catch (error) {
      console.error('Error handling block response:', error);
      reputationManager.updatePeerReputation(peerId, 'failed_upload');
      this.emit('block-failed', { resourceUrl, blockIndex, peerId });
    }
  }

  _handleHaveBlock(message) {
    const { peerId, resourceUrl, blockIndex } = message;
    
    const bitfield = this.peerBitfields.get(peerId);
    if (bitfield && bitfield.resourceUrl === resourceUrl && bitfield.data) {
      bitfield.data[blockIndex] = true;
    }
    
    this.emit('have-block', { resourceUrl, blockIndex, peerId });
  }

  _handleBitfield(message) {
    const { peerId, resourceUrl, bitfield, blockCount } = message;
    
    this.peerBitfields.set(peerId, {
      resourceUrl,
      data: bitfield,
      blockCount
    });
    
    console.log(`Received bitfield from ${peerId} for ${resourceUrl}: ${bitfield.filter(b => b).length}/${blockCount} blocks`);
    this.emit('bitfield', { peerId, resourceUrl, bitfield, blockCount });
  }

  async _handleBitfieldRequest(message) {
    const { peerId, resourceUrl } = message;
    
    try {
      const bitfield = await cacheStore.getBitfield(resourceUrl);
      const resource = await cacheStore.getResource(resourceUrl);
      
      if (bitfield && resource) {
        peerManager.sendBitfield(peerId, resourceUrl, bitfield, resource.blockCount);
      }
    } catch (error) {
      console.error('Error handling bitfield request:', error);
    }
  }

  async _handleReputationRequest(message) {
    const { peerId, timestamp } = message;
    
    try {
      const myStats = reputationManager.getMyStats();
      peerManager.sendReputationResponse(peerId, timestamp, myStats);
    } catch (error) {
      console.error('Error handling reputation request:', error);
    }
  }

  _handleReputationResponse(message) {
    const { peerId, stats } = message;
    
    if (stats && stats.reputation !== undefined) {
      const rep = reputationManager.getPeerReputation(peerId);
      rep.reportedReputation = stats.reputation;
      console.log(`Peer ${peerId} reported reputation: ${stats.reputation.toFixed(2)}`);
    }
    
    this.emit('peer-reputation', { peerId, stats });
  }

  async _handleResourceInfoRequest(message) {
    const { peerId, resourceUrl } = message;
    
    try {
      const resource = await cacheStore.getResource(resourceUrl);
      if (resource && resource.blockMap.every(b => b)) {
        peerManager.sendResourceInfo(
          peerId,
          resourceUrl,
          resource.totalSize,
          resource.blockCount,
          resource.hash,
          resource.mimeType
        );
        
        const bitfield = await cacheStore.getBitfield(resourceUrl);
        if (bitfield) {
          peerManager.sendBitfield(peerId, resourceUrl, bitfield, resource.blockCount);
        }
      }
    } catch (error) {
      console.error('Error handling resource info request:', error);
    }
  }

  _handleResourceInfo(message) {
    const { resourceUrl, totalSize, blockCount, hash, mimeType } = message;
    
    const download = this.downloads.get(resourceUrl);
    if (download && !download.resourceInfo) {
      download.resourceInfo = {
        url: resourceUrl,
        totalSize,
        blockCount,
        hash,
        mimeType
      };
      console.log(`Received resource info for ${resourceUrl}: ${totalSize} bytes, ${blockCount} blocks`);
      this.emit('resource-info', { resourceUrl, totalSize, blockCount, hash, mimeType });
    }
  }

  async getResource(resourceUrl) {
    const resource = await cacheStore.getResource(resourceUrl);
    if (!resource) return null;
    
    resource.downloadedBlocks = resource.blockMap.filter(b => b).length;
    resource.complete = resource.blockMap.every(b => b);
    
    return resource;
  }

  async getAllResources() {
    return await cacheStore.getAllResources();
  }

  async deleteResource(resourceUrl) {
    return await cacheStore.deleteResource(resourceUrl);
  }

  async clearCache() {
    return await cacheStore.clearAll();
  }

  async getStats() {
    const cacheStats = await cacheStore.getStats();
    const myStats = reputationManager.getMyStats();
    return {
      ...cacheStats,
      myReputation: myStats.reputation,
      myStats
    };
  }

  getPeerReputations() {
    return reputationManager.getAllPeerReputations();
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, []);
    }
    this.listeners.get(event).push(callback);
  }

  off(event, callback) {
    if (this.listeners.has(event)) {
      const callbacks = this.listeners.get(event);
      const index = callbacks.indexOf(callback);
      if (index !== -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  emit(event, data) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`Error in listener for event ${event}:`, error);
        }
      });
    }
  }
}

export const resourceManager = new ResourceManager();
