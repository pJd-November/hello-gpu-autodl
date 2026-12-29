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
        cursor:grab; user-select:none; touch-action:none; padding:12px 16px; font-size:17px; letter-spacing:.2px }
      header:active { cursor:grabbing }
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
      #outcome { background:#fff2de; color:#803909; padding:10px; margin-bottom:8px; font-size:13px; border-radius:10px }
      #history { margin:0 0 10px; padding:9px; background:#f1f5ff; border-radius:10px }
      #history summary { margin:0 }
      #events { white-space:pre-wrap; overflow-wrap:anywhere; max-height:124px; overflow:auto; color:#213b6e;
        font:12px/1.65 "Microsoft YaHei UI",sans-serif; margin:6px 0; font-variant-numeric:tabular-nums }
      #diagnose { padding:4px 8px; color:#1949ba; background:#dfeaff }
      #report { width:100%; resize:vertical; font:12px/1.5 monospace }
      #raceNote { font-size:12px }
      #progress { margin-bottom:12px; padding:12px; background:#eef4ff; border-radius:10px }
      #clock { font-size:23px; font-weight:650; font-variant-numeric:tabular-nums }
      #id { font:13px/1.5 monospace; overflow-wrap:anywhere }
      #toggle { background:#2455d8; color:white; width:100%; margin:12px 0 8px; font-size:15px }
      #toggle:not(:disabled):hover { background:#193faa }
      #toggle.stop { background:#b82a37 }
      #toggle.stop:not(:disabled):hover { background:#911f2e }
      #toggle:disabled { background:#e2e8f3; color:#485a78; cursor:default }
      #bill { text-align:center; font-size:12px; color:#87511b }
      section.mini { width:max-content; max-width:calc(100vw - 32px); border-radius:14px }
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
      #aiPlan { display:block; width:100%; resize:vertical; padding:8px; border:1px solid #bbc9e3; border-radius:9px;
        color:#19294a; background:#f4f7ff; font:13px/1.5 Consolas,monospace; margin:6px 0 }
      #aiImport { padding:7px 10px; background:#2455d8; color:white }
      #aiMessage { color:#485a78; margin-top:6px }
      #market { font-size:13px }
      #market .line input { width:125px; margin:0; padding:6px }
      #market p,#intro { color:#47597c; margin:0 0 9px }
      #market .charge,#receipt { padding:9px; border-radius:9px; background:#fff1de; color:#823f12 }
      #charge { width:auto; vertical-align:middle; margin:0 6px 0 0 }
      #readForm,#review { color:#1949ba; background:#edf3ff; padding:6px; margin:5px 0 }
      #receipt { font-size:13px; margin-bottom:10px }
      #hint { color:#47597c; margin-bottom:6px }
    </style>
    <section aria-label="Hello GPU 等卡助手">
      <header title="按住拖动，双击回到右下角">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M7 2v20m5-20v20m5-20v20M2 7h20M2 12h20M2 17h20" stroke="#8ac5ff" stroke-width="2.4" stroke-linecap="round"/>
          <rect x="4" y="4" width="16" height="16" rx="4" fill="#8ac5ff"/>
          <path d="M8 8v2m8-2v2m-8 4q4 5 8 0" stroke="#15244b" stroke-width="1.8" stroke-linecap="round"/>
        </svg>
        <b>Hello GPU</b><small id="status">选择实例</small>
        <button id="fold" aria-label="收起助手" aria-expanded="true">−</button>
      </header>
      <main>
        <p id="outcome" role="status" hidden></p>
        <details id="history" hidden>
          <summary>运行日志</summary>
          <div id="events" role="log"></div>
          <button id="diagnose">复制诊断信息</button> <small id="copied"></small>
          <textarea id="report" hidden readonly rows="4" aria-label="诊断信息"></textarea>
        </details>
        <div id="setup">
          <div id="receipt" hidden><p id="receiptText"></p><button id="review">已核对实例列表，解除下单锁</button></div>
          <select id="mode" aria-label="任务类型">
            <option value="wait">原实例等卡</option>
            <option value="clone">自动克隆 · 选择克隆内容</option>
            <option value="rent">自动租新卡 · 基础镜像</option>
          </select>
          <details id="aiBox">
            <summary>AI 配置 · 从工作台导入</summary>
            <p>打开 HelloGPU.exe → AI 帮我配置 → 复制选卡配置。这里只粘贴选卡 JSON。</p>
            <textarea id="aiPlan" rows="4" maxlength="8192" spellcheck="false" placeholder="粘贴选卡配置，不要粘贴密钥" aria-label="AI 选卡配置"></textarea>
            <button id="aiImport">预览并填入</button>
            <p id="aiMessage" role="status">仅填写，不会自动开机或下单。</p>
          </details>
          <p id="intro" hidden></p>
          <div id="sourceLine" class="line"><label id="sourceTitle" for="target">要开机的实例</label><button id="deny">拉黑此台</button></div>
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
          <div id="market" hidden>
            <div id="fallback">
              <label for="grace">何时克隆</label>
              <select id="grace"><option value="0">直接找新主机</option><option value="both">原机和新主机同时等卡</option><option value="5">先尝试开原机 5 分钟</option><option value="15">先尝试开原机 15 分钟</option><option value="30">先尝试开原机 30 分钟</option></select>
              <p id="raceNote" hidden>同轮优先原机，按原机报价。以下筛选和限价针对新机。助手会打开辅助标签页。</p>
            </div>
            <div id="cloneOptions">
              <label for="cloneDisks">克隆内容</label>
              <select id="cloneDisks">
                <option value="both">系统盘 + 数据盘（默认）</option>
                <option value="system">仅系统盘 · 不复制数据盘</option>
              </select>
              <p id="diskHint"></p>
            </div>
            <div id="newImage">
              <p>在网页选地区、型号、卡数和基础镜像，再点下方按钮。也可直接填写。</p>
              <button id="readForm">读取网页选择</button>
              <label for="region">地区</label><input id="region" placeholder="北京A区">
              <label for="imagePath">基础镜像 · 四级完整路径</label>
              <input id="imagePath" placeholder="框架 / 版本 / Python 环境 / CUDA">
            </div>
            <label for="models">GPU 型号 · 多个用逗号隔开</label>
            <input id="models" placeholder="如 3090, 4090D">
            <div class="line"><label for="cards">卡数</label><input id="cards" type="number" min="1" max="8" value="1"></div>
            <div class="line"><label for="cap">整机上限（元/时）</label><input id="cap" placeholder="必填" inputmode="decimal"></div>
            <details id="extra"><summary>显存、CUDA、排除主机和扩容</summary>
              <div class="line"><label for="memory">每卡最少显存 GB</label><input id="memory" inputmode="numeric" placeholder="不限"></div>
              <div class="line"><label for="driver">驱动至少支持 CUDA</label><input id="driver" placeholder="如 12.1"></div>
              <label for="avoid">排除主机 · 当前地区，逗号分隔</label><input id="avoid" placeholder="如 360机, 117机">
              <div id="storage" class="line"><label for="daily">扩容上限（元/日）</label><input id="daily" inputmode="decimal" placeholder="留空自动取消"></div>
            </details>
            <label class="charge"><input id="charge" type="checkbox" autocomplete="off">允许本次自动下单并开机（会计费）</label>
            <p>不勾选只预演。新实例需另行连接工作台。</p>
          </div>
          <div class="line" id="limitLine">
            <label for="limit">最长等待</label>
            <select id="limit">
              <option value="15">15 分钟</option><option value="30">30 分钟</option>
              <option value="60" selected>1 小时</option><option value="120">2 小时</option>
              <option value="240">4 小时</option><option value="480">8 小时</option>
              <option value="720">12 小时</option><option value="1440">24 小时</option>
            </select>
          </div>
          <div class="line" id="intervalLine">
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
  enablePanelDrag(host, get("header"));
  return ui;
}

