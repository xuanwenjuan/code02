export class CacheStore {
  constructor() {
    this.dbName = 'WebRTCP2PCache';
    this.dbVersion = 1;
    this.db = null;
    this.readyPromise = this._init();
  }

  _init() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.dbName, this.dbVersion);

      request.onerror = (event) => {
        console.error('IndexedDB error:', event.target.error);
        reject(event.target.error);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains('resources')) {
          const resourceStore = db.createObjectStore('resources', { keyPath: 'url' });
          resourceStore.createIndex('hash', 'hash', { unique: true });
          resourceStore.createIndex('createdAt', 'createdAt', { unique: false });
        }

        if (!db.objectStoreNames.contains('blocks')) {
          const blockStore = db.createObjectStore('blocks', { keyPath: ['resourceUrl', 'blockIndex'] });
          blockStore.createIndex('resourceUrl', 'resourceUrl', { unique: false });
          blockStore.createIndex('blockIndex', 'blockIndex', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        this.db = event.target.result;
        console.log('IndexedDB initialized successfully');
        resolve();
      };
    });
  }

  async ready() {
    return this.readyPromise;
  }

  async saveResource(resource) {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['resources'], 'readwrite');
      const store = transaction.objectStore('resources');
      
      const resourceData = {
        url: resource.url,
        hash: resource.hash,
        totalSize: resource.totalSize,
        blockCount: resource.blockCount,
        mimeType: resource.mimeType || 'application/octet-stream',
        createdAt: resource.createdAt || Date.now(),
        lastAccessed: Date.now(),
        blockMap: resource.blockMap || new Array(resource.blockCount).fill(false)
      };

      const request = store.put(resourceData);

      request.onsuccess = () => resolve(resourceData);
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async getResource(url) {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['resources'], 'readonly');
      const store = transaction.objectStore('resources');
      const request = store.get(url);

      request.onsuccess = () => {
        const resource = request.result;
        if (resource) {
          resource.lastAccessed = Date.now();
          this._updateLastAccessed(url);
        }
        resolve(resource || null);
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async _updateLastAccessed(url) {
    try {
      const transaction = this.db.transaction(['resources'], 'readwrite');
      const store = transaction.objectStore('resources');
      const request = store.get(url);
      
      request.onsuccess = () => {
        const resource = request.result;
        if (resource) {
          resource.lastAccessed = Date.now();
          store.put(resource);
        }
      };
    } catch (error) {
      console.error('Error updating last accessed:', error);
    }
  }

  async deleteResource(url) {
    await this.ready();
    
    await this.deleteBlocks(url);
    
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['resources'], 'readwrite');
      const store = transaction.objectStore('resources');
      const request = store.delete(url);

      request.onsuccess = () => resolve();
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async hasResource(url) {
    const resource = await this.getResource(url);
    if (!resource) return false;
    return resource.blockMap.every(hasBlock => hasBlock);
  }

  async saveBlock(resourceUrl, blockIndex, data) {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['blocks', 'resources'], 'readwrite');
      const blockStore = transaction.objectStore('blocks');
      const resourceStore = transaction.objectStore('resources');

      const blockData = {
        resourceUrl,
        blockIndex,
        data: Array.from(new Uint8Array(data)),
        size: data.byteLength || data.length,
        savedAt: Date.now()
      };

      const blockRequest = blockStore.put(blockData);

      blockRequest.onsuccess = async () => {
        try {
          const resourceRequest = resourceStore.get(resourceUrl);
          resourceRequest.onsuccess = () => {
            const resource = resourceRequest.result;
            if (resource && resource.blockMap) {
              resource.blockMap[blockIndex] = true;
              resourceStore.put(resource);
            }
            resolve(blockData);
          };
          resourceRequest.onerror = (e) => reject(e.target.error);
        } catch (error) {
          reject(error);
        }
      };
      blockRequest.onerror = (e) => reject(e.target.error);
    });
  }

  async getBlock(resourceUrl, blockIndex) {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['blocks'], 'readonly');
      const store = transaction.objectStore('blocks');
      const request = store.get([resourceUrl, blockIndex]);

      request.onsuccess = () => {
        const block = request.result;
        if (block) {
          block.data = new Uint8Array(block.data);
        }
        resolve(block || null);
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async hasBlock(resourceUrl, blockIndex) {
    const block = await this.getBlock(resourceUrl, blockIndex);
    return block !== null;
  }

  async getBitfield(resourceUrl) {
    const resource = await this.getResource(resourceUrl);
    if (!resource || !resource.blockMap) {
      return null;
    }
    return resource.blockMap;
  }

  async updateBlockMap(resourceUrl, blockIndex, hasBlock) {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['resources'], 'readwrite');
      const store = transaction.objectStore('resources');
      const request = store.get(resourceUrl);
      
      request.onsuccess = () => {
        const resource = request.result;
        if (resource && resource.blockMap) {
          resource.blockMap[blockIndex] = hasBlock;
          const updateRequest = store.put(resource);
          updateRequest.onsuccess = () => resolve();
          updateRequest.onerror = (e) => reject(e.target.error);
        } else {
          resolve();
        }
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async deleteBlocks(resourceUrl) {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['blocks'], 'readwrite');
      const store = transaction.objectStore('blocks');
      const index = store.index('resourceUrl');
      const request = index.openCursor(IDBKeyRange.only(resourceUrl));

      const deletePromises = [];
      
      request.onsuccess = (event) => {
        const cursor = event.target.result;
        if (cursor) {
          deletePromises.push(new Promise((res, rej) => {
            const delReq = cursor.delete();
            delReq.onsuccess = () => res();
            delReq.onerror = (e) => rej(e.target.error);
          }));
          cursor.continue();
        } else {
          Promise.all(deletePromises).then(resolve).catch(reject);
        }
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async getAllBlocks(resourceUrl) {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['blocks'], 'readonly');
      const store = transaction.objectStore('blocks');
      const index = store.index('resourceUrl');
      const request = index.getAll(resourceUrl);

      request.onsuccess = () => {
        const blocks = request.result || [];
        blocks.forEach(block => {
          block.data = new Uint8Array(block.data);
        });
        blocks.sort((a, b) => a.blockIndex - b.blockIndex);
        resolve(blocks);
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async assembleResource(resourceUrl) {
    const resource = await this.getResource(resourceUrl);
    if (!resource) {
      throw new Error('Resource not found');
    }

    if (!resource.blockMap.every(hasBlock => hasBlock)) {
      throw new Error('Resource incomplete - missing blocks');
    }

    const blocks = await this.getAllBlocks(resourceUrl);
    const totalLength = blocks.reduce((sum, block) => sum + block.data.length, 0);
    const result = new Uint8Array(totalLength);
    
    let offset = 0;
    for (const block of blocks) {
      result.set(block.data, offset);
      offset += block.data.length;
    }

    return {
      data: result.buffer,
      mimeType: resource.mimeType,
      totalSize: resource.totalSize,
      hash: resource.hash
    };
  }

  async getAllResources() {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['resources'], 'readonly');
      const store = transaction.objectStore('resources');
      const request = store.getAll();

      request.onsuccess = () => {
        const resources = request.result || [];
        resources.forEach(resource => {
          resource.downloadedBlocks = resource.blockMap.filter(b => b).length;
          resource.complete = resource.blockMap.every(b => b);
        });
        resolve(resources);
      };
      request.onerror = (e) => reject(e.target.error);
    });
  }

  async clearAll() {
    await this.ready();
    return new Promise((resolve, reject) => {
      const transaction = this.db.transaction(['resources', 'blocks'], 'readwrite');
      
      const resourceClear = transaction.objectStore('resources').clear();
      const blockClear = transaction.objectStore('blocks').clear();

      let completed = 0;
      const checkDone = () => {
        completed++;
        if (completed === 2) resolve();
      };

      resourceClear.onsuccess = checkDone;
      resourceClear.onerror = (e) => reject(e.target.error);
      blockClear.onsuccess = checkDone;
      blockClear.onerror = (e) => reject(e.target.error);
    });
  }

  async getStats() {
    const resources = await this.getAllResources();
    let totalSize = 0;
    let completeCount = 0;
    let totalBlocks = 0;
    let downloadedBlocks = 0;

    for (const resource of resources) {
      totalBlocks += resource.blockCount;
      downloadedBlocks += resource.downloadedBlocks;
      if (resource.complete) {
        completeCount++;
        totalSize += resource.totalSize;
      }
    }

    return {
      resourceCount: resources.length,
      completeCount,
      totalSize,
      totalBlocks,
      downloadedBlocks,
      completeness: totalBlocks > 0 ? (downloadedBlocks / totalBlocks * 100).toFixed(2) : 0
    };
  }
}

export const cacheStore = new CacheStore();
