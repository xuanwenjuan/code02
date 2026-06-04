<script>
  import { invoke } from '@tauri-apps/api/core';

  let samples = $state([]);
  let selectedSampleId = $state(null);
  let customSequence = $state('');
  let useCustomSequence = $state(false);
  let loading = $state(false);
  let error = $state('');
  let primerResult = $state(null);
  let selectedPairIndex = $state(0);

  let primerLengthMin = $state(18);
  let primerLengthMax = $state(25);
  let tmMin = $state(55);
  let tmMax = $state(65);
  let tmOptimal = $state(60);
  let gcMin = $state(40);
  let gcMax = $state(60);
  let gcOptimal = $state(50);
  let productSizeMin = $state(100);
  let productSizeMax = $state(500);
  let maxPolyN = $state(4);

  let analyzeSequence = $state('');
  let analyzeResult = $state(null);
  let analyzeLoading = $state(false);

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

  async function runPrimerDesign() {
    let targetSeq = '';

    if (useCustomSequence) {
      targetSeq = customSequence.trim().toUpperCase();
    } else if (selectedSampleId) {
      const sample = samples.find(s => s.id === selectedSampleId);
      if (sample) {
        targetSeq = sample.sequence;
      }
    }

    if (!targetSeq) {
      error = '请选择序列或输入自定义序列';
      return;
    }

    if (targetSeq.length < productSizeMin) {
      error = `序列长度不足，最小需要 ${productSizeMin} bp`;
      return;
    }

    loading = true;
    error = '';
    primerResult = null;
    selectedPairIndex = 0;

    try {
      const params = {
        primer_length_min: primerLengthMin,
        primer_length_max: primerLengthMax,
        tm_min: tmMin,
        tm_max: tmMax,
        tm_optimal: tmOptimal,
        gc_min: gcMin,
        gc_max: gcMax,
        gc_optimal: gcOptimal,
        product_size_min: productSizeMin,
        product_size_max: productSizeMax,
        max_poly_n: maxPolyN,
        gc_clamp_min: 1,
        gc_clamp_max: 3,
      };

      primerResult = await invoke('design_primers', {
        targetSequence: targetSeq,
        params,
      });
    } catch (e) {
      error = typeof e === 'string' ? e : String(e);
    } finally {
      loading = false;
    }
  }

  async function runAnalyzePrimer() {
    if (!analyzeSequence.trim()) {
      error = '请输入引物序列';
      return;
    }

    analyzeLoading = true;
    error = '';
    analyzeResult = null;

    try {
      analyzeResult = await invoke('analyze_primer', {
        sequence: analyzeSequence.trim().toUpperCase(),
      });
    } catch (e) {
      error = typeof e === 'string' ? e : String(e);
    } finally {
      analyzeLoading = false;
    }
  }

  function loadExampleSequence() {
    customSequence = 'ATGGCTAGCATGACTGGTGGACAGCAAATGGGTCGGTGATGGTGATGATGACCCTGTCTCCAACCTTCCGTATCGACCAGCTGAATCCGAGCCACCGCGCCCGGCCCGGGCGCGGCTCCCGGCCGCCATGGCGGCCGCGGAATTCGAGCTCCACCGCGGTGGCGGCCGCTCTAGAACTAGTGGATCCCCCGGGCTGCAGGAATTCGATATCAAGCTTATCGATACCGTCGACCTCGAGGGGGGGCCCGGTACCCAATTCGCCCTATAGTGAGTCGTATTACAATTCACTGGCCGTCGTTTTACAACGTCGTGACTGGGAAAACCCTGGCGTTACCCAACTTAATCGCCTTGCAGCACATCCCCCTTTCGCCAGCTGGCGTAATAGCGAAGAGGCCCGCACCGATCGCCCTTCCCAACAGTTGCGCAGCCTGAATGGCGAATGGCGCCTGATGCGGTATTTTCTCCTTACGCATCTGTGCGGTATTTCACACCGCATATATGGTGCACTCTCAGTACAATCTGCTCTGATGCCGCATAGTTAAGCCAGTATACACTCCGCTATCGCTACGTGACTGGGTCATGGCTGCGCCCCGACACCCGCCAACACCCGCTGACGCGCCCTGACGGGCTTGTCTGCTCCCGGCATCCGCTTACAGACAAGCTGTGACCGTCTCCGGGAGCTGCATGTGTCAGAGGTTTTCACCGTCATCACCGAAACGCGCGAGGCAGCTGCGGTAAAGCTCATCAGCGTGGCGTGCGTGCGGGCCTGCCCACACCCACGCCGCCAAGCTTGATCAGCCCGGCCCGGCGCGGGCTTTGATCAAGGTGCTGACCGACATCGGCGACGGTGCGCGGTGCTGCCGCCGGCAGAGCACAGGGCGTCAAGGCAGGGGCAGGTCCGCGGGCGTGGCAGCCCGGCCGCGGCCGCCGCCGCCGCACTGGGGCCCGGGCCGCCCGGAGCGCGTGCCGCCGCCCAATGGCACTGGGGCTGCCCGGCGCGCACAGCGCGCGAGCGCCGCCGACGGCAGCCGCTCGGCCGCCGCCGCCGCTCGGGCGCCGCCGCTGCCGCGCGCCGCCGCCTCCGGGCCCTGCCCCCGGCCGGCGGGGGGCTCGCCGCCCGGGCGCCGGCTTCTCGGGGCCTCCCCTCGTCTCCGCCGGCGCGGCGGCGGCGGCGGCCACGGCCCCGCGGGCGCGGCCGGGGCGCGCGGCGGCCGCGGCCGCGGCGCGGGGCCGGGGGCCGGCGCGGCGCGGGCGCGGCGGCCGGCGCGGCCGCGGCGGGCGCCGCGGCGGCCGCCGCCGGCGGGCCGGCGGGCGGCGCGGGCCCGGGCGCGGGGGCCGCCGCCGCGCCGGCGCCGCCGCCCGGGCGGCGCGCGGCGGCGGC';
    useCustomSequence = true;
  }

  function getQualityColor(value, type) {
    if (type === 'tm') {
      if (value >= 58 && value <= 62) return 'var(--success)';
      if (value >= 55 && value <= 65) return 'var(--warning)';
      return 'var(--danger)';
    }
    if (type === 'gc') {
      if (value >= 45 && value <= 55) return 'var(--success)';
      if (value >= 40 && value <= 60) return 'var(--warning)';
      return 'var(--danger)';
    }
    if (type === 'dimer') {
      if (value < 10) return 'var(--success)';
      if (value < 20) return 'var(--warning)';
      return 'var(--danger)';
    }
    return 'var(--text)';
  }
