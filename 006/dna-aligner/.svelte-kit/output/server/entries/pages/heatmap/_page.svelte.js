import { a as ensure_array_like, aa as attr_style, e as escape_html, c as attr } from "../../../chunks/index.js";
import "@tauri-apps/api/core";
function _page($$renderer, $$props) {
  $$renderer.component(($$renderer2) => {
    let samples = [];
    let selectedIds = [];
    let loading = false;
    $$renderer2.push(`<div class="page-header"><h2>比对矩阵热图</h2> <p>Smith-Waterman比对得分矩阵可视化</p></div> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> <div class="grid-2"><div><div class="card"><div class="card-header"><span class="card-title">选择序列对</span></div> `);
    if (samples.length < 2) {
      $$renderer2.push("<!--[0-->");
      $$renderer2.push(`<div class="empty-state"><p>至少需要2条序列</p></div>`);
    } else {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div style="max-height: 300px; overflow-y: auto;"><!--[-->`);
      const each_array = ensure_array_like(samples);
      for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
        let sample = each_array[$$index];
        $$renderer2.push(`<button class="card"${attr_style(`margin-bottom:6px;padding:10px;cursor:pointer;width:100%;text-align:left;border:1px solid var(--border);${selectedIds.includes(sample.id) ? "border-color:var(--accent);background:var(--accent-dim);" : ""}`)}><span style="font-weight:500;font-size:13px;">${escape_html(sample.name)}</span> <span style="font-size:11px;color:var(--text-muted);margin-left:8px;">${escape_html(sample.sequence.length)} bp</span> `);
        if (selectedIds.includes(sample.id)) {
          $$renderer2.push("<!--[0-->");
          $$renderer2.push(`<span style="color:var(--accent);margin-left:8px;">✓</span>`);
        } else {
          $$renderer2.push("<!--[-1-->");
        }
        $$renderer2.push(`<!--]--></button>`);
      }
      $$renderer2.push(`<!--]--></div>`);
    }
    $$renderer2.push(`<!--]--></div> <div class="card"><div style="display:flex;gap:8px;align-items:center;"><button class="btn btn-primary"${attr("disabled", loading, true)}>`);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> 生成热图</button> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--></div></div></div> <div class="card"><div class="card-header"><span class="card-title">得分矩阵热图</span> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--></div> `);
    {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div class="empty-state"><p>选择两条序列生成比对热图</p></div>`);
    }
    $$renderer2.push(`<!--]--></div></div>`);
  });
}
export {
  _page as default
};
