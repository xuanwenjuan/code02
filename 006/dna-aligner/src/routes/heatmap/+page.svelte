<script>
  import { invoke } from '@tauri-apps/api/core';

  let samples = $state([]);
  let selectedIds = $state([]);
  let loading = $state(false);
  let error = $state('');
  let heatmapData = $state(null);
  let canvasEl = $state(undefined);
  let cellSize = $state(6);
  let showValues = $state(false);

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

  async function generateHeatmap() {
    if (selectedIds.length !== 2) {
      error = '热图可视化需要选择2条序列';
      return;
    }

    loading = true;
    error = '';
    heatmapData = null;

    try {
      const selectedSeqs = samples.filter(s => selectedIds.includes(s.id));
      const records = selectedSeqs.map(s => ({
        id: s.name,
        description: '',
        sequence: s.sequence,
        quality: null,
        timestamp: s.timestamp,
      }));

      const result = await invoke('smith_waterman_align', {
        query: records[0],
        target: records[1],
        params: null,
      });

      heatmapData = result;
    } catch (e) {
      error = typeof e === 'string' ? e : String(e);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    if (heatmapData && canvasEl) {
      drawHeatmap();
    }
  });

  function drawHeatmap() {
    if (!heatmapData || !canvasEl) return;

    const matrix = heatmapData.matrix_heatmap;
    const rows = matrix.length;
    const cols = matrix[0].length;

    const maxVal = Math.max(...matrix.flat(), 1);

    canvasEl.width = cols * cellSize;
    canvasEl.height = rows * cellSize;

    const ctx = canvasEl.getContext('2d');
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);

    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const val = matrix[i][j];
        const intensity = maxVal > 0 ? val / maxVal : 0;

        const r = Math.round(15 + intensity * 84);
        const g = Math.round(17 + intensity * 85);
        const b = Math.round(23 + intensity * 228);

        ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
        ctx.fillRect(j * cellSize, i * cellSize, cellSize - (cellSize > 4 ? 1 : 0), cellSize - (cellSize > 4 ? 1 : 0));
      }
    }
  }

  function toggleSelect(id) {
    if (selectedIds.includes(id)) {
      selectedIds = selectedIds.filter(x => x !== id);
    } else {
      selectedIds = [...selectedIds, id];
    }
  }

  function zoomIn() {
    cellSize = Math.min(cellSize + 2, 20);
    drawHeatmap();
  }

  function zoomOut() {
    cellSize = Math.max(cellSize - 2, 2);
    drawHeatmap();
  }
</script>

<div class="page-header">
  <h2>比对矩阵热图</h2>
  <p>Smith-Waterman比对得分矩阵可视化</p>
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
        <span class="card-title">选择序列对</span>
      </div>
      {#if samples.length < 2}
        <div class="empty-state">
          <p>至少需要2条序列</p>
        </div>
      {:else}
        <div style="max-height: 300px; overflow-y: auto;">
          {#each samples as sample}
            <button
              class="card"
              style="margin-bottom:6px;padding:10px;cursor:pointer;width:100%;text-align:left;border:1px solid var(--border);{selectedIds.includes(sample.id) ? 'border-color:var(--accent);background:var(--accent-dim);' : ''}"
              onclick={() => toggleSelect(sample.id)}
            >
              <span style="font-weight:500;font-size:13px;">{sample.name}</span>
              <span style="font-size:11px;color:var(--text-muted);margin-left:8px;">{sample.sequence.length} bp</span>
              {#if selectedIds.includes(sample.id)}
                <span style="color:var(--accent);margin-left:8px;">✓</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <div class="card">
      <div style="display:flex;gap:8px;align-items:center;">
        <button class="btn btn-primary" onclick={generateHeatmap} disabled={loading}>
          {#if loading}<span class="loading-spinner"></span>{/if}
          生成热图
        </button>
        {#if heatmapData}
          <button class="btn btn-sm" onclick={zoomIn}>放大</button>
          <button class="btn btn-sm" onclick={zoomOut}>缩小</button>
          <span style="font-size:11px;color:var(--text-muted);">单元格: {cellSize}px</span>
        {/if}
      </div>
    </div>
  </div>

  <div class="card">
    <div class="card-header">
      <span class="card-title">得分矩阵热图</span>
      {#if heatmapData}
        <span class="tag tag-info">{heatmapData.query_id} vs {heatmapData.target_id}</span>
      {/if}
    </div>

    {#if heatmapData}
      <div class="stats-grid" style="grid-template-columns: repeat(3, 1fr);">
        <div class="stat-card">
          <div class="stat-value">{heatmapData.score}</div>
          <div class="stat-label">最高得分</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">{heatmapData.identity.toFixed(1)}%</div>
          <div class="stat-label">一致性</div>
        </div>
        <div class="stat-card">
          <div class="stat-value">{heatmapData.matrix_heatmap.length}×{heatmapData.matrix_heatmap[0]?.length || 0}</div>
          <div class="stat-label">矩阵尺寸</div>
        </div>
      </div>

      <div class="heatmap-container" style="max-height: 500px; overflow: auto;">
        <canvas bind:this={canvasEl} class="heatmap-canvas"></canvas>
      </div>

      <div style="margin-top:12px;display:flex;align-items:center;gap:12px;font-size:11px;color:var(--text-muted);">
        <span>低分</span>
        <div style="flex:1;height:8px;border-radius:4px;background:linear-gradient(to right, rgb(15,17,23), rgb(99,102,241));"></div>
        <span>高分</span>
      </div>
    {:else}
      <div class="empty-state">
        <p>选择两条序列生成比对热图</p>
      </div>
    {/if}
  </div>
</div>
