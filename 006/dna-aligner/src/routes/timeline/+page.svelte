<script>
  import { invoke } from '@tauri-apps/api/core';

  let samples = $state([]);
  let loading = $state(false);
  let error = $state('');
  let timelineData = $state(null);
  let referenceSampleId = $state(null);

  $effect(() => {
    loadSamplesList();
  });

  async function loadSamplesList() {
    try {
      samples = await invoke('load_samples');
    } catch (e) {
      error = String(e);
    }
  }

  async function trackTimeline() {
    const withTimestamp = samples.filter(s => s.timestamp);
    if (withTimestamp.length < 2) {
      error = '时间轴追踪需要至少2条带有时间戳的样本';
      return;
    }

    loading = true;
    error = '';
    timelineData = null;

    try {
      const refSample = referenceSampleId
        ? samples.find(s => s.id === referenceSampleId)
        : withTimestamp[0];

      const refRecord = {
        id: refSample.name,
        description: '',
        sequence: refSample.sequence,
        quality: null,
        timestamp: refSample.timestamp,
      };

      const otherSamples = withTimestamp.filter(s => s.id !== refSample.id);
      const alignments = [];
      const timestamps = [];

      for (const sample of otherSamples) {
        const record = {
          id: sample.name,
          description: '',
          sequence: sample.sequence,
          quality: null,
          timestamp: sample.timestamp,
        };

        const alignment = await invoke('smith_waterman_align', {
          query: record,
          target: refRecord,
          params: null,
        });

        alignments.push(alignment);
        timestamps.push(sample.timestamp);
      }

      timelineData = await invoke('track_mutations_over_time', {
        alignments,
        timestamps,
      });
    } catch (e) {
      error = typeof e === 'string' ? e : String(e);
    } finally {
      loading = false;
    }
  }

  function selectReference(id) {
    referenceSampleId = id;
  }
</script>

<div class="page-header">
  <h2>时间轴突变追踪</h2>
  <p>追踪不同时间点样本中的突变累积与演化</p>
</div>

{#if error}
  <div class="card" style="border-color: var(--danger); background: rgba(239,68,68,0.08);">
    <p style="color: var(--danger); font-size: 13px;">✗ {error}</p>
  </div>
{/if}

<div class="grid-2">
  <div>
    <div class="card">
      <div class="card-header">
        <span class="card-title">参考序列</span>
      </div>
      <p style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">选择参考序列，其他样本将与之比对</p>
      <div style="max-height: 200px; overflow-y: auto;">
        {#each samples.filter(s => s.timestamp) as sample}
          <button
            class="card"
            style="margin-bottom:6px;padding:10px;cursor:pointer;width:100%;text-align:left;border:1px solid var(--border);{referenceSampleId === sample.id ? 'border-color:var(--accent);background:var(--accent-dim);' : ''}"
            onclick={() => selectReference(sample.id)}
          >
            <div style="display:flex;justify-content:space-between;">
              <span style="font-weight:500;font-size:13px;">{sample.name}</span>
              <span class="tag tag-warning">T: {sample.timestamp}</span>
            </div>
          </button>
        {/each}
      </div>
    </div>

    <div class="card">
      <p style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">
        带时间戳样本: {samples.filter(s => s.timestamp).length} 条
      </p>
      <button class="btn btn-primary" style="width:100%;" onclick={trackTimeline} disabled={loading}>
        {#if loading}<span class="loading-spinner"></span>{/if}
        开始追踪
      </button>
    </div>
  </div>

  <div>
    {#if timelineData}
      <div class="card">
        <div class="card-header">
          <span class="card-title">突变累积趋势</span>
        </div>
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-value">{timelineData.length}</div>
            <div class="stat-label">时间点</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color:var(--danger);">
              {timelineData.length > 0 ? timelineData[timelineData.length - 1].cumulative_count : 0}
            </div>
            <div class="stat-label">累积突变</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">
              {timelineData.length > 0 ? timelineData[timelineData.length - 1].mutation_rate.toFixed(2) : 0}%
            </div>
            <div class="stat-label">最新突变率</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <span class="card-title">突变时间轴</span>
        </div>
        <div class="timeline-container">
          <div class="timeline-line"></div>
          {#each timelineData as item, i}
            <div class="timeline-item">
              <div class="timeline-dot" style="background:{i === timelineData.length - 1 ? 'var(--danger)' : 'var(--accent)'};"></div>
              <div class="timeline-time">{item.timestamp}</div>
              <div class="timeline-content">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                  <span style="font-weight:600;font-size:13px;">{item.sample_id}</span>
                  <div style="display:flex;gap:6px;">
                    <span class="tag tag-danger">{item.mutations.length} 新突变</span>
                    <span class="tag tag-warning">累积: {item.cumulative_count}</span>
                  </div>
                </div>
                <div style="margin-bottom:8px;">
                  <div class="progress-bar">
                    <div class="progress-fill" style="width:{Math.min(item.mutation_rate, 100)}%;background:{item.mutation_rate > 10 ? 'var(--danger)' : item.mutation_rate > 5 ? 'var(--warning)' : 'var(--success)'};"></div>
                  </div>
                  <span style="font-size:11px;color:var(--text-muted);">突变率: {item.mutation_rate.toFixed(2)}%</span>
                </div>
                {#if item.mutations.length > 0}
                  <div style="display:flex;flex-wrap:wrap;gap:4px;">
                    {#each item.mutations.slice(0, 10) as mut}
                      <span class="mutation-badge {mut.mutation_type}">
                        {mut.ref_base}→{mut.alt_base} @{mut.position}
                      </span>
                    {/each}
                    {#if item.mutations.length > 10}
                      <span class="tag tag-info">+{item.mutations.length - 10} more</span>
                    {/if}
                  </div>
                {:else}
                  <span style="font-size:12px;color:var(--success);">无新突变</span>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {:else}
      <div class="card">
        <div class="empty-state">
          <p>选择参考序列并追踪突变</p>
          <p style="font-size:12px;margin-top:8px;">需要样本中包含时间戳信息（如 ID 中的 T2024-01-15）</p>
        </div>
      </div>
    {/if}
  </div>
</div>
