<script>
  import { invoke } from '@tauri-apps/api/core';

  let samples = $state([]);
  let selectedIds = $state([]);
  let loading = $state(false);
  let error = $state('');
  let alignmentResult = $state(null);
  let mutationResult = $state(null);

  let matchScore = $state(2);
  let mismatchScore = $state(-1);
  let gapOpen = $state(-3);
  let gapExtend = $state(-1);

  let viewStart = $state(0);
  const CHUNK_SIZE = 200;
  let visibleQuery = $state('');
  let visibleTarget = $state('');
  let visibleMatch = $state('');

  $effect(() => {
    loadSamplesList();
  });

  $effect(() => {
    if (alignmentResult && !alignmentResult.pairwise_results) {
      updateVisibleChunk();
    }
  });

  function updateVisibleChunk() {
    if (!alignmentResult || alignmentResult.pairwise_results) return;
    const q = alignmentResult.query_alignment;
    const t = alignmentResult.target_alignment;
    const a = alignmentResult.alignment_string;
    const end = Math.min(viewStart + CHUNK_SIZE, q.length);
    visibleQuery = q.substring(viewStart, end);
    visibleTarget = t.substring(viewStart, end);
    visibleMatch = a.substring(viewStart, end);
  }

  function prevChunk() {
    viewStart = Math.max(0, viewStart - CHUNK_SIZE);
    updateVisibleChunk();
  }

  function nextChunk() {
    if (!alignmentResult) return;
    viewStart = Math.min(alignmentResult.query_alignment.length - CHUNK_SIZE, viewStart + CHUNK_SIZE);
    updateVisibleChunk();
  }

  function jumpToStart() {
    viewStart = 0;
    updateVisibleChunk();
  }

  function jumpToEnd() {
    if (!alignmentResult) return;
    viewStart = Math.max(0, alignmentResult.query_alignment.length - CHUNK_SIZE);
    updateVisibleChunk();
  }

  async function loadSamplesList() {
    try {
      samples = await invoke('load_samples');
    } catch (e) {
      error = String(e);
    }
  }

  function getSizeWarning() {
    const selected = samples.filter(s => selectedIds.includes(s.id));
    if (selected.length < 2) return '';
    const maxLen = Math.max(...selected.map(s => s.sequence.length));
    if (maxLen > 100000) return '⚠️ 序列超过10万bp，比对可能需要较长时间';
    if (maxLen > 50000) return '⚡ 序列较大，比对可能需要数秒';
    return '';
  }

  async function runAlignment() {
    if (selectedIds.length < 2) {
      error = '请至少选择2条序列';
      return;
    }

    loading = true;
    error = '';
    alignmentResult = null;
    mutationResult = null;
    viewStart = 0;

    try {
      const selectedSeqs = samples.filter(s => selectedIds.includes(s.id));
      const records = selectedSeqs.map(s => ({
        id: s.name,
        description: '',
        sequence: s.sequence,
        quality: null,
        timestamp: s.timestamp,
      }));

      if (selectedIds.length === 2) {
        const params = { match_score: matchScore, mismatch_score: mismatchScore, gap_open: gapOpen, gap_extend: gapExtend };
        alignmentResult = await invoke('smith_waterman_align', {
          query: records[0],
          target: records[1],
          params,
        });
        mutationResult = await invoke('detect_mutations', { alignment: alignmentResult });
        await invoke('save_alignment_result', { result: alignmentResult, mutations: mutationResult });
      } else {
        const params = { match_score: matchScore, mismatch_score: mismatchScore, gap_open: gapOpen, gap_extend: gapExtend };
        alignmentResult = await invoke('multi_sequence_align', {
          sequences: records,
          params,
        });
        for (const pr of alignmentResult.pairwise_results) {
          const mut = await invoke('detect_mutations', { alignment: pr });
          await invoke('save_alignment_result', { result: pr, mutations: mut });
        }
        mutationResult = null;
      }
    } catch (e) {
      error = typeof e === 'string' ? e : String(e);
    } finally {
      loading = false;
    }
  }

  function toggleSelect(id) {
    if (selectedIds.includes(id)) {
      selectedIds = selectedIds.filter(x => x !== id);
    } else {
      selectedIds = [...selectedIds, id];
    }
  }

  function selectAll() {
    selectedIds = samples.map(s => s.id);
  }

  function clearSelection() {
    selectedIds = [];
  }

  function formatSeq(seq, maxLen) {
    if (seq.length <= maxLen) return seq;
    return seq.substring(0, maxLen / 2) + '...' + seq.substring(seq.length - maxLen / 2);
  }
