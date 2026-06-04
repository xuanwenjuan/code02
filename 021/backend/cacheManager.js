const crypto = require('crypto');

class CacheManager {
  constructor(defaultTTL = 10) {
    this.cache = new Map();
    this.defaultTTL = defaultTTL;
    this.stats = { hits: 0, misses: 0, sets: 0, invalidations: 0 };

    this._cleanupInterval = setInterval(() => this._cleanup(), 5000);
  }

  _cleanup() {
    const now = Date.now();
    for (const [key, entry] of this.cache) {
      if (entry.expireAt <= now) {
        this.cache.delete(key);
      }
    }
  }

  buildCacheKey(appId, configKey, isGray, ruleHash) {
    const raw = `${appId}:${configKey}:${isGray ? 'gray' : 'normal'}:${ruleHash || 'none'}`;
    return `cfg:${raw}`;
  }

  buildRuleHash(ruleType, ruleValue, enabled) {
    if (!enabled) return 'disabled';
    return crypto.createHash('md5').update(`${ruleType}:${ruleValue}`).digest('hex').substring(0, 8);
  }

  get(key) {
    const entry = this.cache.get(key);
    if (!entry) {
      this.stats.misses++;
      return null;
    }
    if (entry.expireAt <= Date.now()) {
      this.cache.delete(key);
      this.stats.misses++;
      return null;
    }
    this.stats.hits++;
    return entry.value;
  }

  set(key, value, ttl = null) {
    const effectiveTTL = ttl !== null ? ttl : this.defaultTTL;
    this.cache.set(key, {
      value,
      expireAt: Date.now() + effectiveTTL * 1000,
      createdAt: Date.now(),
    });
    this.stats.sets++;
  }

  getOrSet(key, fetchFn, ttl = null) {
    const cached = this.get(key);
    if (cached !== null) return cached;

    const value = fetchFn();
    this.set(key, value, ttl);
    return value;
  }

  invalidateByPrefix(prefix) {
    let count = 0;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) {
        this.cache.delete(key);
        count++;
      }
    }
    this.stats.invalidations += count;
    return count;
  }

  invalidateApp(appId) {
    return this.invalidateByPrefix(`cfg:${appId}:`);
  }

  invalidate(key) {
    if (this.cache.delete(key)) {
      this.stats.invalidations++;
      return true;
    }
    return false;
  }

  getStats() {
    return {
      ...this.stats,
      size: this.cache.size,
      hitRate: this.stats.hits + this.stats.misses > 0
        ? (this.stats.hits / (this.stats.hits + this.stats.misses) * 100).toFixed(2) + '%'
        : 'N/A',
    };
  }

  resetStats() {
    this.stats = { hits: 0, misses: 0, sets: 0, invalidations: 0 };
  }

  destroy() {
    clearInterval(this._cleanupInterval);
    this.cache.clear();
  }
}

const configCache = new CacheManager(10);

module.exports = { CacheManager, configCache };
