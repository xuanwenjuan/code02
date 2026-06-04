import { c as attr, a as ensure_array_like, e as escape_html } from "../../../chunks/index.js";
import "@tauri-apps/api/core";
function _page($$renderer, $$props) {
  $$renderer.component(($$renderer2) => {
    let samples = [];
    let selectedSampleId = null;
    let useCustomSequence = false;
    let loading = false;
    let primerLengthMin = 18;
    let primerLengthMax = 25;
    let tmMin = 55;
    let tmMax = 65;
    let gcMin = 40;
    let gcMax = 60;
    let productSizeMin = 100;
    let productSizeMax = 500;
    let analyzeSequence = "";
    let analyzeLoading = false;
    $$renderer2.push(`<div class="page-header"><h2>PCR 引物设计</h2> <p>从保守区域自动设计引物，计算 Tm 值、GC 含量并检测二聚体</p></div> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> <div class="grid-2"><div><div class="card"><div class="card-header"><span class="card-title">目标序列</span></div> <div style="margin-bottom: 16px;"><label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;"><input type="checkbox"${attr("checked", useCustomSequence, true)}/> 使用自定义序列</label></div> `);
    {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div class="form-group"><label class="form-label">选择序列</label> `);
      $$renderer2.select({ class: "form-input", value: selectedSampleId }, ($$renderer3) => {
        $$renderer3.option({ value: null }, ($$renderer4) => {
          $$renderer4.push(`-- 请选择 --`);
        });
        $$renderer3.push(`<!--[-->`);
        const each_array = ensure_array_like(samples);
        for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
          let sample = each_array[$$index];
          $$renderer3.option({ value: sample.id }, ($$renderer4) => {
            $$renderer4.push(`${escape_html(sample.name)} (${escape_html(sample.sequence.length)} bp)`);
          });
        }
        $$renderer3.push(`<!--]-->`);
      });
      $$renderer2.push(` `);
      if (samples.length === 0) {
        $$renderer2.push("<!--[0-->");
        $$renderer2.push(`<p style="font-size:12px;color:var(--text-muted);margin-top:8px;">暂无样本，请先在"序列导入"页面添加数据</p>`);
      } else {
        $$renderer2.push("<!--[-1-->");
      }
      $$renderer2.push(`<!--]--></div>`);
    }
    $$renderer2.push(`<!--]--></div> <div class="card"><div class="card-header"><span class="card-title">设计参数</span></div> <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;"><div class="form-group"><label class="form-label">引物最小长度</label> <input class="form-input" type="number"${attr("value", primerLengthMin)}/></div> <div class="form-group"><label class="form-label">引物最大长度</label> <input class="form-input" type="number"${attr("value", primerLengthMax)}/></div> <div class="form-group"><label class="form-label">最小 Tm (°C)</label> <input class="form-input" type="number"${attr("value", tmMin)}/></div> <div class="form-group"><label class="form-label">最大 Tm (°C)</label> <input class="form-input" type="number"${attr("value", tmMax)}/></div> <div class="form-group"><label class="form-label">最小 GC (%)</label> <input class="form-input" type="number"${attr("value", gcMin)}/></div> <div class="form-group"><label class="form-label">最大 GC (%)</label> <input class="form-input" type="number"${attr("value", gcMax)}/></div> <div class="form-group"><label class="form-label">产物最小长度</label> <input class="form-input" type="number"${attr("value", productSizeMin)}/></div> <div class="form-group"><label class="form-label">产物最大长度</label> <input class="form-input" type="number"${attr("value", productSizeMax)}/></div></div> <button class="btn btn-primary" style="width:100%;margin-top:16px;"${attr("disabled", loading, true)}>`);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> 设计引物</button></div> <div class="card"><div class="card-header"><span class="card-title">单引物分析</span></div> <div class="form-group"><label class="form-label">引物序列</label> <input class="form-input" style="font-family: monospace;"${attr("value", analyzeSequence)} placeholder="输入引物序列..."/></div> <button class="btn" style="width:100%;"${attr("disabled", analyzeLoading, true)}>`);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> 分析引物</button> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--></div></div> <div>`);
    {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div class="card"><div class="empty-state"><p>选择序列并设计引物</p> <p style="font-size:12px;margin-top:8px;">支持自定义参数设计 PCR 引物</p></div></div>`);
    }
    $$renderer2.push(`<!--]--></div></div>`);
  });
}
export {
  _page as default
};
