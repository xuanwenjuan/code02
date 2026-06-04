import { g as getContext, a as ensure_array_like, b as attr_class, c as attr, e as escape_html, d as store_get, u as unsubscribe_stores } from "../../chunks/index.js";
import "clsx";
import "@sveltejs/kit/internal";
import "../../chunks/exports.js";
import "../../chunks/utils2.js";
import "@sveltejs/kit/internal/server";
import "../../chunks/root.js";
import "../../chunks/state.svelte.js";
const getStores = () => {
  const stores$1 = getContext("__svelte__");
  return {
    /** @type {typeof page} */
    page: {
      subscribe: stores$1.page.subscribe
    },
    /** @type {typeof navigating} */
    navigating: {
      subscribe: stores$1.navigating.subscribe
    },
    /** @type {typeof updated} */
    updated: stores$1.updated
  };
};
const page = {
  subscribe(fn) {
    const store = getStores().page;
    return store.subscribe(fn);
  }
};
function _layout($$renderer, $$props) {
  $$renderer.component(($$renderer2) => {
    var $$store_subs;
    const navItems = [
      { path: "/", label: "序列导入", icon: "📄" },
      { path: "/align", label: "序列比对", icon: "🔬" },
      { path: "/primer", label: "引物设计", icon: "🧪" },
      { path: "/heatmap", label: "比对热图", icon: "🗺️" },
      { path: "/mutations", label: "突变检测", icon: "🧬" },
      { path: "/timeline", label: "时间轴追踪", icon: "📅" },
      { path: "/history", label: "历史记录", icon: "📚" }
    ];
    let { children } = $$props;
    function isActive(path) {
      if (path === "/") return store_get($$store_subs ??= {}, "$page", page).url.pathname === "/";
      return store_get($$store_subs ??= {}, "$page", page).url.pathname.startsWith(path);
    }
    $$renderer2.push(`<div class="layout"><aside class="sidebar"><div class="sidebar-header"><h1>DNA Aligner</h1> <p>序列比对与突变追踪</p></div> <ul class="nav-list"><!--[-->`);
    const each_array = ensure_array_like(navItems);
    for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
      let item = each_array[$$index];
      $$renderer2.push(`<li class="nav-item"><a${attr_class("nav-link" + (isActive(item.path) ? " active" : ""))}${attr("href", item.path)}><span class="nav-icon">${escape_html(item.icon)}</span> ${escape_html(item.label)}</a></li>`);
    }
    $$renderer2.push(`<!--]--></ul></aside> <main class="main-content">`);
    children($$renderer2);
    $$renderer2.push(`<!----></main></div>`);
    if ($$store_subs) unsubscribe_stores($$store_subs);
  });
}
export {
  _layout as default
};
