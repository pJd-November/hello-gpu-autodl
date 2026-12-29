function createGpuPanel() {
  const host = document.createElement("aside");
  host.id = "hello-gpu";
  host.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483646";
  const root = host.attachShadow({mode:"closed"});
  root.innerHTML = `
    <style>
      * { box-sizing:border-box }
      [hidden] { display:none!important }
      section { width:min(330px, calc(100vw - 32px)); background:#fff; color:#19294a;
        border:1px solid #d5dff1; border-radius:18px; overflow:hidden;
        box-shadow:0 8px 36px #162c5926; font:14px/1.55 system-ui,"Microsoft YaHei",sans-serif }
      header { display:flex; align-items:center; gap:9px; background:#15244b; color:white;
        padding:12px 16px; font-size:17px; letter-spacing:.2px }
      header small { color:#bdd7ff; font-size:13px }
      button,select,input { font:inherit; color:inherit; border-radius:9px }
      button,select { cursor:pointer }
      button { border:0; padding:10px; font-weight:600 }
      button:focus-visible,select:focus-visible,input:focus-visible { outline:3px solid #5d97ff }
      #fold { margin-left:auto; background:#ffffff18; color:white; padding:0; width:28px; height:28px }
      main { padding:16px; max-height:calc(100vh - 100px); overflow:auto }
      label { display:block; font-weight:600; margin-bottom:6px }
      select,input { width:100%; border:1px solid #bbc9e3; padding:9px; background:white; margin-bottom:10px }
      #limit { width:116px; padding:6px; margin:0 }
      .line { display:flex; align-items:center; justify-content:space-between; margin:3px 0 12px }
      .line label { margin:0 }
      p { margin:0; overflow-wrap:anywhere }
      #detail { color:#485a78; font-size:13px }
      #progress { margin-bottom:12px; padding:12px; background:#eef4ff; border-radius:10px }
      #clock { font-size:23px; font-weight:650; font-variant-numeric:tabular-nums }
      #id { font:13px/1.5 monospace; overflow-wrap:anywhere }
      #toggle { background:#2455d8; color:white; width:100%; margin:12px 0 8px; font-size:15px }
      #toggle:not(:disabled):hover { background:#193faa }
      #toggle.stop { background:#b82a37 }
      #toggle.stop:not(:disabled):hover { background:#911f2e }
      #toggle:disabled { background:#e2e8f3; color:#485a78; cursor:default }
      #bill { text-align:center; font-size:12px; color:#87511b }
      section.mini { width:auto; border-radius:14px }
      .mini main { display:none }
      .mini header { padding:8px 12px }
    </style>
    <section aria-label="Hello GPU 等卡助手">
      <header>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M7 2v20m5-20v20m5-20v20M2 7h20M2 12h20M2 17h20" stroke="#8ac5ff" stroke-width="2.4" stroke-linecap="round"/>
          <rect x="4" y="4" width="16" height="16" rx="4" fill="#8ac5ff"/>
          <path d="M8 8v2m8-2v2m-8 4q4 5 8 0" stroke="#15244b" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
        <b>Hello GPU</b><small id="status">选择实例</small>
        <button id="fold" aria-label="收起助手" aria-expanded="true">−</button>
      </header>
      <main>
        <div id="setup">
          <label for="target">要开机的实例</label>
          <select id="target"></select>
          <input id="manual" placeholder="粘贴第一列的完整实例 ID" aria-label="完整实例 ID" maxlength="80" hidden>
          <div class="line">
            <label for="limit">最长等待</label>
            <select id="limit">
              <option value="15">15 分钟</option><option value="30">30 分钟</option>
              <option value="60" selected>1 小时</option><option value="120">2 小时</option>
            </select>
          </div>
        </div>
        <div id="progress" hidden>
          <p id="id"></p><p id="clock"></p><p id="count"></p>
        </div>
        <p id="detail" role="status"></p>
        <button id="toggle" disabled>开始等卡</button>
        <p id="bill">开机后按平台价格计费，不自动关机</p>
      </main>
    </section>`;
  const get = selector => root.querySelector(selector);
  const ui = {host};
  for (const node of root.querySelectorAll("[id]")) ui[node.id] = node;
  ui.foldPanel = collapsed => {
    get("section").classList.toggle("mini", collapsed);
    ui.fold.textContent = collapsed ? "+" : "−";
    ui.fold.setAttribute("aria-expanded", String(!collapsed));
    ui.fold.setAttribute("aria-label", collapsed ? "展开助手" : "收起助手");
  };
  ui.fold.onclick = () => ui.foldPanel(!get("section").classList.contains("mini"));
  document.body.append(host);
  return ui;
}
