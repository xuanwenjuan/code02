<script>
  import { page } from '$app/stores';

  const navItems = [
    { path: '/', label: '序列导入', icon: '📄' },
    { path: '/align', label: '序列比对', icon: '🔬' },
    { path: '/primer', label: '引物设计', icon: '🧪' },
    { path: '/heatmap', label: '比对热图', icon: '🗺️' },
    { path: '/mutations', label: '突变检测', icon: '🧬' },
    { path: '/timeline', label: '时间轴追踪', icon: '📅' },
    { path: '/history', label: '历史记录', icon: '📚' },
  ];

  let { children } = $props();

  function isActive(path) {
    if (path === '/') return $page.url.pathname === '/';
    return $page.url.pathname.startsWith(path);
  }
</script>

<div class="layout">
  <aside class="sidebar">
    <div class="sidebar-header">
      <h1>DNA Aligner</h1>
      <p>序列比对与突变追踪</p>
    </div>
    <ul class="nav-list">
      {#each navItems as item}
        <li class="nav-item">
          <a
            class={"nav-link" + (isActive(item.path) ? " active" : "")}
            href={item.path}
          >
            <span class="nav-icon">{item.icon}</span>
            {item.label}
          </a>
        </li>
      {/each}
    </ul>
  </aside>
  <main class="main-content">
    {@render children()}
  </main>
</div>