</script>

<div class="page-header">
  <h2>PCR 引物设计</h2>
  <p>从保守区域自动设计引物，计算 Tm 值、GC 含量并检测二聚体</p>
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
        <span class="card-title">目标序列</span>
      </div>
      <div style="margin-bottom: 16px;">
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input type="checkbox" bind:checked={useCustomSequence} />
          使用自定义序列
        </label>
      </div>

      {#if useCustomSequence}
        <div class="form-group">
          <label class="form-label">DNA 序列</label>
          <textarea class="form-input" style="min-height: 100px; font-family: monospace; font-size: 12px;" bind:value={customSequence} placeholder="输入DNA序列..." />
          <button class="btn btn-sm" style="margin-top: 8px;" onclick={loadExampleSequence}>载入示例</button>
        </div>
      {:else}
        <div class="form-group">
          <label class="form-label">选择序列</label>
          <select class="form-input" bind:value={selectedSampleId}>
            <option value={null}>-- 请选择 --</option>
            {#each samples as sample}
              <option value={sample.id}>{sample.name} ({sample.sequence.length} bp)</option>
            {/each}
          </select>
          {#if samples.length === 0}
            <p style="font-size:12px;color:var(--text-muted);margin-top:8px;">暂无样本，请先在"序列导入"页面添加数据</p>
          {/if}
        </div>
      {/if}
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">设计参数</span>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;">
        <div class="form-group">
          <label class="form-label">引物最小长度</label>
          <input class="form-input" type="number" bind:value={primerLengthMin} />
        </div>
        <div class="form-group">
          <label class="form-label">引物最大长度</label>
          <input class="form-input" type="number" bind:value={primerLengthMax} />
        </div>
        <div class="form-group">
          <label class="form-label">最小 Tm (°C)</label>
          <input class="form-input" type="number" bind:value={tmMin} />
        </div>
        <div class="form-group">
          <label class="form-label">最大 Tm (°C)</label>
          <input class="form-input" type="number" bind:value={tmMax} />
        </div>
        <div class="form-group">
          <label class="form-label">最小 GC (%)</label>
          <input class="form-input" type="number" bind:value={gcMin} />
        </div>
        <div class="form-group">
          <label class="form-label">最大 GC (%)</label>
          <input class="form-input" type="number" bind:value={gcMax} />
        </div>
        <div class="form-group">
          <label class="form-label">产物最小长度</label>
          <input class="form-input" type="number" bind:value={productSizeMin} />
        </div>
        <div class="form-group">
          <label class="form-label">产物最大长度</label>
          <input class="form-input" type="number" bind:value={productSizeMax} />
        </div>
      </div>
      <button class="btn btn-primary" style="width:100%;margin-top:16px;" onclick={runPrimerDesign} disabled={loading}>
        {#if loading}<span class="loading-spinner"></span>{/if}
        设计引物
      </button>
    </div>

    <div class="card">
      <div class="card-header">
        <span class="card-title">单引物分析</span>
      </div>
      <div class="form-group">
        <label class="form-label">引物序列</label>
        <input class="form-input" style="font-family: monospace;" bind:value={analyzeSequence} placeholder="输入引物序列..." />
      </div>
      <button class="btn" style="width:100%;" onclick={runAnalyzePrimer} disabled={analyzeLoading}>
        {#if analyzeLoading}<span class="loading-spinner"></span>{/if}
        分析引物
      </button>

      {#if analyzeResult}
        <div style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border);">
          <div style="font-family: monospace; font-size: 14px; margin-bottom: 12px; letter-spacing: 2px;">
            {analyzeResult.sequence}
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;">
            <div>长度: {analyzeResult.length} bp</div>
            <div style="color:{getQualityColor(analyzeResult.tm, 'tm')}">Tm: {analyzeResult.tm.toFixed(1)}°C</div>
            <div style="color:{getQualityColor(analyzeResult.gc_content, 'gc')}">GC: {analyzeResult.gc_content.toFixed(1)}%</div>
            <div>GC Clamp: {analyzeResult.gc_clamp}</div>
            <div>多聚N: {analyzeResult.poly_n_run}</div>
            <div style="color:{getQualityColor(analyzeResult.self_dimer_score, 'dimer')}">二聚体: {analyzeResult.self_dimer_score.toFixed(1)}</div>
            <div>发夹: {analyzeResult.hairpin_score.toFixed(1)}</div>
            <div>得分: {analyzeResult.score.toFixed(1)}</div>
          </div>
        </div>
      {/if}
    </div>
  </div>

  <div>
    {#if primerResult}
      {#if primerResult.primer_pairs.length === 0}
        <div class="card">
          <div class="empty-state">
            <p>未找到符合条件的引物对</p>
            <p style="font-size:12px;margin-top:8px;">请放宽参数限制后重试</p>
          </div>
        </div>
      {:else}
        <div class="card">
          <div class="card-header">
            <span class="card-title">引物对结果 ({primerResult.primer_pairs.length})</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;max-height:200px;overflow-y:auto;">
            {#each primerResult.primer_pairs as pair, i}
              <button
                class="card"
                style="padding:12px;cursor:pointer;text-align:left;border:1px solid var(--border);{selectedPairIndex === i ? 'border-color:var(--accent);background:var(--accent-dim);' : ''}"
                onclick={() => selectedPairIndex = i}
              >
                <div style="display:flex;justify-content:space-between;align-items:center;">
                  <span style="font-weight:600;">引物对 #{i + 1}</span>
                  <span class="tag tag-info">{pair.product_size} bp</span>
                </div>
                <div style="font-family:monospace;font-size:11px;margin-top:4px;color:var(--text-muted);">
                  F: {pair.forward.sequence.substring(0, 15)}...
                  | R: {pair.reverse.sequence.substring(0, 15)}...
                </div>
                <div style="font-size:11px;margin-top:4px;">
                  <span style="color:var(--success);">得分: {pair.pair_score.toFixed(1)}</span>
                </div>
              </button>
            {/each}
          </div>
        </div>

        {#if primerResult.primer_pairs[selectedPairIndex]}
          <div class="card">
            <div class="card-header">
              <span class="card-title">引物详情</span>
            </div>

            <div style="margin-bottom:16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span style="font-weight:600;color:var(--success);">正向引物 (Forward)</span>
                <span style="font-size:12px;color:var(--text-muted);">位置: {primerResult.primer_pairs[selectedPairIndex].forward.start} - {primerResult.primer_pairs[selectedPairIndex].forward.end}</span>
              </div>
              <div style="font-family:monospace;font-size:14px;padding:12px;background:var(--bg-dim);border-radius:8px;letter-spacing:2px;">
                {primerResult.primer_pairs[selectedPairIndex].forward.sequence}
              </div>
              <div style="display:grid;grid-template-columns:repeat(4, 1fr);gap:8px;margin-top:12px;font-size:12px;">
                <div>长度: {primerResult.primer_pairs[selectedPairIndex].forward.length} bp</div>
                <div style="color:{getQualityColor(primerResult.primer_pairs[selectedPairIndex].forward.tm, 'tm')}">Tm: {primerResult.primer_pairs[selectedPairIndex].forward.tm.toFixed(1)}°C</div>
                <div style="color:{getQualityColor(primerResult.primer_pairs[selectedPairIndex].forward.gc_content, 'gc')}">GC: {primerResult.primer_pairs[selectedPairIndex].forward.gc_content.toFixed(1)}%</div>
                <div>GC Clamp: {primerResult.primer_pairs[selectedPairIndex].forward.gc_clamp}</div>
                <div>多聚N: {primerResult.primer_pairs[selectedPairIndex].forward.poly_n_run}</div>
                <div style="color:{getQualityColor(primerResult.primer_pairs[selectedPairIndex].forward.self_dimer_score, 'dimer')}">自二聚体: {primerResult.primer_pairs[selectedPairIndex].forward.self_dimer_score.toFixed(1)}</div>
                <div>发夹: {primerResult.primer_pairs[selectedPairIndex].forward.hairpin_score.toFixed(1)}</div>
                <div>得分: {primerResult.primer_pairs[selectedPairIndex].forward.score.toFixed(1)}</div>
              </div>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
                <span style="font-weight:600;color:var(--accent);">反向引物 (Reverse)</span>
                <span style="font-size:12px;color:var(--text-muted);">位置: {primerResult.primer_pairs[selectedPairIndex].reverse.start} - {primerResult.primer_pairs[selectedPairIndex].reverse.end}</span>
              </div>
              <div style="font-family:monospace;font-size:14px;padding:12px;background:var(--bg-dim);border-radius:8px;letter-spacing:2px;">
                {primerResult.primer_pairs[selectedPairIndex].reverse.sequence}
              </div>
              <div style="display:grid;grid-template-columns:repeat(4, 1fr);gap:8px;margin-top:12px;font-size:12px;">
                <div>长度: {primerResult.primer_pairs[selectedPairIndex].reverse.length} bp</div>
                <div style="color:{getQualityColor(primerResult.primer_pairs[selectedPairIndex].reverse.tm, 'tm')}">Tm: {primerResult.primer_pairs[selectedPairIndex].reverse.tm.toFixed(1)}°C</div>
                <div style="color:{getQualityColor(primerResult.primer_pairs[selectedPairIndex].reverse.gc_content, 'gc')}">GC: {primerResult.primer_pairs[selectedPairIndex].reverse.gc_content.toFixed(1)}%</div>
                <div>GC Clamp: {primerResult.primer_pairs[selectedPairIndex].reverse.gc_clamp}</div>
                <div>多聚N: {primerResult.primer_pairs[selectedPairIndex].reverse.poly_n_run}</div>
                <div style="color:{getQualityColor(primerResult.primer_pairs[selectedPairIndex].reverse.self_dimer_score, 'dimer')}">自二聚体: {primerResult.primer_pairs[selectedPairIndex].reverse.self_dimer_score.toFixed(1)}</div>
                <div>发夹: {primerResult.primer_pairs[selectedPairIndex].reverse.hairpin_score.toFixed(1)}</div>
                <div>得分: {primerResult.primer_pairs[selectedPairIndex].reverse.score.toFixed(1)}</div>
              </div>
            </div>

            <div style="border-top:1px solid var(--border);padding-top:16px;margin-top:16px;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <span style="font-weight:600;">产物信息</span>
                <span style="color:{getQualityColor(primerResult.primer_pairs[selectedPairIndex].forward.cross_dimer_score || 0, 'dimer')};">交叉二聚体: {(primerResult.primer_pairs[selectedPairIndex].forward.cross_dimer_score || 0).toFixed(1)}</span>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:12px;font-size:12px;">
                <div>产物长度: {primerResult.primer_pairs[selectedPairIndex].product_size} bp</div>
                <div>Tm 差异: {(primerResult.primer_pairs[selectedPairIndex].forward.tm - primerResult.primer_pairs[selectedPairIndex].reverse.tm).toFixed(1)}°C</div>
                <div>综合得分: {primerResult.primer_pairs[selectedPairIndex].pair_score.toFixed(1)}</div>
              </div>
            </div>
          </div>
        {/if}
      {/if}
    {:else}
      <div class="card">
        <div class="empty-state">
          <p>选择序列并设计引物</p>
          <p style="font-size:12px;margin-top:8px;">支持自定义参数设计 PCR 引物</p>
        </div>
      </div>
    {/if}
  </div>
</div>
