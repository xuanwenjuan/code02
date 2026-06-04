import { e as escape_html, c as attr, a as ensure_array_like, aa as attr_style, ab as stringify } from "../../chunks/index.js";
import "@tauri-apps/api/core";
function _page($$renderer, $$props) {
  $$renderer.component(($$renderer2) => {
    let sequences = [];
    let rawInput = "";
    let inputFormat = "fasta";
    let loading = false;
    function getBaseColor(base) {
      const colors = { A: "#10b981", T: "#ef4444", C: "#3b82f6", G: "#f59e0b" };
      return colors[base] || "#6b7280";
    }
    $$renderer2.push(`<div class="page-header"><h2>序列导入</h2> <p>导入FASTA/Q格式的DNA序列数据</p></div> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> <div class="grid-2"><div class="card"><div class="card-header"><span class="card-title">输入序列数据</span> <div style="display:flex;gap:8px;">`);
    $$renderer2.select(
      {
        class: "form-select",
        style: "width:auto;",
        value: inputFormat
      },
      ($$renderer3) => {
        $$renderer3.option({ value: "fasta" }, ($$renderer4) => {
          $$renderer4.push(`FASTA`);
        });
        $$renderer3.option({ value: "fastq" }, ($$renderer4) => {
          $$renderer4.push(`FASTQ`);
        });
      }
    );
    $$renderer2.push(` <button class="btn btn-sm">载入示例</button></div></div> <div class="form-group"><label class="form-label" for="seq-input">${escape_html(inputFormat.toUpperCase())} 格式内容</label> <textarea id="seq-input" class="form-textarea" style="min-height: 280px;" placeholder="在此粘贴FASTA/Q格式数据...">`);
    const $$body = escape_html(rawInput);
    if ($$body) {
      $$renderer2.push(`${$$body}`);
    }
    $$renderer2.push(`</textarea></div> <div style="display:flex;gap:8px;"><button class="btn btn-primary"${attr("disabled", loading, true)}>`);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> 解析并导入</button> <button class="btn">清空</button></div></div> <div class="card"><div class="card-header"><span class="card-title">已导入序列</span> <span class="tag tag-info">${escape_html(sequences.length)} 条</span></div> `);
    if (sequences.length === 0) {
      $$renderer2.push("<!--[0-->");
      $$renderer2.push(`<div class="empty-state"><p>暂无导入的序列</p> <p style="font-size:12px;margin-top:8px;">请输入FASTA/Q数据并点击解析</p></div>`);
    } else {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div style="max-height: 400px; overflow-y: auto;"><!--[-->`);
      const each_array = ensure_array_like(sequences);
      for (let i = 0, $$length = each_array.length; i < $$length; i++) {
        let seq = each_array[i];
        $$renderer2.push(`<div class="card" style="margin-bottom:8px;padding:12px;"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;"><span style="font-weight:600;font-size:13px;">${escape_html(seq.id)}</span> `);
        if (seq.timestamp) {
          $$renderer2.push("<!--[0-->");
          $$renderer2.push(`<span class="tag tag-warning">T: ${escape_html(seq.timestamp)}</span>`);
        } else {
          $$renderer2.push("<!--[-1-->");
        }
        $$renderer2.push(`<!--]--></div> <div style="font-family:monospace;font-size:11px;line-height:1.4;word-break:break-all;"><!--[-->`);
        const each_array_1 = ensure_array_like(seq.sequence.split(""));
        for (let j = 0, $$length2 = each_array_1.length; j < $$length2; j++) {
          let base = each_array_1[j];
          $$renderer2.push(`<span${attr_style(`color:${stringify(getBaseColor(base))}`)}>${escape_html(base)}</span>`);
        }
        $$renderer2.push(`<!--]--></div> <div style="margin-top:8px;font-size:11px;color:var(--text-muted);">长度: ${escape_html(seq.sequence.length)} bp `);
        if (seq.description) {
          $$renderer2.push("<!--[0-->");
          $$renderer2.push(`· ${escape_html(seq.description)}`);
        } else {
          $$renderer2.push("<!--[-1-->");
        }
        $$renderer2.push(`<!--]--></div></div>`);
      }
      $$renderer2.push(`<!--]--></div>`);
    }
    $$renderer2.push(`<!--]--></div></div>`);
  });
}
export {
  _page as default
};
