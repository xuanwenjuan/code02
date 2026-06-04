import { e as escape_html, a as ensure_array_like, b as attr_class } from "../../../chunks/index.js";
import "@tauri-apps/api/core";
function _page($$renderer, $$props) {
  $$renderer.component(($$renderer2) => {
    let history = [];
    $$renderer2.push(`<div class="page-header"><h2>比对历史记录</h2> <p>查看所有已保存的比对结果</p></div> `);
    {
      $$renderer2.push("<!--[-1-->");
    }
    $$renderer2.push(`<!--]--> `);
    if (history.length > 0) {
      $$renderer2.push("<!--[1-->");
      $$renderer2.push(`<div class="card"><div class="card-header"><span class="card-title">比对历史</span> <span class="tag tag-info">${escape_html(history.length)} 条记录</span></div> <div class="table-container"><table><thead><tr><th>Query</th><th>Target</th><th>得分</th><th>一致性</th><th>时间</th><th>操作</th></tr></thead><tbody><!--[-->`);
      const each_array_3 = ensure_array_like(history);
      for (let $$index_3 = 0, $$length = each_array_3.length; $$index_3 < $$length; $$index_3++) {
        let record = each_array_3[$$index_3];
        $$renderer2.push(`<tr><td style="font-size:12px;">${escape_html(record.query_id.substring(0, 20))}</td><td style="font-size:12px;">${escape_html(record.target_id.substring(0, 20))}</td><td>${escape_html(record.score)}</td><td><span${attr_class(`tag ${record.identity > 90 ? "tag-success" : record.identity > 70 ? "tag-warning" : "tag-danger"}`)}>${escape_html(record.identity.toFixed(1))}%</span></td><td style="font-size:11px;color:var(--text-muted);">${escape_html(record.created_at.substring(0, 19))}</td><td><button class="btn btn-sm">查看</button></td></tr>`);
      }
      $$renderer2.push(`<!--]--></tbody></table></div></div>`);
    } else {
      $$renderer2.push("<!--[-1-->");
      $$renderer2.push(`<div class="card"><div class="empty-state"><p>暂无比对历史</p> <p style="font-size:12px;margin-top:8px;">进行序列比对后，结果将自动保存到SQLite数据库</p></div></div>`);
    }
    $$renderer2.push(`<!--]-->`);
  });
}
export {
  _page as default
};
