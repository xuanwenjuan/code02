<script>
  import { invoke } from '@tauri-apps/api/core';

  let sequences = $state([]);
  let rawInput = $state('');
  let inputFormat = $state('fasta');
  let loading = $state(false);
  let error = $state('');
  let successMsg = $state('');

  const sampleFasta = `>Sample_T2024-01-15 GeneA
ATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCG
>Sample_T2024-03-20 GeneA
ATCGATCAATCGATCGATCAATCGATCGATCGATCGATCGATCGATCG
>Sample_T2024-06-10 GeneA
ATCGATCAATCGATCAATCAATCGATCGATCGATCGATCGATCGATCG`;

  const sampleFastq = `@Sample_T2024-01-15 GeneA
ATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCGATCG
+
IIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIII
@Sample_T2024-03-20 GeneA
ATCGATCAATCGATCGATCAATCGATCGATCGATCGATCGATCGATCG
+
IIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIIII`;

  async function parseInput() {
    if (!rawInput.trim()) {
      error = '请输入序列数据';
      return;
    }

    loading = true;
    error = '';
    successMsg = '';

    try {
      const result = inputFormat === 'fasta'
        ? await invoke('parse_fasta', { content: rawInput })
        : await invoke('parse_fastq', { content: rawInput });

      sequences = result.records;

      for (const seq of sequences) {
        await invoke('save_sample', {
          name: seq.id,
          sequence: seq.sequence,
          format: result.format,
          timestamp: seq.timestamp || null,
        });
      }

      successMsg = `成功导入 ${sequences.length} 条${result.format}序列`;
    } catch (e) {
      error = typeof e === 'string' ? e : String(e);
    } finally {
      loading = false;
    }
  }

  function loadSample() {
    rawInput = inputFormat === 'fasta' ? sampleFasta : sampleFastq;
  }

  function clearAll() {
    sequences = [];
    rawInput = '';
    error = '';
    successMsg = '';
  }

  function getBaseColor(base) {
    const colors = { A: '#10b981', T: '#ef4444', C: '#3b82f6', G: '#f59e0b' };
    return colors[base] || '#6b7280';
  }
</script>

<div class="page-header">
  <h2>序列导入</h2>
  <p>导入FASTA/Q格式的DNA序列数据</p>
</div>

{#if successMsg}
  <div class="card" style="border-color: var(--success); background: rgba(16,185,129,0.08);">
    <p style="color: var(--success); font-size: 13px;">✓ {successMsg}</p>
  </div>
{/if}

{#if error}
  <div class="card" style="border-color: var(--danger); background: rgba(239,68,68,0.08);">
    <p style="color: var(--danger); font-size: 13px;">✗ {error}</p>
  </div>
{/if}

<div class="grid-2">
  <div class="card">
    <div class="card-header">
      <span class="card-title">输入序列数据</span>
      <div style="display:flex;gap:8px;">
        <select class="form-select" style="width:auto;" bind:value={inputFormat}>
          <option value="fasta">FASTA</option>
          <option value="fastq">FASTQ</option>
        </select>
        <button class="btn btn-sm" onclick={loadSample}>载入示例</button>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label" for="seq-input">{inputFormat.toUpperCase()} 格式内容</label>
      <textarea id="seq-input" class="form-textarea" style="min-height: 280px;" bind:value={rawInput} placeholder="在此粘贴FASTA/Q格式数据..."></textarea>
    </div>

    <div style="display:flex;gap:8px;">
      <button class="btn btn-primary" onclick={parseInput} disabled={loading}>
        {#if loading}<span class="loading-spinner"></span>{/if}
        解析并导入
      </button>
      <button class="btn" onclick={clearAll}>清空</button>
    </div>
  </div>

  <div class="card">
    <div class="card-header">
      <span class="card-title">已导入序列</span>
      <span class="tag tag-info">{sequences.length} 条</span>
    </div>

    {#if sequences.length === 0}
      <div class="empty-state">
        <p>暂无导入的序列</p>
        <p style="font-size:12px;margin-top:8px;">请输入FASTA/Q数据并点击解析</p>
      </div>
    {:else}
      <div style="max-height: 400px; overflow-y: auto;">
        {#each sequences as seq, i}
          <div class="card" style="margin-bottom:8px;padding:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
              <span style="font-weight:600;font-size:13px;">{seq.id}</span>
              {#if seq.timestamp}
                <span class="tag tag-warning">T: {seq.timestamp}</span>
              {/if}
            </div>
            <div style="font-family:monospace;font-size:11px;line-height:1.4;word-break:break-all;">
              {#each seq.sequence.split('') as base, j}
                <span style="color:{getBaseColor(base)}">{base}</span>
              {/each}
            </div>
            <div style="margin-top:8px;font-size:11px;color:var(--text-muted);">
              长度: {seq.sequence.length} bp
              {#if seq.description} · {seq.description}{/if}
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>
