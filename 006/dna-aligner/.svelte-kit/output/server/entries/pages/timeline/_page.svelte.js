import { a as ensure_array_like, aa as attr_style, e as escape_html, c as attr } from "../../../chunks/index.js";
import "@tauri-apps/api/core";
function _page($$renderer, $$props) {
  $$renderer.component(($$renderer2) => {
    let samples = [];
    let loading = false;
    let referenceSampleId = null;
    $$renderer2.push(`<div class="page-header"><h2>时间轴突变追踪</h2> <p>追踪不同时间点样本中的突变累积与演化</p></div> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> <div class="grid-2"><div><div class="card"><div class="card-header"><span class="card-title">参考序列</span></div> <p style="font-size:12px;color:var(--text-muted);margin-bottom:12px;">选择参考序列，其他样本将与之比对</p> <div style="max-height: 200px; overflow-y: auto;"><!--[-->`);
    const each_array = ensure_array_like(samples.filter((s) => s.timestamp));
    for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
      let sample = each_array[$$index];
      $$renderer2.push(`<button class="card"${attr_style(`margin-bottom:6px;padding:10px;cursor:pointer;width:100%;text-align:left;border:1px solid var(--border);${referenceSampleId === sample.id ? "border-color:var(--accent);background:var(--accent-dim);" : ""}`)}><div style="display:flex;justify-content:space-between;"><span style="font-weight:500;font-size:13px;">${escape_html(sample.name)}</span> <span class="tag tag-warning">T: ${escape_html(sample.timestamp)}</span></div></button>`);
    }
    $$renderer2.push(`<!--]--></div></div> <div class="card"><p style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">带时间戳样本: ${escape_html(samples.filter((s) => s.timestamp).length)} 条</p> <button class="btn btn-primary" style="width:100%;"${attr("disabled", loading, true)}>`);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> 开始追踪</button></div></div> <div>`);
    {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div class="card"><div class="empty-state"><p>选择参考序列并追踪突变</p> <p style="font-size:12px;margin-top:8px;">需要样本中包含时间戳信息（如 ID 中的 T2024-01-15）</p></div></div>`);
    }
    $$renderer2.push(`<!--]--></div></div>`);
  });
}
export {
  _page as default
};
