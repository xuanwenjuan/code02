import { CONFIG } from '../config.js';

class ShareApi {
  constructor() {
    this.baseUrl = CONFIG.SIGNALING_SERVER_URL;
  }

  async publishResource(resourceUrl, resourceName, resourceSize, resourceHash, peerId) {
    try {
      const response = await fetch(`${this.baseUrl}/api/share/publish`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          resourceUrl,
          resourceName,
          resourceSize,
          resourceHash,
          peerId
        })
      });

      const data = await response.json();
      if (data.success) {
        return { success: true, code: data.code };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      console.error('Error publishing resource:', error);
      return { success: false, error: error.message };
    }
  }

  async resolveShareCode(code) {
    try {
      const response = await fetch(`${this.baseUrl}/api/share/resolve/${code}`);
      const data = await response.json();
      
      if (data.success) {
        return {
          success: true,
          shareCode: data.shareCode,
          resourceUrl: data.resourceUrl,
          resourceName: data.resourceName,
          resourceSize: data.resourceSize,
          resourceHash: data.resourceHash,
          onlinePeers: data.onlinePeers,
          peers: data.peers
        };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      console.error('Error resolving share code:', error);
      return { success: false, error: error.message };
    }
  }

  async getMyShareCodes(peerId) {
    try {
      const response = await fetch(`${this.baseUrl}/api/share/mine/${peerId}`);
      const data = await response.json();
      
      if (data.success) {
        return { success: true, codes: data.codes };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      console.error('Error getting my share codes:', error);
      return { success: false, error: error.message };
    }
  }

  async deleteShareCode(code, peerId) {
    try {
      const response = await fetch(`${this.baseUrl}/api/share/${code}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ peerId })
      });

      const data = await response.json();
      if (data.success) {
        return { success: true };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      console.error('Error deleting share code:', error);
      return { success: false, error: error.message };
    }
  }

  async getAllShareCodes(limit = 50) {
    try {
      const response = await fetch(`${this.baseUrl}/api/share/list?limit=${limit}`);
      const data = await response.json();
      
      if (data.success) {
        return { success: true, codes: data.codes };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      console.error('Error getting all share codes:', error);
      return { success: false, error: error.message };
    }
  }

  async getTrackerInfo(resourceHash) {
    try {
      const response = await fetch(`${this.baseUrl}/api/tracker/${resourceHash}`);
      const data = await response.json();
      
      if (data.success) {
        return {
          success: true,
          resourceHash: data.resourceHash,
          peerCount: data.peerCount,
          peers: data.peers
        };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      console.error('Error getting tracker info:', error);
      return { success: false, error: error.message };
    }
  }
}

export const shareApi = new ShareApi();
