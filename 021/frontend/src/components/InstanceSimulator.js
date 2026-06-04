import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

export default function InstanceSimulator({ appId, API }) {
  const [instances, setInstances] = useState([]);
  const [stats, setStats] = useState([]);
  const [newInstanceIp, setNewInstanceIp] = useState('');
  const [newInstanceName, setNewInstanceName] = useState('');
  const [testIp, setTestIp] = useState('');
  const [testResult, setTestResult] = useState(null);
  const [cacheStats, setCacheStats] = useState(null);

  const fetchInstances = useCallback(async () => {
    try {
      const [instRes, statsRes] = await Promise.all([
        axios.get(`${API}/apps/${appId}/instances`),
        axios.get(`${API}/apps/${appId}/instance-stats`),
      ]);
      setInstances(instRes.data);
      setStats(statsRes.data);
    } catch (err) {
      console.error('Failed to fetch instances:', err);
    }
  }, [appId, API]);

  useEffect(() => {
    fetchInstances();
  }, [fetchInstances]);

  const addInstance = async () => {
    if (!newInstanceIp.trim() || !newInstanceName.trim()) return;
    try {
      await axios.post(`${API}/apps/${appId}/instances`, {
        ip: newInstanceIp,
        name: newInstanceName,
      });
      setNewInstanceIp('');
      setNewInstanceName('');
      fetchInstances();
    } catch (err) {
      console.error('Failed to add instance:', err);
    }
  };

  const removeInstance = async (instanceId) => {
    try {
      await axios.delete(`${API}/apps/${appId}/instances/${instanceId}`);
      fetchInstances();
    } catch (err) {
      console.error('Failed to remove instance:', err);
    }
  };

  const refreshInstances = async () => {
    try {
      await axios.post(`${API}/apps/${appId}/instances/refresh`);
      fetchInstances();
    } catch (err) {
      console.error('Failed to refresh instances:', err);
    }
  };

  const testConfigFetch = async () => {
    if (!testIp.trim()) return;
    try {
      const res = await axios.post(`${API}/apps/${appId}/fetch-config-batch`, {
        keys: [],
      }, {
        headers: { 'X-User-IP': testIp },
      });
      setTestResult(res.data);
    } catch (err) {
      console.error('Failed to test config fetch:', err);
    }
  };

  const fetchCacheStats = async () => {
    try {
      const res = await axios.get(`${API}/apps/${appId}/cache-stats`);
      setCacheStats(res.data);
    } catch (err) {
      console.error('Failed to fetch cache stats:', err);
    }
  };

  const invalidateCache = async () => {
    try {
      await axios.post(`${API}/apps/${appId}/cache-invalidate`);
      fetchCacheStats();
    } catch (err) {
      console.error('Failed to invalidate cache:', err);
    }
  };

  const generateRandomIp = () => {
    const octets = [
      10 + Math.floor(Math.random() * 240),
      Math.floor(Math.random() * 256),
      Math.floor(Math.random() * 256),
      Math.floor(Math.random() * 256),
    ];
    return octets.join('.');
  };

  const addBatchInstances = async (count) => {
    for (let i = 0; i < count; i++) {
      const ip = generateRandomIp();
      try {
        await axios.post(`${API}/apps/${appId}/instances`, {
          ip,
          name: `instance-${Date.now()}-${i}`,
        });
      } catch (err) {
        console.error('Failed to add batch instance:', err);
      }
    }
    fetchInstances();
  };

  return (
    <div style={styles.wrapper}>
      <div style={styles.leftPanel}>
        <div style={styles.panel}>
          <h3 style={styles.panelTitle}>🖥️ 实例管理</h3>
          <div style={styles.addForm}>
            <input
              placeholder="IP 地址 (如 192.168.1.10)"
              value={newInstanceIp}
              onChange={e => setNewInstanceIp(e.target.value)}
              style={styles.input}
            />
            <input
              placeholder="实例名称"
              value={newInstanceName}
              onChange={e => setNewInstanceName(e.target.value)}
              style={styles.input}
            />
            <button onClick={addInstance} style={styles.btnAdd}>添加实例</button>
          </div>
          <div style={styles.batchRow}>
            <button onClick={() => addBatchInstances(5)} style={styles.btnBatch}>+5 随机实例</button>
            <button onClick={() => addBatchInstances(10)} style={styles.btnBatch}>+10 随机实例</button>
            <button onClick={refreshInstances} style={styles.btnRefresh}>🔄 刷新状态</button>
          </div>

          <div style={styles.instanceList}>
            {instances.length === 0 && (
              <div style={styles.empty}>暂无实例，请添加实例以模拟灰度发布</div>
            )}
            {instances.map(inst => (
              <div key={inst.id} style={styles.instanceCard(inst.is_gray)}>
                <div style={styles.instanceHeader}>
                  <span style={styles.instanceName}>{inst.name}</span>
                  <span style={inst.is_gray ? styles.grayBadge : styles.normalBadge}>
                    {inst.is_gray ? '🟣 灰度' : '🔵 正式'}
                  </span>
                </div>
                <div style={styles.instanceMeta}>
                  <span>IP: {inst.ip}</span>
                  <span>版本: v{inst.current_version}</span>
                </div>
                <button
                  onClick={() => removeInstance(inst.id)}
                  style={styles.btnRemove}
                >
                  移除
                </button>
              </div>
            ))}
          </div>
        </div>

        <div style={styles.panel}>
          <h3 style={styles.panelTitle}>🔍 配置拉取模拟</h3>
          <p style={styles.desc}>
            模拟客户端通过 X-User-IP 请求头拉取配置，根据灰度规则返回对应版本
          </p>
          <div style={styles.addForm}>
            <input
              placeholder="输入测试 IP (如 192.168.1.4)"
              value={testIp}
              onChange={e => setTestIp(e.target.value)}
              style={styles.input}
            />
            <button onClick={() => setTestIp(generateRandomIp())} style={styles.btnRandom}>
              随机IP
            </button>
            <button onClick={testConfigFetch} style={styles.btnAdd}>拉取配置</button>
          </div>

          {testResult && (
            <div style={styles.testResult(testResult.isGray)}>
              <div style={styles.testResultHeader}>
                <strong>IP: {testResult.ip}</strong>
                <span style={testResult.isGray ? styles.grayBadge : styles.normalBadge}>
                  {testResult.isGray ? '🟣 命中灰度' : '🔵 正式版本'}
                </span>
              </div>
              <div style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
                返回版本: v{testResult.version}
              </div>
              <div style={{ fontSize: 11, marginBottom: 8, padding: '2px 6px', borderRadius: 4, display: 'inline-block',
                backgroundColor: testResult.fromCache ? '#fef3c7' : '#e0f2fe',
                color: testResult.fromCache ? '#92400e' : '#075985',
              }}>
                {testResult.fromCache ? '⚡ 缓存命中 (TTL 10s)' : '🔍 数据库查询'}
              </div>
              {testResult.configs.map(cfg => (
                <div key={cfg.key} style={styles.configRow}>
                  <span style={styles.configKey}>{cfg.key}</span>
                  <code style={styles.configVal}>{cfg.value}</code>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div style={styles.rightPanel}>
        <div style={styles.panel}>
          <h3 style={styles.panelTitle}>📊 版本生效统计</h3>
          {stats.length === 0 && (
            <div style={styles.empty}>暂无实例数据</div>
          )}
          {stats.map((stat, idx) => {
            const total = instances.length || 1;
            const percentage = ((stat.count / total) * 100).toFixed(1);
            return (
              <div key={idx} style={styles.statCard}>
                <div style={styles.statHeader}>
                  <span style={{
                    ...styles.statVersion,
                    backgroundColor: stat.isGray ? '#f3e8ff' : '#e0e7ff',
                    color: stat.isGray ? '#7c3aed' : '#4338ca',
                  }}>
                    v{stat.version} {stat.isGray ? '(灰度)' : '(正式)'}
                  </span>
                  <span style={styles.statCount}>
                    {stat.count} 个实例 ({percentage}%)
                  </span>
                </div>
                <div style={styles.statBar}>
                  <div style={{
                    ...styles.statBarFill(stat.isGray),
                    width: `${percentage}%`,
                  }} />
                </div>
                <div style={styles.statInstances}>
                  {stat.instances.map(inst => (
                    <span key={inst.id} style={styles.instanceTag}>
                      {inst.name} ({inst.ip})
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div style={styles.panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ ...styles.panelTitle, margin: 0 }}>🗄️ 缓存统计</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <button onClick={fetchCacheStats} style={styles.btnSmall}>刷新</button>
              <button onClick={invalidateCache} style={styles.btnSmallWarn}>清空缓存</button>
            </div>
          </div>
          {cacheStats ? (
            <div>
              <div style={styles.cacheRow}>
                <span style={styles.cacheLabel}>缓存条目数</span>
                <span style={styles.cacheValue}>{cacheStats.size}</span>
              </div>
              <div style={styles.cacheRow}>
                <span style={styles.cacheLabel}>命中次数</span>
                <span style={{ ...styles.cacheValue, color: '#16a34a' }}>{cacheStats.hits}</span>
              </div>
              <div style={styles.cacheRow}>
                <span style={styles.cacheLabel}>未命中次数</span>
                <span style={{ ...styles.cacheValue, color: '#dc2626' }}>{cacheStats.misses}</span>
              </div>
              <div style={styles.cacheRow}>
                <span style={styles.cacheLabel}>写入次数</span>
                <span style={styles.cacheValue}>{cacheStats.sets}</span>
              </div>
              <div style={styles.cacheRow}>
                <span style={styles.cacheLabel}>失效次数</span>
                <span style={styles.cacheValue}>{cacheStats.invalidations}</span>
              </div>
              <div style={styles.cacheRow}>
                <span style={styles.cacheLabel}>命中率</span>
                <span style={{
                  ...styles.cacheValue,
                  fontWeight: 700,
                  color: cacheStats.hitRate !== 'N/A' && parseFloat(cacheStats.hitRate) > 50 ? '#16a34a' : '#dc2626',
                }}>
                  {cacheStats.hitRate}
                </span>
              </div>
              <div style={styles.cacheTTLInfo}>
                TTL: 10秒 | 缓存Key: 配置名+灰度规则Hash
              </div>
            </div>
          ) : (
            <div style={styles.empty}>点击"刷新"查看缓存统计</div>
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
  leftPanel: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  rightPanel: {},
  panel: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 20,
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  },
  panelTitle: {
    margin: '0 0 12px',
    fontSize: 18,
    fontWeight: 600,
    color: '#333',
  },
  desc: {
    fontSize: 13,
    color: '#888',
    margin: '0 0 12px',
  },
  addForm: {
    display: 'flex',
    gap: 8,
    marginBottom: 12,
  },
  input: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 14,
    flex: 1,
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
  batchRow: {
    display: 'flex',
    gap: 8,
    marginBottom: 16,
  },
  btnBatch: {
    padding: '6px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    backgroundColor: '#f9fafb',
    fontSize: 13,
    cursor: 'pointer',
  },
  btnRefresh: {
    padding: '6px 12px',
    borderRadius: 6,
    border: 'none',
    backgroundColor: '#3b82f6',
    color: '#fff',
    fontSize: 13,
    fontWeight: 600,
    cursor: 'pointer',
    marginLeft: 'auto',
  },
  instanceList: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 8,
    maxHeight: 400,
    overflowY: 'auto',
  },
  instanceCard: (isGray) => ({
    padding: 10,
    borderRadius: 6,
    border: `1px solid ${isGray ? '#e9d5ff' : '#c7d2fe'}`,
    backgroundColor: isGray ? '#faf5ff' : '#f5f3ff',
  }),
  instanceHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  instanceName: {
    fontSize: 13,
    fontWeight: 600,
    color: '#333',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: 120,
  },
  normalBadge: {
    padding: '1px 6px',
    borderRadius: 4,
    backgroundColor: '#dbeafe',
    color: '#1e40af',
    fontSize: 11,
    fontWeight: 600,
  },
  grayBadge: {
    padding: '1px 6px',
    borderRadius: 4,
    backgroundColor: '#f3e8ff',
    color: '#7c3aed',
    fontSize: 11,
    fontWeight: 600,
  },
  instanceMeta: {
    display: 'flex',
    gap: 12,
    fontSize: 11,
    color: '#888',
    marginBottom: 6,
  },
  btnRemove: {
    padding: '2px 8px',
    borderRadius: 4,
    border: '1px solid #fca5a5',
    backgroundColor: '#fef2f2',
    color: '#dc2626',
    fontSize: 11,
    cursor: 'pointer',
  },
  empty: {
    textAlign: 'center',
    padding: 30,
    color: '#999',
    fontSize: 14,
  },
  btnRandom: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    backgroundColor: '#f9fafb',
    fontSize: 13,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
  testResult: (isGray) => ({
    padding: 12,
    borderRadius: 6,
    border: `1px solid ${isGray ? '#e9d5ff' : '#c7d2fe'}`,
    backgroundColor: isGray ? '#faf5ff' : '#f5f3ff',
  }),
  testResultHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  configRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '4px 0',
    fontSize: 13,
  },
  configKey: {
    padding: '2px 6px',
    borderRadius: 4,
    backgroundColor: '#e0e7ff',
    color: '#4338ca',
    fontSize: 12,
    fontWeight: 600,
  },
  configVal: {
    fontFamily: 'monospace',
    fontSize: 13,
    color: '#334155',
  },
  statCard: {
    padding: 12,
    borderRadius: 6,
    border: '1px solid #e5e7eb',
    marginBottom: 12,
  },
  statHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  statVersion: {
    padding: '2px 8px',
    borderRadius: 4,
    fontSize: 13,
    fontWeight: 600,
  },
  statCount: {
    fontSize: 13,
    fontWeight: 600,
    color: '#555',
  },
  statBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
    marginBottom: 8,
  },
  statBarFill: (isGray) => ({
    height: '100%',
    borderRadius: 4,
    backgroundColor: isGray ? '#a78bfa' : '#818cf8',
    transition: 'width 0.3s ease',
  }),
  statInstances: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 4,
  },
  instanceTag: {
    padding: '1px 6px',
    borderRadius: 4,
    backgroundColor: '#f1f5f9',
    fontSize: 11,
    color: '#64748b',
  },
  btnSmall: {
    padding: '4px 10px',
    borderRadius: 4,
    border: '1px solid #d0d5dd',
    backgroundColor: '#f9fafb',
    fontSize: 12,
    cursor: 'pointer',
  },
  btnSmallWarn: {
    padding: '4px 10px',
    borderRadius: 4,
    border: '1px solid #fca5a5',
    backgroundColor: '#fef2f2',
    color: '#dc2626',
    fontSize: 12,
    cursor: 'pointer',
  },
  cacheRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '6px 0',
    borderBottom: '1px solid #f1f5f9',
  },
  cacheLabel: {
    fontSize: 13,
    color: '#64748b',
  },
  cacheValue: {
    fontSize: 14,
    fontWeight: 600,
    color: '#334155',
  },
  cacheTTLInfo: {
    marginTop: 8,
    padding: '6px 10px',
    backgroundColor: '#f0f4ff',
    borderRadius: 4,
    fontSize: 11,
    color: '#667eea',
  },
};
