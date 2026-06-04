<script>
  import { invoke } from '@tauri-apps/api/core';

  let history = $state([]);
  let loading = $state(false);
  let error = $state('');
  let selectedAlignment = $state(null);

  $effect(() => {
    loadHistory();
  });

  async function loadHistory() {
    loading = true;
    try {
      history = await invoke('load_alignment_history');
    } catch (e) {
      error = String(e);
    } finally {
      loading = false;
    }
  }

  function viewDetail(record) {
    selectedAlignment = record;
  }

  function closeDetail() {
    selectedAlignment = null;
  }
</script>

<div class="page-header">
  <h2>比对历史记录</h2>
  <p>查看所有已保存的比对结果</p>
</div>

{#if error}
  <div class="card" style="border-color: var(--danger); background: rgba(239,68,68,0.08);">
    <p style="color: var(--danger); font-size: 13px;">✗ {error}</p>
  </div>
{/if}

{#if selectedAlignment}
  <div class="card">
    <div class="card-header">
      <span class="card-title">比对详情</span>
      <button class="btn btn-sm" onclick={closeDetail}>关闭</button>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-value">{selectedAlignment.query_id}</div>
        <div class="stat-label">Query</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{selectedAlignment.target_id}</div>
        <div class="stat-label">Target</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{selectedAlignment.score}</div>
        <div class="stat-label">得分</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{selectedAlignment.identity.toFixed(1)}%</div>
        <div class="stat-label">一致性</div>
      </div>
    </div>

    <div class="alignment-view" style="margin-top:12px;">
      <div class="alignment-line">
        <span class="seq-label">Query:</span>
        {#each selectedAlignment.query_alignment.split('') as c, i}
          <span class={c === '-' ? 'gap-char' : (selectedAlignment.target_alignment[i] === c ? 'match-char' : 'mismatch-char')}>{c}</span>
        {/each}
      </div>
      <div class="alignment-line" style="color:var(--text-muted);">
        <span class="seq-label"></span>
        {#each selectedAlignment.alignment_string.split('') as c}
          <span>{c}</span>
        {/each}
      </div>
      <div class="alignment-line">
        <span class="seq-label">Target:</span>
        {#each selectedAlignment.target_alignment.split('') as c, i}
          <span class={c === '-' ? 'gap-char' : (selectedAlignment.query_alignment[i] === c ? 'match-char' : 'mismatch-char')}>{c}</span>
        {/each}
      </div>
    </div>

    {#if selectedAlignment.mutations_json}
      <div class="card" style="margin-top:12px;">
        <div class="card-header">
          <span class="card-title">突变信息</span>
        </div>
        <div style="font-size:12px;color:var(--text-secondary);white-space:pre-wrap;max-height:200px;overflow:auto;">
          {selectedAlignment.mutations_json}
        </div>
      </div>
    {/if}
  </div>
{:else if history.length > 0}
  <div class="card">
    <div class="card-header">
      <span class="card-title">比对历史</span>
      <span class="tag tag-info">{history.length} 条记录</span>
    </div>
    <div class="table-container">
      <table>
        <thead>
          <tr>
            <th>Query</th>
            <th>Target</th>
            <th>得分</th>
            <th>一致性</th>
            <th>时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {#each history as record}
            <tr>
              <td style="font-size:12px;">{record.query_id.substring(0, 20)}</td>
              <td style="font-size:12px;">{record.target_id.substring(0, 20)}</td>
              <td>{record.score}</td>
              <td>
                <span class="tag {record.identity > 90 ? 'tag-success' : record.identity > 70 ? 'tag-warning' : 'tag-danger'}">
                  {record.identity.toFixed(1)}%
                </span>
              </td>
              <td style="font-size:11px;color:var(--text-muted);">{record.created_at.substring(0, 19)}</td>
              <td><button class="btn btn-sm" onclick={() => viewDetail(record)}>查看</button></td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>
{:else}
  <div class="card">
    <div class="empty-state">
      <p>暂无比对历史</p>
      <p style="font-size:12px;margin-top:8px;">进行序列比对后，结果将自动保存到SQLite数据库</p>
    </div>
  </div>
{/if}
