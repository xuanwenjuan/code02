const { db } = require('./db');
const ConfigStore = require('./configStore');
const { configCache } = require('./cacheManager');

const GrayRouter = {
  setGrayRule(appId, ruleType, ruleValue, grayVersion, enabled = true) {
    const existing = db.prepare('SELECT * FROM gray_rules WHERE app_id = ?').get(appId);

    if (existing) {
      db.prepare(
        `UPDATE gray_rules 
         SET rule_type = ?, rule_value = ?, gray_version = ?, enabled = ?, updated_at = datetime('now')
         WHERE app_id = ?`
      ).run(ruleType, ruleValue, grayVersion, enabled ? 1 : 0, appId);
    } else {
      db.prepare(
        `INSERT INTO gray_rules (app_id, rule_type, rule_value, gray_version, enabled)
         VALUES (?, ?, ?, ?, ?)`
      ).run(appId, ruleType, ruleValue, grayVersion, enabled ? 1 : 0);
    }

    configCache.invalidateApp(appId);
    return db.prepare('SELECT * FROM gray_rules WHERE app_id = ?').get(appId);
  },

  getGrayRule(appId) {
    return db.prepare('SELECT * FROM gray_rules WHERE app_id = ?').get(appId) || null;
  },

  matchesGrayRule(ip, ruleType, ruleValue) {
    switch (ruleType) {
      case 'ip_mod': {
        const parts = ip.split('.');
        const lastOctet = parseInt(parts[parts.length - 1], 10);
        const divisor = parseInt(ruleValue, 10);
        if (isNaN(divisor) || divisor === 0) return false;
        return lastOctet % divisor === 0;
      }
      case 'ip_suffix': {
        const parts = ip.split('.');
        const lastOctet = parseInt(parts[parts.length - 1], 10);
        return lastOctet % 2 === 0;
      }
      case 'ip_range': {
        const parts = ip.split('.').map(Number);
        const ipNum = (parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3];
        const [start, end] = ruleValue.split('-').map(s => {
          const sp = s.trim().split('.').map(Number);
          return (sp[0] << 24) | (sp[1] << 16) | (sp[2] << 8) | sp[3];
        });
        return ipNum >= start && ipNum <= end;
      }
      default:
        return false;
    }
  },

  resolveConfig(appId, ip) {
    const grayRule = this.getGrayRule(appId);
    const ruleHash = configCache.buildRuleHash(
      grayRule ? grayRule.rule_type : 'none',
      grayRule ? grayRule.rule_value : '',
      grayRule ? !!grayRule.enabled : false
    );

    let isGray = false;
    let targetVersion = null;

    if (grayRule && grayRule.enabled) {
      isGray = this.matchesGrayRule(ip, grayRule.rule_type, grayRule.rule_value);
      if (isGray) {
        targetVersion = grayRule.gray_version;
      }
    }

    const cacheKey = configCache.buildCacheKey(appId, 'all', isGray, ruleHash);

    const cached = configCache.get(cacheKey);
    if (cached) {
      return {
        ...cached,
        fromCache: true,
      };
    }

    let configs;
    if (isGray && targetVersion) {
      configs = ConfigStore.getConfigAtVersion(appId, targetVersion, true);
      if (configs.length === 0) {
        configs = ConfigStore.getLatestConfigs(appId, false);
        isGray = false;
      }
    } else {
      configs = ConfigStore.getLatestConfigs(appId, false);
    }

    const result = {
      configs,
      isGray,
      version: isGray && targetVersion ? targetVersion : ConfigStore.getGlobalMaxVersion(appId, false),
    };

    configCache.set(cacheKey, result);

    return {
      ...result,
      fromCache: false,
    };
  },

  resolveConfigBatch(appId, keys, ip) {
    const grayRule = this.getGrayRule(appId);
    const ruleHash = configCache.buildRuleHash(
      grayRule ? grayRule.rule_type : 'none',
      grayRule ? grayRule.rule_value : '',
      grayRule ? !!grayRule.enabled : false
    );

    let isGray = false;
    let targetVersion = null;

    if (grayRule && grayRule.enabled) {
      isGray = this.matchesGrayRule(ip, grayRule.rule_type, grayRule.rule_value);
      if (isGray) {
        targetVersion = grayRule.gray_version;
      }
    }

    const fullCacheKey = configCache.buildCacheKey(appId, `batch:${(keys || []).sort().join(',')}`, isGray, ruleHash);

    const cached = configCache.get(fullCacheKey);
    if (cached) {
      return { ...cached, fromCache: true };
    }

    const allConfigs = this.resolveConfig(appId, ip);
    const configMap = {};
    for (const cfg of allConfigs.configs) {
      configMap[cfg.key] = cfg;
    }

    let filteredConfigs;
    if (keys && keys.length > 0) {
      filteredConfigs = keys
        .filter(k => configMap[k])
        .map(k => configMap[k]);
    } else {
      filteredConfigs = allConfigs.configs;
    }

    const result = {
      configs: filteredConfigs,
      isGray: allConfigs.isGray,
      version: allConfigs.version,
      total: allConfigs.configs.length,
      filtered: keys ? keys.length : 0,
    };

    configCache.set(fullCacheKey, result);

    return { ...result, fromCache: false };
  },

  addInstance(appId, ip, name) {
    const grayRule = this.getGrayRule(appId);
    let isGray = false;
    let currentVersion = 1;

    if (grayRule && grayRule.enabled) {
      isGray = this.matchesGrayRule(ip, grayRule.rule_type, grayRule.rule_value);
      currentVersion = isGray ? grayRule.gray_version : ConfigStore.getGlobalMaxVersion(appId, false);
    } else {
      currentVersion = ConfigStore.getGlobalMaxVersion(appId, false);
    }

    const info = db.prepare(
      'INSERT INTO instances (app_id, ip, name, current_version, is_gray) VALUES (?, ?, ?, ?, ?)'
    ).run(appId, ip, name, currentVersion || 1, isGray ? 1 : 0);
    return db.prepare('SELECT * FROM instances WHERE id = ?').get(info.lastInsertRowid);
  },

  listInstances(appId) {
    return db.prepare('SELECT * FROM instances WHERE app_id = ? ORDER BY id').all(appId);
  },

  removeInstance(appId, instanceId) {
    db.prepare('DELETE FROM instances WHERE app_id = ? AND id = ?').run(appId, instanceId);
  },

  refreshInstances(appId) {
    const grayRule = this.getGrayRule(appId);
    const instances = this.listInstances(appId);

    const updated = [];
    for (const inst of instances) {
      let isGray = false;
      let currentVersion = ConfigStore.getGlobalMaxVersion(appId, false) || 1;

      if (grayRule && grayRule.enabled) {
        isGray = this.matchesGrayRule(inst.ip, grayRule.rule_type, grayRule.rule_value);
        currentVersion = isGray ? grayRule.gray_version : ConfigStore.getGlobalMaxVersion(appId, false) || 1;
      }

      db.prepare(
        'UPDATE instances SET current_version = ?, is_gray = ? WHERE id = ?'
      ).run(currentVersion, isGray ? 1 : 0, inst.id);
      updated.push({ ...inst, current_version: currentVersion, is_gray: isGray ? 1 : 0 });
    }

    return updated;
  },

  getInstanceStats(appId) {
    const instances = this.listInstances(appId);
    const stats = {};

    for (const inst of instances) {
      const isGrayFlag = inst.is_gray === 1;
      const versionKey = `${inst.current_version}${isGrayFlag ? '-gray' : ''}`;
      if (!stats[versionKey]) {
        stats[versionKey] = { version: inst.current_version, isGray: isGrayFlag, count: 0, instances: [] };
      }
      stats[versionKey].count++;
      stats[versionKey].instances.push({ id: inst.id, ip: inst.ip, name: inst.name });
    }

    return Object.values(stats);
  },
};

module.exports = GrayRouter;
