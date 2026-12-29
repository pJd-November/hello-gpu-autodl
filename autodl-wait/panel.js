function createGpuPanel() {
  const host = document.createElement("aside");
  host.id = "hello-gpu";
  host.style.cssText = "all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483646";
  const root = host.attachShadow({mode:"closed"});
  root.innerHTML = `
    <style>
      * { box-sizing:border-box }
      [hidden] { display:none!important }
      section { width:min(364px, calc(100vw - 32px)); background:#fff; color:#19294a;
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
      #limit,#interval { width:116px; padding:6px; margin:0 }
      #identity { margin:-3px 0 9px; color:#485a78; font-size:12px; overflow-wrap:anywhere }
      #annotate { background:#edf3ff; color:#1949ba; font-size:12px; padding:3px 6px }
      #pool small { display:block; color:#485a78; margin-left:19px }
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
      summary { cursor:pointer; color:#1949ba; font-weight:600; margin-bottom:8px }
      details { font-size:13px; margin:5px 0 10px }
      #pool,#blocked { max-height:155px; overflow:auto }
      .pick { display:flex; gap:6px; padding:6px 1px; align-items:center; border-top:1px solid #dce4f4 }
      .pick label { flex:1; margin:0; cursor:pointer; overflow-wrap:anywhere; font-weight:500 }
      .pick input { width:auto; margin:0 6px 0 0 }
      .pick button { padding:5px; font-size:12px; color:#9b2532; background:#fff0f1 }
      .filters { display:flex; gap:6px }
      .filters input,.filters select { font-size:13px; min-width:0; padding:6px }
      #deny { color:#8a3044; font-size:12px; background:#fff0f1; padding:3px 7px }
      #hint { color:#47597c; margin-bottom:6px }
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
          <div class="line"><label for="target">要开机的实例</label><button id="deny">拉黑此台</button></div>
          <div id="single">
            <select id="target"></select>
            <input id="manual" placeholder="粘贴第一列的完整实例 ID" aria-label="完整实例 ID" maxlength="80" hidden>
            <div class="line" id="identity" hidden><span id="selectionInfo"></span><button id="annotate">标注 CUDA</button></div>
          </div>
          <details id="multi">
            <summary>多台候选 · 只开一台</summary>
            <input id="gpu" placeholder="GPU 型号，如 3090, 4090D" aria-label="候选 GPU 型号">
            <div class="filters">
              <select id="compare" aria-label="CUDA 匹配方式"><option value="min">CUDA 至少</option><option value="eq">CUDA 等于</option></select>
              <input id="cuda" placeholder="如 12.1" aria-label="CUDA 版本">
            </div>
            <p id="hint">留空不限。筛选时跳过未标版本的实例，可在单台模式标注 CUDA。</p>
            <div id="pool"></div>
          </details>
          <details id="black"><summary id="blackTitle">黑名单管理</summary>
            <div id="blocked"></div>
            <input id="badId" placeholder="完整实例 ID（含运行中的机器）" aria-label="手动拉黑 ID">
            <button id="blockId">添加到黑名单</button>
          </details>
          <details id="pair"><summary>连接桌面端训练（可选）</summary>
            <input id="code" autocomplete="off" placeholder="粘贴桌面端一次性配对码" aria-label="配对码">
          </details>
          <div class="line">
            <label for="limit">最长等待</label>
            <select id="limit">
              <option value="15">15 分钟</option><option value="30">30 分钟</option>
              <option value="60" selected>1 小时</option><option value="120">2 小时</option>
              <option value="240">4 小时</option><option value="480">8 小时</option>
              <option value="720">12 小时</option><option value="1440">24 小时</option>
            </select>
          </div>
          <div class="line">
            <label for="interval">缺卡重试间隔</label>
            <select id="interval">
              <option value="15">15 秒</option><option value="30">30 秒</option>
              <option value="45" selected>45 秒</option><option value="60">60 秒</option>
              <option value="120">120 秒</option>
            </select>
          </div>
        </div>
        <div id="progress" hidden>
          <p id="id"></p><p id="clock"></p><p id="count"></p>
        </div>
        <p id="detail" role="status"></p>
        <button id="toggle" disabled>开始等卡</button>
        <p id="bill">开机后计费，关机策略由桌面端单独设置</p>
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
