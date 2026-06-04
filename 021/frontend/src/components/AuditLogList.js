import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';

const OPERATION_LABELS = {
  config_create: { label: '创建配置', color: '#10b981' },
  config_update: { label: '修改配置', color: '#3b82f6' },
  config_rollback: { label: '配置回滚', color: '#f59e0b' },
  gray_rule_update: { label: '灰度规则更新', color: '#8b5cf6' },
  gray_rule_toggle: { label: '灰度开关切换', color: '#ec4899' },
  app_create: { label: '创建应用', color: '#14b8a6' },
  app_delete: { label: '删除应用', color: '#ef4444' },
};

export default function AuditLogList({ appId, API }) {
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [operationTypes, setOperationTypes] = useState([]);
  const [filterOperation, setFilterOperation] = useState('');
  const [limit, setLimit] = useState(50);
  const [offset, setOffset] = useState(0);

  const fetchLogs = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/apps/${appId}/audit-logs`, {
        params: {
          operation: filterOperation || undefined,
          limit,
          offset,
        },
      });
      setLogs(res.data.logs);
      setTotal(res.data.total);
      setOperationTypes(res.data.operationTypes);
    } catch (err) {
      console.error('Failed to fetch audit logs:', err);
    }
  }, [appId, API, filterOperation, limit, offset]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const formatValue = (val) => {
    if (!val) return '-';
    if (val.length > 100) return val.substring(0, 100) + '...';
    return val;
  };

  const parseDetails = (details) => {
    if (!details) return null;
    try {
      return JSON.parse(details);
    } catch {
      return details;
    }
  };

  return (
    <div style={styles.wrapper}>
      <div style={styles.controls}>
        <div style={styles.filterGroup}>
          <label style={styles.label}>操作类型筛选</label>
          <select
            value={filterOperation}
            onChange={e => { setFilterOperation(e.target.value); setOffset(0); }}
            style={styles.select}
          >
            <option value="">全部类型</option>
            {operationTypes.map(op => (
              <option key={op} value={op}>
                {OPERATION_LABELS[op]?.label || op}
              </option>
            ))}
          </select>
        </div>
        <div style={styles.filterGroup}>
          <label style={styles.label}>每页显示</label>
          <select
            value={limit}
            onChange={e => { setLimit(Number(e.target.value)); setOffset(0); }}
            style={styles.select}
          >
            <option value={20}>20条</option>
            <option value={50}>50条</option>
            <option value={100}>100条</option>
          </select>
        </div>
        <button onClick={fetchLogs} style={styles.btnRefresh}>
          🔄 刷新
        </button>
        <span style={styles.totalText}>共 {total} 条记录</span>
      </div>

      <div style={styles.logList}>
        {logs.length === 0 && (
          <div style={styles.empty}>暂无审计日志</div>
        )}
        {logs.map(log => (
          <div key={log.id} style={styles.logItem}>
            <div style={styles.logHeader}>
              <span style={{
                ...styles.opBadge,
                backgroundColor: OPERATION_LABELS[log.operation]?.color || '#6b7280',
              }}>
                {OPERATION_LABELS[log.operation]?.label || log.operation}
              </span>
              <span style={styles.timeText}>
                {new Date(log.created_at).toLocaleString('zh-CN')}
              </span>
            </div>
            <div style={styles.logMeta}>
              <span style={styles.metaItem}>👤 {log.operator}</span>
              {log.config_key && (
                <span style={styles.metaItem}>🔑 {log.config_key}</span>
              )}
              {log.version && (
                <span style={styles.metaItem}>📌 v{log.version}</span>
              )}
              {log.is_gray === 1 && (
                <span style={styles.metaItemGray}>🟣 灰度</span>
              )}
            </div>
            {(log.old_value || log.new_value) && (
              <div style={styles.valueRow}>
                {log.old_value && (
                  <div style={styles.valueCol}>
                    <span style={styles.valueLabel}>旧值:</span>
                    <code style={styles.oldValue}>{formatValue(log.old_value)}</code>
                  </div>
                )}
                {log.new_value && (
                  <div style={styles.valueCol}>
                    <span style={styles.valueLabel}>新值:</span>
                    <code style={styles.newValue}>{formatValue(log.new_value)}</code>
                  </div>
                )}
              </div>
            )}
            {log.details && (
              <div style={styles.detailsRow}>
                <span style={styles.detailsLabel}>详情:</span>
                <pre style={styles.details}>
                  {JSON.stringify(parseDetails(log.details), null, 2)}
                </pre>
              </div>
            )}
          </div>
        ))}
      </div>

      {total > limit && (
        <div style={styles.pagination}>
          <button
            onClick={() => setOffset(Math.max(0, offset - limit))}
            disabled={offset === 0}
            style={styles.btnPage}
          >
            上一页
          </button>
          <span style={styles.pageInfo}>
            {offset + 1} - {Math.min(offset + limit, total)} / {total}
          </span>
          <button
            onClick={() => setOffset(offset + limit)}
            disabled={offset + limit >= total}
            style={styles.btnPage}
          >
            下一页
          </button>
        </div>
      )}
    </div>
  );
}

const styles = {
  wrapper: {
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 20,
    boxShadow: '0 1px 3px rgba(0,0,0,0.1)',
  },
  controls: {
    display: 'flex',
    alignItems: 'center',
    gap: 16,
    marginBottom: 16,
    flexWrap: 'wrap',
  },
  filterGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: 500,
    color: '#555',
  },
  select: {
    padding: '6px 10px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    fontSize: 13,
  },
  btnRefresh: {
    padding: '6px 14px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    backgroundColor: '#f9fafb',
    fontSize: 13,
    cursor: 'pointer',
  },
  totalText: {
    fontSize: 13,
    color: '#666',
    marginLeft: 'auto',
  },
  logList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    maxHeight: 600,
    overflowY: 'auto',
  },
  empty: {
    textAlign: 'center',
    padding: 40,
    color: '#999',
  },
  logItem: {
    padding: 12,
    border: '1px solid #e5e7eb',
    borderRadius: 6,
    backgroundColor: '#fafbfc',
  },
  logHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    marginBottom: 6,
  },
  opBadge: {
    padding: '2px 8px',
    borderRadius: 4,
    color: '#fff',
    fontSize: 12,
    fontWeight: 600,
  },
  timeText: {
    fontSize: 12,
    color: '#94a3b8',
  },
  logMeta: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  metaItem: {
    fontSize: 12,
    color: '#64748b',
  },
  metaItemGray: {
    fontSize: 11,
    padding: '1px 6px',
    borderRadius: 4,
    backgroundColor: '#f3e8ff',
    color: '#7c3aed',
  },
  valueRow: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 12,
  },
  valueCol: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 6,
  },
  valueLabel: {
    fontSize: 12,
    color: '#94a3b8',
    flexShrink: 0,
  },
  oldValue: {
    fontSize: 12,
    padding: '2px 6px',
    backgroundColor: '#fee2e2',
    color: '#b91c1c',
    borderRadius: 4,
    wordBreak: 'break-all',
  },
  newValue: {
    fontSize: 12,
    padding: '2px 6px',
    backgroundColor: '#dcfce7',
    color: '#15803d',
    borderRadius: 4,
    wordBreak: 'break-all',
  },
  detailsRow: {
    marginTop: 8,
    paddingTop: 8,
    borderTop: '1px dashed #e5e7eb',
  },
  detailsLabel: {
    fontSize: 12,
    color: '#94a3b8',
    display: 'block',
    marginBottom: 4,
  },
  details: {
    margin: 0,
    padding: 8,
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
    fontSize: 11,
    color: '#475569',
    overflowX: 'auto',
  },
  pagination: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    marginTop: 16,
    paddingTop: 16,
    borderTop: '1px solid #e5e7eb',
  },
  btnPage: {
    padding: '6px 14px',
    borderRadius: 6,
    border: '1px solid #d0d5dd',
    backgroundColor: '#fff',
    fontSize: 13,
    cursor: 'pointer',
  },
  pageInfo: {
    fontSize: 13,
    color: '#666',
  },
};
