<script>
  import { invoke } from '@tauri-apps/api/core';

  let samples = $state([]);
  let selectedIds = $state([]);
  let loading = $state(false);
  let error = $state('');
  let mutationResult = $state(null);
  let filterType = $state('all');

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

  async function detectMutations() {
    if (selectedIds.length !== 2) {
      error = '突变检测需要选择2条序列';
      return;
    }

    loading = true;
    error = '';
    mutationResult = null;

    try {
      const selectedSeqs = samples.filter(s => selectedIds.includes(s.id));
      const records = selectedSeqs.map(s => ({
        id: s.name,
        description: '',
        sequence: s.sequence,
        quality: null,
        timestamp: s.timestamp,
      }));

      const alignment = await invoke('smith_waterman_align', {
        query: records[0],
        target: records[1],
        params: null,
      });

      mutationResult = await invoke('detect_mutations', { alignment });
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

  function getFilteredMutations() {
    if (!mutationResult) return [];
    if (filterType === 'all') return mutationResult.mutations;
    return mutationResult.mutations.filter(m => m.mutation_type === filterType);
  }

  function getMutationTypeTag(type) {
    const map = {
      transition: 'tag-warning',
      transversion: 'tag-danger',
      insertion: 'tag-info',
      deletion: 'tag-info',
      substitution: 'tag-warning',
    };
    return map[type] || 'tag-info';
  }

  function getMutationBadgeClass(type) {
    return type;
  }
</script>

<div class="page-header">
  <h2>突变位点检测</h2>
  <p>自动检测并标注序列比对中的突变位点</p>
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
        <span class="card-title">选择比对序列</span>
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
              {#if selectedIds.includes(sample.id)}
                <span style="color:var(--accent);margin-left:8px;">✓</span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </div>

    <button class="btn btn-primary" style="width:100%;" onclick={detectMutations} disabled={loading}>
      {#if loading}<span class="loading-spinner"></span>{/if}
      检测突变
    </button>
  </div>

  <div>
    {#if mutationResult}
      <div class="card">
        <div class="card-header">
          <span class="card-title">突变概览</span>
          <span class="tag tag-danger">{mutationResult.mutation_count} 个突变</span>
        </div>

        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-value" style="color:var(--danger);">{mutationResult.mutation_count}</div>
            <div class="stat-label">突变总数</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">{mutationResult.mutation_rate.toFixed(2)}%</div>
            <div class="stat-label">突变率</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">{mutationResult.alignment_length}</div>
            <div class="stat-label">比对长度</div>
          </div>
          <div class="stat-card">
            <div class="stat-value">
              {mutationResult.mutations.filter(m => m.mutation_type === 'transition').length}
            </div>
            <div class="stat-label">转换</div>
          </div>
        </div>

        <div style="margin-bottom:12px;display:flex;gap:6px;flex-wrap:wrap;">
          <button class={"btn btn-sm" + (filterType === 'all' ? " btn-primary" : "")} onclick={() => filterType = 'all'}>全部</button>
          <button class={"btn btn-sm" + (filterType === 'transition' ? " btn-primary" : "")} onclick={() => filterType = 'transition'}>转换</button>
          <button class={"btn btn-sm" + (filterType === 'transversion' ? " btn-primary" : "")} onclick={() => filterType = 'transversion'}>颠换</button>
          <button class={"btn btn-sm" + (filterType === 'insertion' ? " btn-primary" : "")} onclick={() => filterType = 'insertion'}>插入</button>
          <button class={"btn btn-sm" + (filterType === 'deletion' ? " btn-primary" : "")} onclick={() => filterType = 'deletion'}>缺失</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <span class="card-title">突变位点列表</span>
        </div>
        <div class="table-container" style="max-height: 400px; overflow-y: auto;">
          <table>
            <thead>
              <tr>
                <th>位置</th>
                <th>参考</th>
                <th>变异</th>
                <th>类型</th>
                <th>上下文</th>
              </tr>
            </thead>
            <tbody>
              {#each getFilteredMutations() as mut}
                <tr>
                  <td>{mut.position}</td>
                  <td style="font-family:monospace;font-weight:600;">{mut.ref_base}</td>
                  <td style="font-family:monospace;font-weight:600;color:var(--danger);">{mut.alt_base}</td>
                  <td><span class="mutation-badge {getMutationBadgeClass(mut.mutation_type)}">{mut.mutation_type}</span></td>
                  <td style="font-family:monospace;font-size:11px;">{mut.context}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {:else}
      <div class="card">
        <div class="empty-state">
          <p>选择序列并检测突变</p>
          <p style="font-size:12px;margin-top:8px;">将自动标注转换、颠换、插入、缺失等突变类型</p>
        </div>
      </div>
    {/if}
  </div>
</div>
