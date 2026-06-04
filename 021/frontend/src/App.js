import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import ConfigEditor from './components/ConfigEditor';
import VersionTimeline from './components/VersionTimeline';
import InstanceSimulator from './components/InstanceSimulator';
import AuditLogList from './components/AuditLogList';

const API = 'http://localhost:3005/api';

export default function App() {
  const [apps, setApps] = useState([]);
  const [selectedApp, setSelectedApp] = useState(null);
  const [newAppName, setNewAppName] = useState('');
  const [newAppDesc, setNewAppDesc] = useState('');
  const [activeTab, setActiveTab] = useState('editor');

  const fetchApps = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/apps`);
      setApps(res.data);
      if (res.data.length > 0 && !selectedApp) {
        setSelectedApp(res.data[0]);
      }
    } catch (err) {
      console.error('Failed to fetch apps:', err);
    }
  }, [selectedApp]);

  useEffect(() => {
    fetchApps();
  }, [fetchApps]);

  const createApp = async () => {
    if (!newAppName.trim()) return;
    try {
      const res = await axios.post(`${API}/apps`, { name: newAppName, description: newAppDesc });
      setNewAppName('');
      setNewAppDesc('');
      setApps(prev => [...prev, res.data]);
      setSelectedApp(res.data);
    } catch (err) {
      console.error('Failed to create app:', err);
    }
  };

  const deleteApp = async (appId) => {
    try {
      await axios.delete(`${API}/apps/${appId}`);
      setApps(prev => prev.filter(a => a.id !== appId));
      if (selectedApp && selectedApp.id === appId) {
        setSelectedApp(apps.find(a => a.id !== appId) || null);
      }
    } catch (err) {
      console.error('Failed to delete app:', err);
    }
  };

  return (
    <div style={styles.container}>
      <header style={styles.header}>
        <h1 style={styles.title}>🎛️ 分布式配置中心模拟器</h1>
        <p style={styles.subtitle}>版本回滚 & 灰度发布</p>
      </header>

      <div style={styles.appBar}>
        <div style={styles.appSelector}>
          <label style={styles.label}>选择应用：</label>
          <select
            value={selectedApp ? selectedApp.id : ''}
            onChange={e => {
              const app = apps.find(a => a.id === Number(e.target.value));
              setSelectedApp(app || null);
            }}
            style={styles.select}
          >
            {apps.map(app => (
              <option key={app.id} value={app.id}>{app.name}</option>
            ))}
          </select>
        </div>

        <div style={styles.createForm}>
          <input
            placeholder="应用名称"
            value={newAppName}
            onChange={e => setNewAppName(e.target.value)}
            style={styles.input}
          />
          <input
            placeholder="描述（可选）"
            value={newAppDesc}
            onChange={e => setNewAppDesc(e.target.value)}
            style={styles.input}
          />
          <button onClick={createApp} style={styles.btnPrimary}>创建应用</button>
        </div>

        {selectedApp && (
          <button onClick={() => deleteApp(selectedApp.id)} style={styles.btnDanger}>
            删除应用
          </button>
        )}
      </div>

      {selectedApp && (
        <>
          <div style={styles.tabs}>
            {[
              { key: 'editor', label: '📝 配置编辑' },
              { key: 'timeline', label: '📜 版本时间线' },
              { key: 'instances', label: '🖥️ 实例模拟' },
              { key: 'audit', label: '📋 审计日志' },
            ].map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                style={{
                  ...styles.tab,
                  ...(activeTab === tab.key ? styles.tabActive : {}),
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={styles.content}>
            {activeTab === 'editor' && (
              <ConfigEditor appId={selectedApp.id} API={API} />
            )}
            {activeTab === 'timeline' && (
              <VersionTimeline appId={selectedApp.id} API={API} />
            )}
            {activeTab === 'instances' && (
              <InstanceSimulator appId={selectedApp.id} API={API} />
            )}
            {activeTab === 'audit' && (
              <AuditLogList appId={selectedApp.id} API={API} />
            )}
          </div>
        </>
      )}

      {!selectedApp && apps.length === 0 && (
        <div style={styles.empty}>
          <p>暂无应用，请先创建一个应用</p>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    maxWidth: 1200,
    margin: '0 auto',
    padding: 20,
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    backgroundColor: '#f5f7fa',
    minHeight: '100vh',
  },
  header: {
    textAlign: 'center',
    marginBottom: 24,
    padding: '20px 0',
    background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
    borderRadius: 12,
    color: '#fff',
  },
  title: {
    margin: 0,
    fontSize: 28,
    fontWeight: 700,
  },
  subtitle: {
    margin: '4px 0 0',
    fontSize: 14,
    opacity: 0.85,
  },
  appBar: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
    marginBottom: 16,
    flexWrap: 'wrap',
  },
  appSelector: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  label: {
    fontSize: 14,
    fontWeight: 600,
    color: '#333',
  },
  select: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 14,
    minWidth: 160,
  },
  createForm: {
    display: 'flex',
    gap: 8,
    flex: 1,
  },
  input: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 14,
    minWidth: 120,
  },
  btnPrimary: {
    padding: '8px 16px',
    borderRadius: 6,
    border: 'none',
    backgroundColor: '#667eea',
    color: '#fff',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
  },
  btnDanger: {
    padding: '8px 16px',
    borderRadius: 6,
    border: 'none',
    backgroundColor: '#ef4444',
    color: '#fff',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
  },
  tabs: {
    display: 'flex',
    gap: 0,
    marginBottom: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
    overflow: 'hidden',
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  },
  tab: {
    flex: 1,
    padding: '12px 20px',
    border: 'none',
    backgroundColor: '#fff',
    fontSize: 15,
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'all 0.2s',
    color: '#666',
  },
  tabActive: {
    backgroundColor: '#667eea',
    color: '#fff',
    fontWeight: 600,
  },
  content: {
    minHeight: 400,
  },
  empty: {
    textAlign: 'center',
    padding: 60,
    color: '#999',
    fontSize: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
  },
};
