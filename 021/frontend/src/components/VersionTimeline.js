import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

export default function VersionTimeline({ appId, API }) {
  const [versionInfo, setVersionInfo] = useState(null);
  const [selectedKey, setSelectedKey] = useState('');
  const [isGray, setIsGray] = useState(false);
  const [timeline, setTimeline] = useState([]);
  const [rollbackVersion, setRollbackVersion] = useState('');

  const fetchVersionInfo = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/apps/${appId}/version-info`);
      setVersionInfo(res.data);
      if (res.data.keys.normal.length > 0 && !selectedKey) {
        setSelectedKey(res.data.keys.normal[0].key);
      }
    } catch (err) {
      console.error('Failed to fetch version info:', err);
    }
  }, [appId, API, selectedKey]);

  useEffect(() => {
    fetchVersionInfo();
  }, [fetchVersionInfo]);

  const fetchTimeline = useCallback(async () => {
    if (!selectedKey) return;
    try {
      const res = await axios.get(
        `${API}/apps/${appId}/configs/${encodeURIComponent(selectedKey)}/versions?isGray=${isGray}`
      );
      setTimeline(res.data);
    } catch (err) {
      console.error('Failed to fetch timeline:', err);
    }
  }, [appId, API, selectedKey, isGray]);

  useEffect(() => {
    fetchTimeline();
  }, [fetchTimeline]);

  const handleRollback = async (targetVersion) => {
    try {
      await axios.post(`${API}/apps/${appId}/rollback`, {
        key: selectedKey,
        targetVersion,
        isGray,
      });
      fetchTimeline();
      fetchVersionInfo();
      setRollbackVersion('');
    } catch (err) {
      console.error('Failed to rollback:', err);
    }
  };

  const allKeys = versionInfo
    ? [...versionInfo.keys.normal.map(k => ({ ...k, isGray: false })), ...versionInfo.keys.gray.map(k => ({ ...k, isGray: true }))]
    : [];

  return (
    <div style={styles.wrapper}>
      <div style={styles.controls}>
        <div style={styles.controlGroup}>
          <label style={styles.label}>配置键</label>
          <select
            value={`${selectedKey}|${isGray}`}
            onChange={e => {
              const [key, gray] = e.target.value.split('|');
              setSelectedKey(key);
              setIsGray(gray === 'true');
            }}
            style={styles.select}
          >
            {allKeys.map(k => (
              <option key={`${k.key}-${k.isGray}`} value={`${k.key}|${k.isGray}`}>
                {k.key} {k.isGray ? '(灰度)' : '(正式)'} - v{k.latest_version}
              </option>
            ))}
          </select>
        </div>

        <div style={styles.controlGroup}>
          <label style={styles.label}>手动回滚到版本</label>
          <div style={styles.rollbackRow}>
            <input
              type="number"
              min={1}
              value={rollbackVersion}
              onChange={e => setRollbackVersion(e.target.value)}
              placeholder="输入版本号"
              style={styles.input}
            />
            <button
              onClick={() => rollbackVersion && handleRollback(Number(rollbackVersion))}
              style={styles.btnRollback}
              disabled={!rollbackVersion}
            >
              回滚
            </button>
          </div>
        </div>
      </div>

      <div style={styles.timeline}>
        <h3 style={styles.timelineTitle}>
          {selectedKey} {isGray ? '(灰度)' : '(正式)'} 版本历史
        </h3>
        {timeline.length === 0 && (
          <div style={styles.empty}>暂无版本记录</div>
        )}
        {timeline.map((item, idx) => (
          <div key={item.version} style={styles.timelineItem}>
            <div style={styles.timelineLine}>
              <div style={{
                ...styles.dot,
                backgroundColor: idx === 0 ? '#667eea' : '#cbd5e1',
                boxShadow: idx === 0 ? '0 0 0 4px rgba(102,126,234,0.2)' : 'none',
              }} />
              {idx < timeline.length - 1 && <div style={styles.line} />}
            </div>
            <div style={styles.timelineContent}>
              <div style={styles.timelineHeader}>
                <span style={{
                  ...styles.versionBadge,
                  backgroundColor: idx === 0 ? '#667eea' : '#e2e8f0',
                  color: idx === 0 ? '#fff' : '#64748b',
                }}>
                  v{item.version}
                </span>
                {idx === 0 && <span style={styles.currentBadge}>当前版本</span>}
                <span style={styles.timeText}>
                  {new Date(item.createdAt).toLocaleString('zh-CN')}
                </span>
              </div>
              <div style={styles.timelineValue}>
                <code style={styles.code}>{item.value}</code>
              </div>
              {idx !== 0 && (
                <button
                  onClick={() => handleRollback(item.version)}
                  style={styles.btnSmallRollback}
                >
                  ⏪ 回滚到此版本
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const styles = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    gap: 16,
  },
  controls: {
    display: 'flex',
    gap: 16,
    padding: 16,
    backgroundColor: '#fff',
    borderRadius: 8,
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  },
  controlGroup: {
    flex: 1,
  },
  label: {
    display: 'block',
    fontSize: 13,
    fontWeight: 600,
    color: '#555',
    marginBottom: 6,
  },
  select: {
    width: '100%',
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 14,
  },
  input: {
    padding: '8px 12px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 14,
    width: 100,
  },
  rollbackRow: {
    display: 'flex',
    gap: 8,
  },
  btnRollback: {
    padding: '8px 16px',
    borderRadius: 6,
    border: 'none',
    backgroundColor: '#f59e0b',
    color: '#fff',
    fontSize: 14,
    fontWeight: 600,
    cursor: 'pointer',
  },
  timeline: {
    padding: 20,
    backgroundColor: '#fff',
    borderRadius: 8,
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  },
  timelineTitle: {
    margin: '0 0 16px',
    fontSize: 18,
    fontWeight: 600,
    color: '#333',
  },
  empty: {
    textAlign: 'center',
    padding: 40,
    color: '#999',
  },
  timelineItem: {
    display: 'flex',
    gap: 16,
    minHeight: 80,
  },
  timelineLine: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    width: 20,
    flexShrink: 0,
  },
  dot: {
    width: 16,
    height: 16,
    borderRadius: '50%',
    flexShrink: 0,
    transition: 'all 0.2s',
  },
  line: {
    width: 2,
    flex: 1,
    backgroundColor: '#e2e8f0',
    margin: '4px 0',
  },
  timelineContent: {
    flex: 1,
    paddingBottom: 20,
  },
  timelineHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  versionBadge: {
    padding: '2px 8px',
    borderRadius: 4,
    fontSize: 12,
    fontWeight: 700,
    transition: 'all 0.2s',
  },
  currentBadge: {
    padding: '2px 8px',
    borderRadius: 4,
    backgroundColor: '#dcfce7',
    color: '#166534',
    fontSize: 11,
    fontWeight: 600,
  },
  timeText: {
    fontSize: 12,
    color: '#94a3b8',
  },
  timelineValue: {
    marginBottom: 8,
  },
  code: {
    padding: '6px 10px',
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
    fontSize: 13,
    fontFamily: 'monospace',
    color: '#334155',
    display: 'inline-block',
    maxWidth: '100%',
    wordBreak: 'break-all',
  },
  btnSmallRollback: {
    padding: '4px 10px',
    borderRadius: 4,
    border: '1px solid #f59e0b',
    backgroundColor: '#fffbeb',
    color: '#92400e',
    fontSize: 12,
    cursor: 'pointer',
    fontWeight: 500,
  },
};
