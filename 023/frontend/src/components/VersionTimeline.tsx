import { useState, useEffect, useCallback, useRef } from 'react';
import { TimelineEntry, ShaderVersion, VersionDiff, DiffLine } from '../types';
import { api } from '../api';
import { DiffViewer } from './DiffViewer';

interface VersionTimelineProps {
  shaderId: string;
  branchId: string;
  branchName: string;
  onVersionSelect: (version: ShaderVersion) => void;
  onClose: () => void;
}

export const VersionTimeline = ({
  shaderId,
  branchId,
  branchName,
  onVersionSelect,
  onClose
}: VersionTimelineProps) => {
  const [timeline, setTimeline] = useState<TimelineEntry[]>([]);
  const [versions, setVersions] = useState<Map<string, ShaderVersion>>(new Map());
  const [diffs, setDiffs] = useState<Map<string, VersionDiff>>(new Map());
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [playSpeed, setPlaySpeed] = useState(1500);
  const [loading, setLoading] = useState(true);
  const [diffViewStep, setDiffViewStep] = useState<number | null>(null);
  const playIntervalRef = useRef<NodeJS.Timeout>();

  useEffect(() => {
    loadTimeline();
    return () => {
      if (playIntervalRef.current) clearInterval(playIntervalRef.current);
    };
  }, [shaderId, branchId]);

  const loadTimeline = async () => {
    try {
      setLoading(true);
      const entries = await api.getBranchTimeline(shaderId, branchId);
      setTimeline(entries);

      const versionMap = new Map<string, ShaderVersion>();
      for (const entry of entries) {
        try {
          const version = await api.getVersion(shaderId, entry.id);
          versionMap.set(entry.id, version);
        } catch {}
      }
      setVersions(versionMap);

      const diffMap = new Map<string, VersionDiff>();
      for (let i = 1; i < entries.length; i++) {
        try {
          const diff = await api.getVersionDiff(shaderId, entries[i - 1].id, entries[i].id);
          diffMap.set(`${entries[i - 1].id}-${entries[i].id}`, diff);
        } catch {}
      }
      setDiffs(diffMap);
      setCurrentStep(entries.length - 1);
    } catch (error) {
      console.error('Failed to load timeline:', error);
    } finally {
      setLoading(false);
    }
  };

  const play = useCallback(() => {
    setIsPlaying(true);
    let step = 0;
    setCurrentStep(0);

    if (playIntervalRef.current) clearInterval(playIntervalRef.current);

    playIntervalRef.current = setInterval(() => {
      step++;
      if (step >= timeline.length) {
        clearInterval(playIntervalRef.current!);
        setIsPlaying(false);
        return;
      }
      setCurrentStep(step);
    }, playSpeed);
  }, [timeline, playSpeed]);

  const pause = useCallback(() => {
    if (playIntervalRef.current) clearInterval(playIntervalRef.current);
    setIsPlaying(false);
  }, []);

  const stepForward = useCallback(() => {
    if (currentStep < timeline.length - 1) {
      setCurrentStep(s => s + 1);
    }
  }, [currentStep, timeline]);

  const stepBackward = useCallback(() => {
    if (currentStep > 0) {
      setCurrentStep(s => s - 1);
    }
  }, [currentStep]);

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  };

  const currentVersion = timeline[currentStep]
    ? versions.get(timeline[currentStep].id)
    : null;

  const currentDiff = currentStep > 0 && timeline[currentStep]
    ? diffs.get(`${timeline[currentStep - 1].id}-${timeline[currentStep].id}`)
    : null;

  const previewDiff = diffViewStep !== null && diffViewStep > 0 && timeline[diffViewStep]
    ? diffs.get(`${timeline[diffViewStep - 1].id}-${timeline[diffViewStep].id}`)
    : null;

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      background: 'rgba(0,0,0,0.7)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 1000,
      fontFamily: 'system-ui, sans-serif'
    }}>
      <div style={{
        width: '90%',
        maxWidth: '1000px',
        maxHeight: '85vh',
        background: '#1e1e2e',
        borderRadius: '12px',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxShadow: '0 20px 60px rgba(0,0,0,0.5)'
      }}>
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '16px 20px',
          borderBottom: '1px solid #313244'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '16px' }}>🎬</span>
            <span style={{ color: '#cdd6f4', fontSize: '16px', fontWeight: 700 }}>
              版本时间轴 — {branchName}
            </span>
            <span style={{ color: '#6c7086', fontSize: '12px' }}>
              {timeline.length} 个版本
            </span>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              color: '#6c7086',
              fontSize: '20px',
              cursor: 'pointer',
              padding: '4px 8px',
              lineHeight: 1
            }}
          >
            ✕
          </button>
        </div>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '12px 20px',
          borderBottom: '1px solid #313244',
          background: '#181825'
        }}>
          <button
            onClick={stepBackward}
            disabled={currentStep <= 0 || isPlaying}
            style={{
              padding: '6px 12px',
              background: currentStep <= 0 || isPlaying ? '#313244' : '#45475a',
              color: currentStep <= 0 || isPlaying ? '#6c7086' : '#cdd6f4',
              border: 'none',
              borderRadius: '6px',
              cursor: currentStep <= 0 || isPlaying ? 'not-allowed' : 'pointer',
              fontSize: '12px',
              fontWeight: 600
            }}
          >
            ◀ 上一步
          </button>

          {isPlaying ? (
            <button
              onClick={pause}
              style={{
                padding: '6px 16px',
                background: '#f38ba8',
                color: '#1e1e2e',
                border: 'none',
                borderRadius: '6px',
                cursor: 'pointer',
                fontSize: '12px',
                fontWeight: 600
              }}
            >
              ⏸ 暂停
            </button>
          ) : (
            <button
              onClick={play}
              disabled={timeline.length < 2}
              style={{
                padding: '6px 16px',
                background: timeline.length < 2 ? '#313244' : '#a6e3a1',
                color: timeline.length < 2 ? '#6c7086' : '#1e1e2e',
                border: 'none',
                borderRadius: '6px',
                cursor: timeline.length < 2 ? 'not-allowed' : 'pointer',
                fontSize: '12px',
                fontWeight: 600
              }}
            >
              ▶ 播放
            </button>
          )}

          <button
            onClick={stepForward}
            disabled={currentStep >= timeline.length - 1 || isPlaying}
            style={{
              padding: '6px 12px',
              background: currentStep >= timeline.length - 1 || isPlaying ? '#313244' : '#45475a',
              color: currentStep >= timeline.length - 1 || isPlaying ? '#6c7086' : '#cdd6f4',
              border: 'none',
              borderRadius: '6px',
              cursor: currentStep >= timeline.length - 1 || isPlaying ? 'not-allowed' : 'pointer',
              fontSize: '12px',
              fontWeight: 600
            }}
          >
            下一步 ▶
          </button>

          <div style={{ margin: '0 8px', width: '1px', height: '20px', background: '#313244' }} />

          <span style={{ color: '#6c7086', fontSize: '11px' }}>速度:</span>
          {[2000, 1500, 800].map(speed => (
            <button
              key={speed}
              onClick={() => setPlaySpeed(speed)}
              style={{
                padding: '4px 8px',
                background: playSpeed === speed ? '#89b4fa' : '#313244',
                color: playSpeed === speed ? '#1e1e2e' : '#6c7086',
                border: 'none',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '10px',
                fontWeight: 600
              }}
            >
              {speed === 2000 ? '慢' : speed === 1500 ? '中' : '快'}
            </button>
          ))}

          <div style={{ flex: 1 }} />

          <span style={{ color: '#cdd6f4', fontSize: '12px', fontWeight: 600 }}>
            {currentStep + 1} / {timeline.length}
          </span>
        </div>

        <div style={{
          display: 'flex',
          gap: '0',
          flex: 1,
          minHeight: 0,
          overflow: 'hidden'
        }}>
          <div style={{
            width: '260px',
            borderRight: '1px solid #313244',
            overflowY: 'auto',
            padding: '8px'
          }}>
            {loading ? (
              <div style={{ textAlign: 'center', color: '#6c7086', padding: '20px', fontSize: '12px' }}>
                加载中...
              </div>
            ) : (
              timeline.map((entry, index) => (
                <div
                  key={entry.id}
                  onClick={() => { setCurrentStep(index); if (isPlaying) pause(); }}
                  onMouseEnter={() => setDiffViewStep(index)}
                  onMouseLeave={() => setDiffViewStep(null)}
                  style={{
                    padding: '10px 12px',
                    marginBottom: '4px',
                    background: index === currentStep ? 'rgba(137, 180, 250, 0.15)' : 'transparent',
                    border: index === currentStep ? '1px solid #89b4fa' : '1px solid transparent',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    transition: 'all 0.15s'
                  }}
                >
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}>
                    <div style={{
                      width: '10px',
                      height: '10px',
                      borderRadius: '50%',
                      background: index === currentStep ? '#89b4fa' : index < currentStep ? '#a6e3a1' : '#45475a',
                      flexShrink: 0
                    }} />
                    <span style={{
                      color: index === currentStep ? '#89b4fa' : '#cdd6f4',
                      fontSize: '12px',
                      fontWeight: index === currentStep ? 600 : 400
                    }}>
                      {entry.version_name}
                    </span>
                  </div>
                  <div style={{
                    fontSize: '10px',
                    color: '#6c7086',
                    marginTop: '4px',
                    paddingLeft: '16px'
                  }}>
                    {formatDate(entry.created_at)}
                  </div>
                </div>
              ))
            )}
          </div>

          <div style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}>
            {currentVersion ? (
              <>
                <div style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid #313244',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center'
                }}>
                  <span style={{ color: '#cdd6f4', fontSize: '13px', fontWeight: 600 }}>
                    {timeline[currentStep].version_name}
                  </span>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      onClick={() => onVersionSelect(currentVersion)}
                      style={{
                        padding: '4px 10px',
                        background: '#89b4fa',
                        color: '#1e1e2e',
                        border: 'none',
                        borderRadius: '4px',
                        cursor: 'pointer',
                        fontSize: '11px',
                        fontWeight: 600
                      }}
                    >
                      恢复到此版本
                    </button>
                  </div>
                </div>

                <div style={{
                  flex: 1,
                  display: 'flex',
                  gap: '8px',
                  padding: '8px',
                  overflowY: 'auto'
                }}>
                  {(previewDiff || currentDiff) ? (
                    <>
                      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <DiffViewer
                          diff={(previewDiff || currentDiff)!.vertex_diff}
                          title="顶点着色器 Diff"
                          stats={{
                            additions: (previewDiff || currentDiff)!.stats.vertex_additions,
                            deletions: (previewDiff || currentDiff)!.stats.vertex_deletions
                          }}
                        />
                        <DiffViewer
                          diff={(previewDiff || currentDiff)!.fragment_diff}
                          title="片元着色器 Diff"
                          stats={{
                            additions: (previewDiff || currentDiff)!.stats.fragment_additions,
                            deletions: (previewDiff || currentDiff)!.stats.fragment_deletions
                          }}
                        />
                      </div>
                    </>
                  ) : (
                    <div style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#6c7086',
                      fontSize: '13px'
                    }}>
                      {currentStep === 0 ? '初始版本（无前序版本对比）' : '加载差异中...'}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#6c7086',
                fontSize: '13px'
              }}>
                {loading ? '加载版本数据...' : '暂无版本'}
              </div>
            )}
          </div>
        </div>

        <div style={{
          padding: '10px 20px',
          borderTop: '1px solid #313244',
          background: '#181825',
          display: 'flex',
          alignItems: 'center',
          gap: '8px'
        }}>
          <input
            type="range"
            min={0}
            max={Math.max(timeline.length - 1, 0)}
            value={currentStep}
            onChange={(e) => { setCurrentStep(Number(e.target.value)); if (isPlaying) pause(); }}
            style={{ flex: 1, cursor: 'pointer' }}
          />
          <span style={{ color: '#6c7086', fontSize: '11px', minWidth: '60px', textAlign: 'right' }}>
            {currentStep + 1}/{timeline.length}
          </span>
        </div>
      </div>
    </div>
  );
};
