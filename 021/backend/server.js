const express = require('express');
const cors = require('cors');
const path = require('path');
const { initializeDatabase } = require('./db');
const ConfigStore = require('./configStore');
const VersionManager = require('./versionManager');
const GrayRouter = require('./grayRouter');
const AuditLogger = require('./auditLogger');
const WebhookManager = require('./webhookManager');
const { configCache } = require('./cacheManager');

const app = express();
app.use(cors());
app.use(express.json());

app.use(express.static(path.join(__dirname, '../frontend/build')));

function getOperator(req) {
  return req.headers['x-operator'] || req.query.operator || 'system';
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/apps', (req, res) => {
  try {
    res.json(ConfigStore.listApps());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps', (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) return res.status(400).json({ error: 'name is required' });
    const app = ConfigStore.createApp(name, description || '');
    AuditLogger.log(app.id, AuditLogger.OPERATION_TYPES.APP_CREATE, {
      operator: getOperator(req),
      details: { name, description },
    });
    res.json(app);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/apps/:appId', (req, res) => {
  try {
    const appId = Number(req.params.appId);
    const app = ConfigStore.getApp(appId);
    if (app) {
      AuditLogger.log(appId, AuditLogger.OPERATION_TYPES.APP_DELETE, {
        operator: getOperator(req),
        details: { name: app.name },
      });
    }
    ConfigStore.deleteApp(appId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/configs', (req, res) => {
  try {
    const { isGray } = req.query;
    res.json(ConfigStore.getLatestConfigs(Number(req.params.appId), isGray === 'true'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/configs', (req, res) => {
  try {
    const { key, value, isGray, configs } = req.body;
    const appId = Number(req.params.appId);
    const operator = getOperator(req);

    if (configs && Array.isArray(configs)) {
      const results = ConfigStore.setConfigBatch(appId, configs, isGray || false);
      results.forEach(cfg => {
        AuditLogger.log(appId, AuditLogger.OPERATION_TYPES.CONFIG_UPDATE, {
          operator,
          configKey: cfg.key,
          newValue: cfg.value,
          version: cfg.version,
          isGray: cfg.is_gray === 1,
        });
      });
      configCache.invalidateApp(appId);
      WebhookManager.triggerConfigChange(appId, { type: 'batch', configs: results });
      return res.json(results);
    }

    if (!key || value === undefined) {
      return res.status(400).json({ error: 'key and value are required' });
    }

    const oldConfig = ConfigStore.getConfig(appId, key, null, isGray || false);
    const newConfig = ConfigStore.setConfig(appId, key, value, isGray || false);

    AuditLogger.log(appId, AuditLogger.OPERATION_TYPES.CONFIG_UPDATE, {
      operator,
      configKey: key,
      oldValue: oldConfig ? oldConfig.value : null,
      newValue: newConfig.value,
      version: newConfig.version,
      isGray: newConfig.is_gray === 1,
    });

    configCache.invalidateApp(appId);

    WebhookManager.triggerConfigChange(appId, {
      key,
      oldValue: oldConfig ? oldConfig.value : null,
      newValue: newConfig.value,
      version: newConfig.version,
      isGray: newConfig.is_gray === 1,
    });

    res.json(newConfig);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/configs/:key/versions', (req, res) => {
  try {
    const { isGray } = req.query;
    res.json(VersionManager.getVersionTimeline(
      Number(req.params.appId),
      req.params.key,
      isGray === 'true'
    ));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/rollback', (req, res) => {
  try {
    const { key, targetVersion, isGray } = req.body;
    const appId = Number(req.params.appId);
    const operator = getOperator(req);

    if (key) {
      const oldConfig = ConfigStore.getConfig(appId, key, null, isGray || false);
      const result = VersionManager.rollbackToVersion(appId, key, targetVersion, isGray || false);

      AuditLogger.log(appId, AuditLogger.OPERATION_TYPES.CONFIG_ROLLBACK, {
        operator,
        configKey: key,
        oldValue: oldConfig ? oldConfig.value : null,
        newValue: result.value,
        version: result.version,
        isGray: result.is_gray === 1,
        details: { targetVersion },
      });

      configCache.invalidateApp(appId);

      WebhookManager.triggerRollback(appId, {
        type: 'single',
        key,
        targetVersion,
        newVersion: result.version,
        isGray: result.is_gray === 1,
      });

      return res.json(result);
    }

    const oldConfigs = ConfigStore.getLatestConfigs(appId, isGray || false);
    const results = VersionManager.rollbackAppToVersion(appId, targetVersion, isGray || false);

    results.forEach(cfg => {
      const oldCfg = oldConfigs.find(c => c.key === cfg.key);
      AuditLogger.log(appId, AuditLogger.OPERATION_TYPES.CONFIG_ROLLBACK, {
        operator,
        configKey: cfg.key,
        oldValue: oldCfg ? oldCfg.value : null,
        newValue: cfg.value,
        version: cfg.version,
        isGray: cfg.is_gray === 1,
        details: { targetVersion },
      });
    });

    const grayRule = GrayRouter.getGrayRule(appId);
    let grayRuleUpdated = null;
    if (grayRule && grayRule.enabled && grayRule.gray_version > targetVersion) {
      grayRuleUpdated = GrayRouter.setGrayRule(
        appId,
        grayRule.rule_type,
        grayRule.rule_value,
        targetVersion,
        true
      );
      AuditLogger.log(appId, AuditLogger.OPERATION_TYPES.GRAY_RULE_UPDATE, {
        operator,
        oldValue: JSON.stringify({ version: grayRule.gray_version }),
        newValue: JSON.stringify({ version: targetVersion }),
        version: targetVersion,
        details: { reason: 'auto_update_after_rollback' },
      });
    }

    configCache.invalidateApp(appId);

    WebhookManager.triggerRollback(appId, {
      type: 'full',
      targetVersion,
      configs: results,
      isGray: isGray || false,
      grayRuleUpdated: !!grayRuleUpdated,
      oldGrayVersion: grayRule ? grayRule.gray_version : null,
      newGrayVersion: grayRuleUpdated ? grayRuleUpdated.gray_version : null,
    });

    res.json({
      configs: results,
      grayRuleUpdated: !!grayRuleUpdated,
      oldGrayVersion: grayRule ? grayRule.gray_version : null,
      newGrayVersion: grayRuleUpdated ? grayRuleUpdated.gray_version : null,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/version-info', (req, res) => {
  try {
    res.json(VersionManager.getGlobalVersionInfo(Number(req.params.appId)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/gray-rule', (req, res) => {
  try {
    const rule = GrayRouter.getGrayRule(Number(req.params.appId));
    res.json(rule || {});
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/gray-rule', (req, res) => {
  try {
    const { ruleType, ruleValue, grayVersion, enabled } = req.body;
    const appId = Number(req.params.appId);
    const operator = getOperator(req);

    const oldRule = GrayRouter.getGrayRule(appId);
    const rule = GrayRouter.setGrayRule(
      appId,
      ruleType || 'ip_mod',
      ruleValue || '2',
      grayVersion || 1,
      enabled !== undefined ? enabled : true
    );

    const operation = oldRule && oldRule.enabled !== rule.enabled
      ? AuditLogger.OPERATION_TYPES.GRAY_RULE_TOGGLE
      : AuditLogger.OPERATION_TYPES.GRAY_RULE_UPDATE;

    AuditLogger.log(appId, operation, {
      operator,
      oldValue: oldRule ? JSON.stringify({ type: oldRule.rule_type, value: oldRule.rule_value, version: oldRule.gray_version, enabled: !!oldRule.enabled }) : null,
      newValue: JSON.stringify({ type: rule.rule_type, value: rule.rule_value, version: rule.gray_version, enabled: !!rule.enabled }),
      version: rule.gray_version,
    });

    WebhookManager.triggerGrayRuleChange(appId, {
      oldRule: oldRule ? { type: oldRule.rule_type, value: oldRule.rule_value, version: oldRule.gray_version, enabled: !!oldRule.enabled } : null,
      newRule: { type: rule.rule_type, value: rule.rule_value, version: rule.gray_version, enabled: !!rule.enabled },
    });

    res.json(rule);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/fetch-config', (req, res) => {
  try {
    const ip = req.headers['x-user-ip'] || req.query.ip || '127.0.0.1';
    const result = GrayRouter.resolveConfig(Number(req.params.appId), ip);
    res.json({ ...result, ip });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/instances', (req, res) => {
  try {
    res.json(GrayRouter.listInstances(Number(req.params.appId)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/instances', (req, res) => {
  try {
    const { ip, name } = req.body;
    if (!ip || !name) return res.status(400).json({ error: 'ip and name are required' });
    res.json(GrayRouter.addInstance(Number(req.params.appId), ip, name));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/apps/:appId/instances/:instanceId', (req, res) => {
  try {
    GrayRouter.removeInstance(Number(req.params.appId), Number(req.params.instanceId));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/instances/refresh', (req, res) => {
  try {
    res.json(GrayRouter.refreshInstances(Number(req.params.appId)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/instance-stats', (req, res) => {
  try {
    res.json(GrayRouter.getInstanceStats(Number(req.params.appId)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/audit-logs', (req, res) => {
  try {
    const { operation, limit = 100, offset = 0 } = req.query;
    const appId = Number(req.params.appId);
    const logs = AuditLogger.getLogs(appId, {
      operation: operation || null,
      limit: Number(limit),
      offset: Number(offset),
    });
    const total = AuditLogger.getLogCount(appId, { operation: operation || null });
    res.json({ logs, total, operationTypes: AuditLogger.getOperationTypes() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/webhook', (req, res) => {
  try {
    const webhook = WebhookManager.getWebhook(Number(req.params.appId));
    res.json(webhook || { url: '', enabled: false, secret: '' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/webhook', (req, res) => {
  try {
    const { url, enabled, secret } = req.body;
    if (!url) return res.status(400).json({ error: 'url is required' });
    const webhook = WebhookManager.setWebhook(
      Number(req.params.appId),
      url,
      enabled !== undefined ? enabled : true,
      secret || ''
    );
    res.json(webhook);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/apps/:appId/webhook', (req, res) => {
  try {
    WebhookManager.deleteWebhook(Number(req.params.appId));
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/webhook/test', async (req, res) => {
  try {
    const result = await WebhookManager.triggerWebhook(Number(req.params.appId), 'test', {
      message: 'Webhook test from Config Center',
      timestamp: new Date().toISOString(),
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/fetch-config-batch', (req, res) => {
  try {
    const { keys } = req.body;
    const ip = req.headers['x-user-ip'] || req.query.ip || '127.0.0.1';
    const appId = Number(req.params.appId);
    const result = GrayRouter.resolveConfigBatch(appId, keys || [], ip);
    res.json({ ...result, ip });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/apps/:appId/cache-stats', (req, res) => {
  try {
    const stats = configCache.getStats();
    res.json(stats);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/apps/:appId/cache-invalidate', (req, res) => {
  try {
    const count = configCache.invalidateApp(Number(req.params.appId));
    res.json({ invalidated: count });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cache-stats', (req, res) => {
  try {
    res.json(configCache.getStats());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3005;

initializeDatabase();
app.listen(PORT, () => {
  console.log(`Config Center server running on port ${PORT}`);
});