</script>

<div class="page-header">
  <h2>Smith-Waterman 局部比对</h2>
  <p>选择序列进行双序列或多序列比对</p>
</div>

{#if error}
  <div class="card" style="border-color: var(--danger); background: rgba(239,68,68,0.08);">
    <p style="color: var(--danger); font-size: 13px;">✗ {error}</p>
  </div>
{/if}

{#if getSizeWarning()}
  <div class="card" style="border-color: var(--warning); background: rgba(234,179,8,0.08);">
    <p style="color: var(--warning); font-size: 13px;">{getSizeWarning()}</p>
  </div>
{/if}

<div class="grid-2">
  <div>
    <div class="card">
      <div class="card-header">
        <span class="card-title">选择序列</span>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-sm" onclick={selectAll}>全选</button>
          <button class="btn btn-sm" onclick={clearSelection}>清除</button>
        </div>
      </div>

      {#if samples.length === 0}
        <div class="empty-state">
          <p>暂无样本</p>
          <p style="font-size:12px;margin-top:8px;">请先在"序列导入"页面添加数据</p>
        </div>
      {:else}
        <div style="max-height: 250px; overflow-y: auto;">
          {#each samples as sample}
            <button
              class="card"
              style="margin-bottom:6px;padding:10px;cursor:pointer;width:100%;text-align:left;border:1px solid var(--border);{selectedIds.includes(sample.id) ? 'border-color:var(--accent);background:var(--accent-dim);' : ''}"
              onclick={() => toggleSelect(sample.id)}
            >
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <div>
                  <span style="font-weight:500;font-size:13px;">{sample.name}</span>
                  <span style="font-size:11px;color:var(--text-muted);margin-left:8px;">{sample.sequence.length} bp</span>
                </div>
                {#if selectedIds.includes(sample.id)}
                  <span style="color:var(--accent);">✓</span>
                {/if}
              </div>
              {#if sample.timestamp}
                <span class="tag tag-warning" style="margin-top:4px;">T: {sample.timestamp}</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">比对参数</span>
      </div>
      <div class="grid-2">
        <div class="form-group">
          <label class="form-label" for="match-score">匹配得分</label>
          <input id="match-score" class="form-input" type="number" bind:value={matchScore} />
        </div>
        <div class="form-group">
          <label class="form-label" for="mismatch-score">错配得分</label>
          <input id="mismatch-score" class="form-input" type="number" bind:value={mismatchScore} />
        </div>
        <div class="form-group">
          <label class="form-label" for="gap-open">Gap开放</label>
          <input id="gap-open" class="form-input" type="number" bind:value={gapOpen} />
        </div>
        <div class="form-group">
          <label class="form-label" for="gap-extend">Gap延伸</label>
          <input id="gap-extend" class="form-input" type="number" bind:value={gapExtend} />
        </div>
      </div>
      <button class="btn btn-primary" style="width:100%;" onclick={runAlignment} disabled={loading}>
        {#if loading}<span class="loading-spinner"></span>{/if}
        {#if loading}比对中...{:else}开始比对{/if}
      </button>
    </div>
  </div>

  <div>
    {#if alignmentResult && !alignmentResult.pairwise_results}
      <div class="card">
        <div class="card-header">
          <span class="card-title">比对结果</span>
        </div>

        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-value">{alignmentResult.score}</div>
            <div class="stat-label">比对得分</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">{alignmentResult.identity.toFixed(1)}%</div>
            <div class="stat-label">一致性</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">{alignmentResult.query_alignment.length}</div>
            <div class="stat-label">比对长度</div>
          </div>
          <div class="stat-card">
            <div class="stat-value" style="color:{mutationResult ? 'var(--danger)' : 'var(--success)'}">
              {mutationResult ? mutationResult.mutation_count : 0}
            </div>
            <div class="stat-label">突变位点</div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <span class="card-title">比对详情</span>
          {#if alignmentResult.query_alignment.length > CHUNK_SIZE}
            <span style="font-size:11px;color:var(--text-muted);">
              {viewStart + 1}-{Math.min(viewStart + CHUNK_SIZE, alignmentResult.query_alignment.length)} / {alignmentResult.query_alignment.length}
            </span>
          {/if}
        </div>

        {#if alignmentResult.query_alignment.length > CHUNK_SIZE}
          <div style="display:flex;gap:6px;margin-bottom:12px;align-items:center;">
            <button class="btn btn-sm" onclick={jumpToStart} disabled={viewStart === 0}>⏮ 首</button>
            <button class="btn btn-sm" onclick={prevChunk} disabled={viewStart === 0}>◀ 上一段</button>
            <button class="btn btn-sm" onclick={nextChunk} disabled={viewStart + CHUNK_SIZE >= alignmentResult.query_alignment.length}>下一段 ▶</button>
            <button class="btn btn-sm" onclick={jumpToEnd} disabled={viewStart + CHUNK_SIZE >= alignmentResult.query_alignment.length}>末 ⏭</button>
          </div>
        {/if}

        <div class="alignment-view">
          <div class="alignment-line">
            <span class="seq-label">Query:</span>
            <pre style="margin:0;font-family:monospace;font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-all;">{visibleQuery}</pre>
          </div>
          <div class="alignment-line" style="color:var(--text-muted);">
            <span class="seq-label"></span>
            <pre style="margin:0;font-family:monospace;font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-all;">{visibleMatch}</pre>
          </div>
          <div class="alignment-line">
            <span class="seq-label">Target:</span>
            <pre style="margin:0;font-family:monospace;font-size:12px;line-height:1.6;white-space:pre-wrap;word-break:break-all;">{visibleTarget}</pre>
          </div>
        </div>
      </div>
    {:else if alignmentResult && alignmentResult.pairwise_results}
      <div class="card">
        <div class="card-header">
          <span class="card-title">多序列比对结果</span>
          <span class="tag tag-info">{alignmentResult.pairwise_results.length} 对</span>
        </div>
        <div class="table-container">
          <table>
            <thead>
              <tr>
                <th>Query</th>
                <th>Target</th>
                <th>得分</th>
                <th>一致性</th>
              </tr>
            </thead>
            <tbody>
              {#each alignmentResult.pairwise_results as pr}
                <tr>
                  <td>{pr.query_id}</td>
                  <td>{pr.target_id}</td>
                  <td>{pr.score}</td>
                  <td>{pr.identity.toFixed(1)}%</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>

      {#if alignmentResult.distance_matrix}
        <div class="card">
          <div class="card-header">
            <span class="card-title">距离矩阵</span>
          </div>
          <div class="table-container">
            <table>
              <thead>
                <tr>
                  <th></th>
                  {#each alignmentResult.sequence_ids as id}
                    <th>{id.substring(0, 10)}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each alignmentResult.distance_matrix as row, i}
                  <tr>
                    <td style="font-weight:600;">{alignmentResult.sequence_ids[i].substring(0, 10)}</td>
                    {#each row as val, j}
                      <td style="background:rgba(99,102,241,{0.1 + val / 100 * 0.9});">
                        {val.toFixed(1)}
                      </td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </div>
      {/if}
    {:else}
      <div class="card">
        <div class="empty-state">
          <p>选择序列并点击比对</p>
          <p style="font-size:12px;margin-top:8px;">支持双序列和多序列Smith-Waterman比对</p>
        </div>
      </div>
    {/if}
  </div>
</div>
