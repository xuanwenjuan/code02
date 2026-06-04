import { CONFIG } from '../config.js';

const REPUTATION_KEY = 'p2p_reputation_data';
const STATS_KEY = 'p2p_stats_data';

export class ReputationManager {
  constructor() {
    this.peerReputations = new Map();
    this.myStats = {
      totalUploaded: 0,
      totalDownloaded: 0,
      successfulUploads: 0,
      failedUploads: 0,
      disconnects: 0,
      totalSessions: 0,
      invalidBlocksSent: 0
    };
    this._loadFromStorage();
  }

  _loadFromStorage() {
    try {
      const savedRep = localStorage.getItem(REPUTATION_KEY);
      if (savedRep) {
        const data = JSON.parse(savedRep);
        for (const [peerId, rep] of Object.entries(data)) {
          this.peerReputations.set(peerId, rep);
        }
      }
      
      const savedStats = localStorage.getItem(STATS_KEY);
      if (savedStats) {
        this.myStats = { ...this.myStats, ...JSON.parse(savedStats) };
      }
    } catch (error) {
      console.error('Failed to load reputation data:', error);
    }
  }

  _saveToStorage() {
    try {
      const repObj = {};
      for (const [peerId, rep] of this.peerReputations.entries()) {
        repObj[peerId] = rep;
      }
      localStorage.setItem(REPUTATION_KEY, JSON.stringify(repObj));
      localStorage.setItem(STATS_KEY, JSON.stringify(this.myStats));
    } catch (error) {
      console.error('Failed to save reputation data:', error);
    }
  }

  getPeerReputation(peerId) {
    if (!this.peerReputations.has(peerId)) {
      const reputation = {
        score: CONFIG.REPUTATION.DEFAULT_REPUTATION,
        totalUploadedToMe: 0,
        totalDownloadedFromMe: 0,
        successfulBlocks: 0,
        failedBlocks: 0,
        disconnects: 0,
        totalInteractions: 0,
        lastSeen: Date.now(),
        firstSeen: Date.now()
      };
      this.peerReputations.set(peerId, reputation);
    }
    
    const rep = this.peerReputations.get(peerId);
    rep.lastSeen = Date.now();
    return rep;
  }

  updatePeerReputation(peerId, action) {
    const rep = this.getPeerReputation(peerId);
    rep.totalInteractions++;

    switch (action) {
      case 'successful_upload':
        rep.successfulBlocks++;
        rep.score = Math.min(
          CONFIG.REPUTATION.MAX_REPUTATION,
          rep.score + CONFIG.REPUTATION.UPLOAD_BONUS
        );
        break;

      case 'failed_upload':
        rep.failedBlocks++;
        rep.score = Math.max(
          CONFIG.REPUTATION.MIN_REPUTATION,
          rep.score - CONFIG.REPUTATION.INVALID_BLOCK_PENALTY
        );
        break;

      case 'disconnect':
        rep.disconnects++;
        rep.score = Math.max(
          CONFIG.REPUTATION.MIN_REPUTATION,
          rep.score - CONFIG.REPUTATION.DISCONNECT_PENALTY
        );
        break;

      case 'invalid_block':
        rep.failedBlocks++;
        rep.score = Math.max(
          CONFIG.REPUTATION.MIN_REPUTATION,
          rep.score - CONFIG.REPUTATION.INVALID_BLOCK_PENALTY
        );
        break;

      case 'uploaded_to_me':
        rep.successfulBlocks++;
        rep.score = Math.min(
          CONFIG.REPUTATION.MAX_REPUTATION,
          rep.score + CONFIG.REPUTATION.UPLOAD_BONUS
        );
        break;
    }

    this._saveToStorage();
    return rep.score;
  }

  recordUpload(bytes) {
    this.myStats.totalUploaded += bytes;
    this.myStats.successfulUploads++;
    this._saveToStorage();
  }

  recordDownload(bytes) {
    this.myStats.totalDownloaded += bytes;
    this._saveToStorage();
  }

  recordFailedUpload() {
    this.myStats.failedUploads++;
    this._saveToStorage();
  }

  recordInvalidBlockSent() {
    this.myStats.invalidBlocksSent++;
    this._saveToStorage();
  }

  recordDisconnect() {
    this.myStats.disconnects++;
    this._saveToStorage();
  }

  recordSessionStart() {
    this.myStats.totalSessions++;
    this._saveToStorage();
  }

  getMyReputation() {
    const totalAttempts = this.myStats.successfulUploads + this.myStats.failedUploads;
    if (totalAttempts === 0) return CONFIG.REPUTATION.DEFAULT_REPUTATION;

    const successRate = this.myStats.successfulUploads / totalAttempts;
    const disconnectRate = this.myStats.totalSessions > 0 
      ? Math.min(1, this.myStats.disconnects / this.myStats.totalSessions)
      : 0;

    let score = CONFIG.REPUTATION.DEFAULT_REPUTATION;
    score += successRate * 0.3;
    score -= disconnectRate * 0.3;
    score += Math.min(0.2, this.myStats.totalUploaded / (100 * 1024 * 1024) * 0.2);
    score -= Math.min(0.2, this.myStats.invalidBlocksSent * 0.05);

    return Math.max(
      CONFIG.REPUTATION.MIN_REPUTATION,
      Math.min(CONFIG.REPUTATION.MAX_REPUTATION, score)
    );
  }

  getMyStats() {
    return {
      ...this.myStats,
      reputation: this.getMyReputation()
    };
  }

  shouldServePeer(peerId) {
    const rep = this.getPeerReputation(peerId);
    return rep.score >= CONFIG.REPUTATION.MIN_REPUTATION_TO_SERVE;
  }

  sortPeersByReputation(peerIds) {
    return [...peerIds].sort((a, b) => {
      const repA = this.getPeerReputation(a).score;
      const repB = this.getPeerReputation(b).score;
      return repB - repA;
    });
  }

  getPeersAboveThreshold(peerIds, minScore = CONFIG.REPUTATION.MIN_REPUTATION_TO_SERVE) {
    return peerIds.filter(peerId => {
      const rep = this.getPeerReputation(peerId);
      return rep.score >= minScore;
    });
  }

  getAllPeerReputations() {
    const result = [];
    for (const [peerId, rep] of this.peerReputations.entries()) {
      result.push({
        peerId,
        ...rep,
        isActive: Date.now() - rep.lastSeen < 5 * 60 * 1000
      });
    }
    return result.sort((a, b) => b.score - a.score);
  }

  clearOldData(maxAge = 7 * 24 * 60 * 60 * 1000) {
    const now = Date.now();
    for (const [peerId, rep] of this.peerReputations.entries()) {
      if (now - rep.lastSeen > maxAge) {
        this.peerReputations.delete(peerId);
      }
    }
    this._saveToStorage();
  }
}

export const reputationManager = new ReputationManager();
