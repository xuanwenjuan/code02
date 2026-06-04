const ConfigStore = require('./configStore');

const VersionManager = {
  getVersionTimeline(appId, key, isGray = false) {
    const versions = ConfigStore.getAllConfigVersions(appId, key, isGray);
    return versions.map(v => ({
      version: v.version,
      key: v.key,
      value: v.value,
      isGray: v.is_gray === 1,
      createdAt: v.created_at,
    }));
  },

  rollbackToVersion(appId, key, targetVersion, isGray = false) {
    const targetConfig = ConfigStore.getConfig(appId, key, targetVersion, isGray);
    if (!targetConfig) {
      throw new Error(`Version ${targetVersion} not found for key "${key}"`);
    }

    return ConfigStore.setConfig(appId, key, targetConfig.value, isGray);
  },

  rollbackAppToVersion(appId, targetVersion, isGray = false) {
    const configsAtVersion = ConfigStore.getConfigAtVersion(appId, targetVersion, isGray);
    if (configsAtVersion.length === 0) {
      throw new Error(`No configs found at version ${targetVersion}`);
    }

    const results = [];
    for (const config of configsAtVersion) {
      results.push(ConfigStore.setConfig(appId, config.key, config.value, isGray));
    }
    return results;
  },

  getGlobalVersionInfo(appId) {
    const normalMax = ConfigStore.getGlobalMaxVersion(appId, false);
    const grayMax = ConfigStore.getGlobalMaxVersion(appId, true);
    const keysInfo = ConfigStore.getAllKeysWithVersions(appId);

    return {
      normalMaxVersion: normalMax,
      grayMaxVersion: grayMax,
      keys: keysInfo,
    };
  },
};

module.exports = VersionManager;