function enablePanelDrag(host, header) {
  let position, drag, moved = false;
  function place() {
    if (!position) {
      Object.assign(host.style, {left:"auto",top:"auto",right:"16px",bottom:"16px"});
      return;
    }
    const x = Math.max(0, Math.min(position.x, innerWidth - host.offsetWidth));
    const y = Math.max(0, Math.min(position.y, innerHeight - host.offsetHeight));
    Object.assign(host.style, {left:x+"px",top:y+"px",right:"auto",bottom:"auto"});
  }
  function save() {
    moved = true;
    chrome.storage?.local?.set({panelPosition:position || null}).catch(()=>{});
  }
  chrome.storage?.local?.get("panelPosition").then(({panelPosition:p})=>{
    if (!moved && !drag && Number.isFinite(p?.x) && Number.isFinite(p?.y)) {
      position = p;
      place();
    }
  }).catch(()=>{});
  header.onpointerdown = e => {
    if (!e.isPrimary || e.button!==0 || e.target.closest("button")) return;
    const box = host.getBoundingClientRect();
    drag = {id:e.pointerId,dx:e.clientX-box.left,dy:e.clientY-box.top};
    header.setPointerCapture(e.pointerId);
  };
  header.onpointermove = e => {
    if (drag?.id!==e.pointerId) return;
    position = {x:e.clientX-drag.dx,y:e.clientY-drag.dy};
    place();
  };
  header.onlostpointercapture = e => {
    if (drag?.id!==e.pointerId) return;
    drag = null;
    save();
  };
  header.ondblclick = e => {
    if (e.target.closest("button")) return;
    position = null;
    place();
    save();
  };
  window.addEventListener("resize",place);
  new ResizeObserver(place).observe(host);
}
