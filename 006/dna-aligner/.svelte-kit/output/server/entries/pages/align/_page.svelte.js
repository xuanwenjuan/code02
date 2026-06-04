import { e as escape_html, a as ensure_array_like, aa as attr_style, c as attr } from "../../../chunks/index.js";
import "@tauri-apps/api/core";
function _page($$renderer, $$props) {
  $$renderer.component(($$renderer2) => {
    let samples = [];
    let selectedIds = [];
    let loading = false;
    let matchScore = 2;
    let mismatchScore = -1;
    let gapOpen = -3;
    let gapExtend = -1;
    function getSizeWarning() {
      const selected = samples.filter((s) => selectedIds.includes(s.id));
      if (selected.length < 2) return "";
      const maxLen = Math.max(...selected.map((s) => s.sequence.length));
      if (maxLen > 1e5) return "⚠️ 序列超过10万bp，比对可能需要较长时间";
      if (maxLen > 5e4) return "⚡ 序列较大，比对可能需要数秒";
      return "";
    }
    $$renderer2.push(`<div class="page-header"><h2>Smith-Waterman 局部比对</h2> <p>选择序列进行双序列或多序列比对</p></div> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> `);
    if (getSizeWarning()) {
      $$renderer2.push("<!--[0-->");
      $$renderer2.push(`<div class="card" style="border-color: var(--warning); background: rgba(234,179,8,0.08);"><p style="color: var(--warning); font-size: 13px;">${escape_html(getSizeWarning())}</p></div>`);
    } else {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> <div class="grid-2"><div><div class="card"><div class="card-header"><span class="card-title">选择序列</span> <div style="display:flex;gap:8px;"><button class="btn btn-sm">全选</button> <button class="btn btn-sm">清除</button></div></div> `);
    if (samples.length === 0) {
      $$renderer2.push("<!--[0-->");
      $$renderer2.push(`<div class="empty-state"><p>暂无样本</p> <p style="font-size:12px;margin-top:8px;">请先在"序列导入"页面添加数据</p></div>`);
    } else {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div style="max-height: 250px; overflow-y: auto;"><!--[-->`);
      const each_array = ensure_array_like(samples);
      for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
        let sample = each_array[$$index];
        $$renderer2.push(`<button class="card"${attr_style(`margin-bottom:6px;padding:10px;cursor:pointer;width:100%;text-align:left;border:1px solid var(--border);${selectedIds.includes(sample.id) ? "border-color:var(--accent);background:var(--accent-dim);" : ""}`)}><div style="display:flex;justify-content:space-between;align-items:center;"><div><span style="font-weight:500;font-size:13px;">${escape_html(sample.name)}</span> <span style="font-size:11px;color:var(--text-muted);margin-left:8px;">${escape_html(sample.sequence.length)} bp</span></div> `);
        if (selectedIds.includes(sample.id)) {
          $$renderer2.push("<!--[0-->");
          $$renderer2.push(`<span style="color:var(--accent);">✓</span>`);
        } else {
          $$renderer2.push("<!--[-1-->");
        }
        $$renderer2.push(`<!--]--></div> `);
        if (sample.timestamp) {
          $$renderer2.push("<!--[0-->");
          $$renderer2.push(`<span class="tag tag-warning" style="margin-top:4px;">T: ${escape_html(sample.timestamp)}</span>`);
        } else {
          $$renderer2.push("<!--[-1-->");
        }
        $$renderer2.push(`<!--]--></button>`);
      }
      $$renderer2.push(`<!--]--></div>`);
    }
    $$renderer2.push(`<!--]--></div> <div class="card"><div class="card-header"><span class="card-title">比对参数</span></div> <div class="grid-2"><div class="form-group"><label class="form-label" for="match-score">匹配得分</label> <input id="match-score" class="form-input" type="number"${attr("value", matchScore)}/></div> <div class="form-group"><label class="form-label" for="mismatch-score">错配得分</label> <input id="mismatch-score" class="form-input" type="number"${attr("value", mismatchScore)}/></div> <div class="form-group"><label class="form-label" for="gap-open">Gap开放</label> <input id="gap-open" class="form-input" type="number"${attr("value", gapOpen)}/></div> <div class="form-group"><label class="form-label" for="gap-extend">Gap延伸</label> <input id="gap-extend" class="form-input" type="number"${attr("value", gapExtend)}/></div></div> <button class="btn btn-primary" style="width:100%;"${attr("disabled", loading, true)}>`);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> `);
    {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`开始比对`);
    }
    $$renderer2.push(`<!--]--></button></div></div> <div>`);
    {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div class="card"><div class="empty-state"><p>选择序列并点击比对</p> <p style="font-size:12px;margin-top:8px;">支持双序列和多序列Smith-Waterman比对</p></div></div>`);
    }
    $$renderer2.push(`<!--]--></div></div>`);
  });
}
export {
  _page as default
};
