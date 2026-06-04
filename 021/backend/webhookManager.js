const { db } = require('./db');
const http = require('http');
const https = require('https');

const WebhookManager = {
  setWebhook(appId, url, enabled = true, secret = '') {
    const existing = db.prepare('SELECT * FROM webhook_configs WHERE app_id = ?').get(appId);

    if (existing) {
      db.prepare(
        `UPDATE webhook_configs SET url = ?, enabled = ?, secret = ?, created_at = datetime('now')
         WHERE app_id = ?`
      ).run(url, enabled ? 1 : 0, secret, appId);
      return db.prepare('SELECT * FROM webhook_configs WHERE app_id = ?').get(appId);
    }

    const info = db.prepare(
      `INSERT INTO webhook_configs (app_id, url, enabled, secret)
       VALUES (?, ?, ?, ?)`
    ).run(appId, url, enabled ? 1 : 0, secret);
    return db.prepare('SELECT * FROM webhook_configs WHERE id = ?').get(info.lastInsertRowid);
  },

  getWebhook(appId) {
    return db.prepare('SELECT * FROM webhook_configs WHERE app_id = ?').get(appId) || null;
  },

  deleteWebhook(appId) {
    db.prepare('DELETE FROM webhook_configs WHERE app_id = ?').run(appId);
  },

  async triggerWebhook(appId, eventType, payload) {
    const webhook = this.getWebhook(appId);
    if (!webhook || !webhook.enabled) {
      return { triggered: false, reason: 'webhook not configured or disabled' };
    }

    const data = JSON.stringify({
      event: eventType,
      appId,
      timestamp: new Date().toISOString(),
      data: payload,
    });

    return new Promise((resolve) => {
      const urlObj = new URL(webhook.url);
      const lib = urlObj.protocol === 'https:' ? https : http;

      const options = {
        hostname: urlObj.hostname,
        port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
        path: urlObj.pathname + urlObj.search,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(data),
        },
        timeout: 5000,
      };

      if (webhook.secret) {
        options.headers['X-Webhook-Secret'] = webhook.secret;
      }

      const req = lib.request(options, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => {
          resolve({
            triggered: true,
            statusCode: res.statusCode,
            responseBody: body,
          });
        });
      });

      req.on('error', (err) => {
        resolve({
          triggered: false,
          error: err.message,
        });
      });

      req.on('timeout', () => {
        req.destroy();
        resolve({
          triggered: false,
          error: 'timeout',
        });
      });

      req.write(data);
      req.end();
    });
  },

  async triggerConfigChange(appId, configData) {
    return this.triggerWebhook(appId, 'config_change', configData);
  },

  async triggerRollback(appId, rollbackData) {
    return this.triggerWebhook(appId, 'rollback', rollbackData);
  },

  async triggerGrayRuleChange(appId, ruleData) {
    return this.triggerWebhook(appId, 'gray_rule_change', ruleData);
  },
};

module.exports = WebhookManager;
