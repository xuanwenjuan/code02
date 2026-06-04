import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

export default function ConfigEditor({ appId, API }) {
  const [configs, setConfigs] = useState([]);
  const [grayConfigs, setGrayConfigs] = useState([]);
  const [newKey, setNewKey] = useState('');
  const [newValue, setNewValue] = useState('');
  const [editingKey, setEditingKey] = useState(null);
  const [editValue, setEditValue] = useState('');
  const [showGray, setShowGray] = useState(false);
  const [grayRule, setGrayRule] = useState(null);
  const [grayRuleForm, setGrayRuleForm] = useState({
    ruleType: 'ip_mod',
    ruleValue: '2',
    grayVersion: 1,
    enabled: false,
  });
  const [versionInfo, setVersionInfo] = useState(null);
  const [webhook, setWebhook] = useState({ url: '', enabled: false, secret: '' });
  const [testResult, setTestResult] = useState(null);

  const fetchConfigs = useCallback(async () => {
    try {
      const [normalRes, grayRes, ruleRes, infoRes, webhookRes] = await Promise.all([
        axios.get(`${API}/apps/${appId}/configs?isGray=false`),
        axios.get(`${API}/apps/${appId}/configs?isGray=true`),
        axios.get(`${API}/apps/${appId}/gray-rule`),
        axios.get(`${API}/apps/${appId}/version-info`),
        axios.get(`${API}/apps/${appId}/webhook`),
      ]);
      setConfigs(normalRes.data);
      setGrayConfigs(grayRes.data);
      if (ruleRes.data && ruleRes.data.id) {
        setGrayRule(ruleRes.data);
        setGrayRuleForm({
          ruleType: ruleRes.data.rule_type,
          ruleValue: ruleRes.data.rule_value,
          grayVersion: ruleRes.data.gray_version,
          enabled: ruleRes.data.enabled,
        });
      }
      setVersionInfo(infoRes.data);
      setWebhook(webhookRes.data || { url: '', enabled: false, secret: '' });
    } catch (err) {
      console.error('Failed to fetch configs:', err);
    }
  }, [appId, API]);

  useEffect(() => {
    fetchConfigs();
  }, [fetchConfigs]);

  const addConfig = async () => {
    if (!newKey.trim() || !newValue.trim()) return;
    try {
      await axios.post(`${API}/apps/${appId}/configs`, {
        key: newKey,
        value: newValue,
        isGray: showGray,
      });
      setNewKey('');
      setNewValue('');
      fetchConfigs();
    } catch (err) {
      console.error('Failed to add config:', err);
    }
  };

  const updateConfig = async (key, value, isGray) => {
    try {
      await axios.post(`${API}/apps/${appId}/configs`, { key, value, isGray });
      setEditingKey(null);
      setEditValue('');
      fetchConfigs();
    } catch (err) {
      console.error('Failed to update config:', err);
    }
  };

  const saveGrayRule = async () => {
    try {
      const res = await axios.post(`${API}/apps/${appId}/gray-rule`, grayRuleForm);
      setGrayRule(res.data);
      fetchConfigs();
    } catch (err) {
      console.error('Failed to save gray rule:', err);
    }
  };

  const rollbackKey = async (key, targetVersion, isGray) => {
    try {
      await axios.post(`${API}/apps/${appId}/rollback`, { key, targetVersion, isGray });
      fetchConfigs();
    } catch (err) {
      console.error('Failed to rollback:', err);
    }
  };

  const saveWebhook = async () => {
    try {
      const res = await axios.post(`${API}/apps/${appId}/webhook`, webhook);
      setWebhook(res.data);
    } catch (err) {
      console.error('Failed to save webhook:', err);
    }
  };

  const testWebhook = async () => {
    try {
      const res = await axios.post(`${API}/apps/${appId}/webhook/test`);
      setTestResult(res.data);
    } catch (err) {
      setTestResult({ error: err.message });
    }
  };

  const deleteWebhook = async () => {
    try {
      await axios.delete(`${API}/apps/${appId}/webhook`);
      setWebhook({ url: '', enabled: false, secret: '' });
    } catch (err) {
      console.error('Failed to delete webhook:', err);
    }
  };

  const currentConfigs = showGray ? grayConfigs : configs;

  return (
    <div style={styles.wrapper}>
      <div style={styles.mainSection}>
        <div style={styles.sectionHeader}>
          <h2 style={styles.sectionTitle}>
            {showGray ? '🟣 灰度配置' : '🔵 正式配置'}
          </h2>
          <div style={styles.toggleRow}>
            <span style={{ fontSize: 13, color: '#666' }}>查看灰度配置</span>
            <button
              onClick={() => setShowGray(!showGray)}
              style={{
                ...styles.toggleBtn,
                backgroundColor: showGray ? '#667eea' : '#ccc',
              }}
            >
              {showGray ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {versionInfo && (
          <div style={styles.versionBadge}>
            当前正式最高版本: v{versionInfo.normalMaxVersion} | 灰度最高版本: v{versionInfo.grayMaxVersion}
          </div>
        )}

        <div style={styles.addForm}>
          <input
            placeholder="配置键 (key)"
            value={newKey}
            onChange={e => setNewKey(e.target.value)}
            style={styles.input}
          />
          <input
            placeholder="配置值 (value)"
            value={newValue}
            onChange={e => setNewValue(e.target.value)}
            style={styles.input}
          />
          <button onClick={addConfig} style={styles.btnAdd}>
            {showGray ? '添加灰度配置' : '添加正式配置'}
          </button>
        </div>

        <div style={styles.configList}>
          {currentConfigs.length === 0 && (
            <div style={styles.empty}>暂无{showGray ? '灰度' : '正式'}配置</div>
          )}
          {currentConfigs.map(cfg => (
            <div key={cfg.id} style={styles.configItem}>
              <div style={styles.configKey}>
                <span style={styles.keyTag}>{cfg.key}</span>
                <span style={styles.versionTag}>v{cfg.version}</span>
                {cfg.is_gray && <span style={styles.grayTag}>灰度</span>}
              </div>
              <div style={styles.configValue}>
                {editingKey === cfg.key ? (
                  <div style={styles.editRow}>
                    <input
                      value={editValue}
                      onChange={e => setEditValue(e.target.value)}
                      style={styles.input}
                    />
                    <button
                      onClick={() => updateConfig(cfg.key, editValue, showGray)}
                      style={styles.btnSave}
                    >
                      保存
                    </button>
                    <button
                      onClick={() => { setEditingKey(null); setEditValue(''); }}
                      style={styles.btnCancel}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <div style={styles.valueRow}>
                    <code style={styles.valueCode}>{cfg.value}</code>
                    <button
                      onClick={() => { setEditingKey(cfg.key); setEditValue(cfg.value); }}
                      style={styles.btnEdit}
                    >
                      编辑
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={styles.graySection}>
        <h3 style={styles.sectionTitle}>⚙️ 灰度规则配置</h3>
        <div style={styles.formGroup}>
          <label style={styles.formLabel}>规则类型</label>
          <select
            value={grayRuleForm.ruleType}
            onChange={e => setGrayRuleForm({ ...grayRuleForm, ruleType: e.target.value })}
            style={styles.select}
          >
            <option value="ip_mod">IP 取模 (IP后缀 % N == 0)</option>
            <option value="ip_suffix">IP 后缀偶数 (IP后缀 % 2 == 0)</option>
            <option value="ip_range">IP 范围 (起止IP)</option>
          </select>
        </div>
        <div style={styles.formGroup}>
          <label style={styles.formLabel}>
            {grayRuleForm.ruleType === 'ip_range' ? 'IP范围 (如 192.168.1.1-192.168.1.100)' : '规则值'}
          </label>
          <input
            value={grayRuleForm.ruleValue}
            onChange={e => setGrayRuleForm({ ...grayRuleForm, ruleValue: e.target.value })}
            style={styles.input}
            placeholder={grayRuleForm.ruleType === 'ip_mod' ? '如输入 2 表示末位%2==0' : ''}
          />
        </div>
        <div style={styles.formGroup}>
          <label style={styles.formLabel}>灰度版本号</label>
          <input
            type="number"
            value={grayRuleForm.grayVersion}
            onChange={e => setGrayRuleForm({ ...grayRuleForm, grayVersion: Number(e.target.value) })}
            style={styles.input}
            min={1}
          />
        </div>
        <div style={styles.formGroup}>
          <label style={styles.formLabel}>
            <input
              type="checkbox"
              checked={grayRuleForm.enabled}
              onChange={e => setGrayRuleForm({ ...grayRuleForm, enabled: e.target.checked })}
              style={{ marginRight: 8 }}
            />
            启用灰度
          </label>
        </div>
        <button onClick={saveGrayRule} style={styles.btnAdd}>
          保存灰度规则
        </button>

        {grayRule && grayRule.enabled && (
          <div style={styles.grayStatus}>
            ✅ 灰度已启用 | 规则: {grayRule.rule_type} | 灰度版本: v{grayRule.gray_version}
          </div>
        )}

        <div style={styles.quickRollback}>
          <h4 style={styles.sectionTitle}>⏪ 快速回滚</h4>
          {versionInfo && versionInfo.keys.normal.map(k => (
            <div key={k.key} style={styles.rollbackRow}>
              <span style={styles.keyTag}>{k.key}</span>
              <span style={{ fontSize: 12, color: '#888' }}>当前 v{k.latest_version}</span>
              <input
                type="number"
                min={1}
                max={k.latest_version - 1}
                placeholder="目标版本"
                id={`rollback-${k.key}`}
                style={{ ...styles.input, width: 90, fontSize: 12 }}
              />
              <button
                onClick={() => {
                  const input = document.getElementById(`rollback-${k.key}`);
                  const v = Number(input.value);
                  if (v > 0) rollbackKey(k.key, v, false);
                }}
                style={styles.btnRollback}
              >
                回滚
              </button>
            </div>
          ))}
        </div>

        <div style={styles.webhookSection}>
          <h4 style={styles.sectionTitle}>🔔 Webhook 配置</h4>
          <p style={styles.desc}>
            配置变更、回滚、灰度规则变更时会触发 HTTP 回调
          </p>
          <div style={styles.formGroup}>
            <label style={styles.formLabel}>回调 URL</label>
            <input
              value={webhook.url}
              onChange={e => setWebhook({ ...webhook, url: e.target.value })}
              style={styles.input}
              placeholder="https://example.com/webhook"
            />
          </div>
          <div style={styles.formGroup}>
            <label style={styles.formLabel}>签名密钥 (可选)</label>
            <input
              value={webhook.secret}
              onChange={e => setWebhook({ ...webhook, secret: e.target.value })}
              style={styles.input}
              placeholder="用于 X-Webhook-Secret 签名头"
            />
          </div>
          <div style={styles.formGroup}>
            <label style={styles.formLabel}>
              <input
                type="checkbox"
                checked={webhook.enabled}
                onChange={e => setWebhook({ ...webhook, enabled: e.target.checked })}
                style={{ marginRight: 8 }}
              />
              启用 Webhook
            </label>
          </div>
          <div style={styles.webhookActions}>
            <button onClick={saveWebhook} style={styles.btnAdd}>
              保存配置
            </button>
            <button onClick={testWebhook} style={styles.btnTest}>
              测试发送
            </button>
            {webhook.id && (
              <button onClick={deleteWebhook} style={styles.btnDanger}>
                删除
              </button>
            )}
          </div>
          {testResult && (
            <div style={{
              ...styles.testResult,
              backgroundColor: testResult.triggered ? '#f0fdf4' : '#fef2f2',
              borderColor: testResult.triggered ? '#86efac' : '#fca5a5',
            }}>
              {testResult.triggered
                ? `✅ 发送成功 (状态码: ${testResult.statusCode})`
                : `❌ 发送失败: ${testResult.error || testResult.reason}`
              }
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const styles = {
  wrapper: {
    display: 'grid',
    gridTemplateColumns: '1fr 380px',
    gap: 16,
  },
  mainSection: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 20,
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  },
  graySection: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 20,
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  },
  sectionHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    margin: '0 0 12px',
    fontSize: 18,
    fontWeight: 600,
    color: '#333',
  },
  toggleRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  toggleBtn: {
    padding: '4px 12px',
    borderRadius: 12,
    border: 'none',
    color: '#fff',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    transition: 'background 0.2s',
  },
  versionBadge: {
    padding: '8px 12px',
    backgroundColor: '#f0f4ff',
    borderRadius: 6,
    fontSize: 13,
    color: '#667eea',
    marginBottom: 12,
    fontWeight: 500,
  },
  addForm: {
    display: 'flex',
    gap: 8,
    marginBottom: 16,
  },
  input: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 14,
    flex: 1,
  },
  select: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 14,
    width: '100%',
  },
  btnAdd: {
    padding: '8px 16px',
    borderRadius: 6,
    border: 'none',
    backgroundColor: '#667eea',
    color: '#fff',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  configList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  configItem: {
    padding: 12,
    border: '1px solid #e5e7eb',
    borderRadius: 6,
    backgroundColor: '#fafbfc',
  },
  configKey: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  keyTag: {
    padding: '2px 8px',
    borderRadius: 4,
    backgroundColor: '#e0e7ff',
    color: '#4338ca',
    fontSize: 13,
    fontWeight: 600,
  },
  versionTag: {
    padding: '2px 6px',
    borderRadius: 4,
    backgroundColor: '#dcfce7',
    color: '#166534',
    fontSize: 11,
    fontWeight: 600,
  },
  grayTag: {
    padding: '2px 6px',
    borderRadius: 4,
    backgroundColor: '#f3e8ff',
    color: '#7c3aed',
    fontSize: 11,
    fontWeight: 600,
  },
  configValue: {},
  valueRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  valueCode: {
    flex: 1,
    padding: '6px 10px',
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
    fontSize: 13,
    fontFamily: 'monospace',
    color: '#334155',
  },
  editRow: {
    display: 'flex',
    gap: 6,
    alignItems: 'center',
  },
  btnEdit: {
    padding: '4px 10px',
    borderRadius: 4,
    border: '1px solid #d0d5dd',
    backgroundColor: '#fff',
    fontSize: 12,
    cursor: 'pointer',
  },
  btnSave: {
    padding: '4px 10px',
    borderRadius: 4,
    border: 'none',
    backgroundColor: '#22c55e',
    color: '#fff',
    fontSize: 12,
    cursor: 'pointer',
  },
  btnCancel: {
    padding: '4px 10px',
    borderRadius: 4,
    border: '1px solid #d0d5dd',
    backgroundColor: '#fff',
    fontSize: 12,
    cursor: 'pointer',
  },
  empty: {
    textAlign: 'center',
    padding: 30,
    color: '#999',
    fontSize: 14,
  },
  formGroup: {
    marginBottom: 12,
  },
  formLabel: {
    display: 'block',
    fontSize: 13,
    fontWeight: 500,
    color: '#555',
    marginBottom: 4,
  },
  grayStatus: {
    marginTop: 12,
    padding: '8px 12px',
    backgroundColor: '#f0fdf4',
    border: '1px solid #bbf7d0',
    borderRadius: 6,
    fontSize: 13,
    color: '#166534',
  },
  quickRollback: {
    marginTop: 20,
    paddingTop: 16,
    borderTop: '1px solid #e5e7eb',
  },
  rollbackRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  btnRollback: {
    padding: '4px 10px',
    borderRadius: 4,
    border: 'none',
    backgroundColor: '#f59e0b',
    color: '#fff',
    fontSize: 12,
    fontWeight: 600,
    cursor: 'pointer',
  },
  webhookSection: {
    marginTop: 20,
    paddingTop: 16,
    borderTop: '1px solid #e5e7eb',
  },
  desc: {
    fontSize: 12,
    color: '#888',
    margin: '0 0 12px',
  },
  webhookActions: {
    display: 'flex',
    gap: 8,
    marginBottom: 12,
  },
  btnTest: {
    padding: '8px 14px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    backgroundColor: '#f9fafb',
    fontSize: 13,
    cursor: 'pointer',
  },
  btnDanger: {
    padding: '8px 14px',
    borderRadius: 6,
    border: '1px solid #fca5a5',
    backgroundColor: '#fef2f2',
    color: '#dc2626',
    fontSize: 13,
    cursor: 'pointer',
  },
  testResult: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid',
    fontSize: 12,
  },
};
