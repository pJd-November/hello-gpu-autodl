(() => {
  "use strict";
  const onList = () => /^\/console\/instance(?:\/list)?\/?$/.test(location.pathname);
  function pageKey() {
    const page = new URL(location.href);
    page.searchParams.delete("_random_");
    return page.href;
  }
  const ui = createGpuPanel();
  const {target, toggle, manual, detail} = ui;
  const interval = 45000;
  let job = null;
  let ready = false;
  let claiming = false;
  let timer, next = 0, lastOptions = null;
  let result = false;
  const originalTitle = document.title;
  const activeState = /运行中|已开机|开机中|启动中/;
  const stopped = state => /^(已关机|关机|已停止|已关闭)(?!中)/.test(state) &&
    !/运行中|开机中|启动中|维护|故障|异常|释放中|排队中|已预约/.test(state);
  const splitTokens = value => value.split(/[^a-zA-Z0-9_-]+/).filter(Boolean);
  const idFormat = /^[a-zA-Z0-9_-]{6,80}$/;
  const time = ms => new Date(ms).toLocaleTimeString("zh-CN", {hour12:false});
  async function send(message) {
    const reply = await chrome.runtime.sendMessage(message);
    if (reply?.error) throw new Error("Extension storage unavailable");
    return reply;
  }

  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility === "visible";
  const all = (parent, selector) => Array.from(parent.querySelectorAll(selector)).filter(visible);
  const label = el => el.innerText.replace(/\s/g, "");
  const enabled = el => !el.closest(':disabled,.is-disabled,.disabled,[aria-disabled=true],.is-loading') &&
    getComputedStyle(el).pointerEvents !== "none";
  const dialogs = () => all(document, '.el-dialog,.el-message-box,.el-popconfirm,[role=dialog],[role=alertdialog]')
    .filter(el => !el.parentElement.closest('.el-dialog,.el-message-box,[role=dialog],[role=alertdialog]'));
  const alerts = () => all(document, '.el-message,.el-notification,[role=alert]');
  const shortage = /(?:GPU|显卡|算力|库存|资源).{0,12}(?:不足|已满|已被占用|已租完|售罄)|(?:暂无|没有|无)空闲(?:的)?(?:GPU|显卡)|空闲(?:GPU|显卡)[:：]?0(?!\d)/i;
  const warning = /频繁|限流|验证|余额|欠费|调价|变价|价格变动|涨价|异常|风控|登录|重试次数/;
  const buttons = 'button,a,[role=button],.el-button,.el-link,.el-dropdown-link';
  const startLabel = /^(?:开机|正常开机|有卡开机|GPU开机)$/i;


  function rows() {
    return all(document, ".instance-table .el-table__body-wrapper tr,.instance-table tbody tr.el-table__row")
      .filter(row => !row.closest(".el-table__fixed,.el-table__fixed-right") && row.cells.length >= 3);
  }

  // Do not resolve a name, prefix or SSH port as an instance ID.
  function instanceId(row) {
    const cell = row.cells[0].innerText.trim();
    const tagged = cell.match(/(?:^|\n)(?:实例\s*)?ID(?:\s*[:：]\s*|\s+)([^\n]+)/i);
    const lines = tagged ? [tagged[1]] : cell.split(/\r?\n/);
    if (/…|\.\.\./.test(lines[0])) return null;
    const candidates = lines.filter(line => !/…|\.\.\./.test(line))
      .flatMap(splitTokens).filter(value => idFormat.test(value));
    const structured = candidates.filter(value => /^[a-z0-9]{4,}(?:-[a-z0-9]{4,})+$/i.test(value) && /\d/.test(value));
    if (structured.length === 1) return structured[0];
    if (candidates.length !== 1 || !splitTokens(lines[0]).includes(candidates[0])) return null;
    return tagged || /\d/.test(candidates[0]) ? candidates[0] : null;
  }

  function findRow(id) {
    if (!id) return null;
    const matches = rows().filter(row => instanceId(row) === id);
    return matches.length === 1 ? matches[0] : null;
  }

  function selected() {
    return target.value === "!" ? manual.value.trim() : target.value;
  }

  function updateOptions() {
    if (job || claiming || !ready) return;
    const list = rows();
    const ids = list.map(instanceId);
    const choices = list.flatMap((row, i) => {
      const id = ids[i];
      if (!id || ids.indexOf(id) !== ids.lastIndexOf(id) || !stopped(label(row.cells[1]))) return [];
      const spec = row.cells[2].innerText.trim().split("\n")[0].slice(0, 24);
      return [{id, title: id + (spec ? " · " + spec : "")}];
    });
    const signature = JSON.stringify(choices);
    if (lastOptions !== signature) {
      const old = target.value;
      const hint = choices.length ? "请选择一台实例" : "未识别到可选的关机实例";
      target.replaceChildren(new Option(hint, ""));
      for (const item of choices) target.add(new Option(item.title, item.id));
      target.add(new Option("手动输入完整 ID", "!"));
      if (old === "!" || choices.some(item => item.id === old)) target.value = old;
      else if (choices.length === 1 && !old) target.value = choices[0].id;
      lastOptions = signature;
    }
    manual.hidden = target.value !== "!";
    const row = findRow(selected());
    toggle.disabled = !row || !stopped(label(row.cells[1]));
    if (!result) {
      detail.textContent = !manual.hidden && toggle.disabled ? "请核对完整 ID，目标必须在当前页且处于关机状态。" :
        !choices.length ? "请打开普通容器实例列表，检查关机状态及分页。" :
        "缺卡时每 45 秒刷新一次。请保留此标签页，让电脑保持唤醒。";
    }
  }
  function change() {
    result = false;
    ui.status.textContent = "选择实例";
    updateOptions();
  }
  target.onchange = manual.oninput = change;

  function stop(reason, status = "已停止") {
    clearTimeout(timer);
    if (job) send({type:"finish", key:job.key}).catch(() => {});
    job = null;
    next = 0;
    result = true;
    ui.setup.hidden = false;
    ui.progress.hidden = true;
    ui.status.textContent = status;
    ui.foldPanel(false);
    toggle.classList.remove("stop");
    toggle.textContent = "开始等卡";
    detail.textContent = reason;
    document.title = "【" + status + "】" + reason;
    updateOptions();
  }

  function tick() {
    if (!job) return;
    const left = Math.ceil((next - Date.now()) / 1000);
    const waiting = next && next < job.end;
    ui.clock.textContent = waiting ? Math.max(0, left) + " 秒后刷新" : next ? "即将到期" : "正在核对状态";
    ui.count.textContent = "第 " + job.round + " 次检查 · " + time(job.end) + " 截止";
    ui.status.textContent = next ? "等待 GPU" : "检查中";
  }

  function valid() {
    if (!job) return false;
    if (pageKey() !== job.url || Date.now() >= job.end) {
      stop("页面已切换或等待到期，已停止。请核对实例状态。");
      return false;
    }
    return true;
  }

  function later(fn, delay) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (valid()) fn();
    }, Math.min(delay, Math.max(0, job.end - Date.now())));
  }

  function retry(shortageBox = null) {
    next = Date.now() + interval;
    detail.textContent = shortageBox ? "缺卡提示会在刷新时关闭，无需点击弹窗。" : "GPU 暂不可用，保留此标签页即可。";
    tick();
    later(async () => {
      const current = job;
      const boxes = dialogs();
      if (boxes.some(el => el !== shortageBox || !shortage.test(label(el)) || warning.test(label(el))) ||
          alerts().some(el => !shortage.test(label(el)) || warning.test(label(el)))) {
        return stop("页面有提示，已停止。请手动检查。");
      }
      try {
        if (await send({type:"save", key:current.key, task:{...current, round:current.round + 1}})) {
          if (job === current && valid()) return location.reload();
          await send({type:"finish", key:current.key});
        }
      } catch { /* extension was disabled or reloaded */ }
      if (job === current) stop("无法保存本次等待状态，已停止。");
    }, interval);
  }

  // Only retry an explicit capacity failure. An ambiguous submission may already be billable.
  function observe(until, confirmed = false) {
    const row = findRow(job.id);
    const state = row && label(row.cells[1]);
    if (state && activeState.test(state)) {
      return stop("已停止重试，请核对运行状态和计费。", state.match(activeState)[0]);
    }
    const boxes = dialogs();
    const notices = alerts().map(label);
    if ([...notices, ...boxes.map(label)].some(t => warning.test(t))) {
      return stop("需要人工处理平台提示，已停止。");
    }
    if (boxes.length) {
      const box = boxes[0];
      const msg = label(box);
      if (boxes.length === 1 && shortage.test(msg) && !/已提交|排队中|预约成功|开机中/.test(msg)) {
        // Do not click through alternatives such as cloning or CPU mode.
        return retry(box);
      }
      const choices = all(box, buttons).filter(el => enabled(el) && /^(确定|确认|确认开机|确定开机|正常开机|有卡开机|开机)$/.test(label(el)));
      if (!confirmed && !notices.length && boxes.length === 1 && choices.length === 1 && row &&
          /开机/.test(msg) && !/无卡|释放|迁移|克隆|购买|续费|重启|关机|删除|切换|变更|升配|降配/.test(msg) &&
          !shortage.test(msg) && splitTokens(box.innerText).includes(job.id)) {
        choices[0].click();
        return later(() => observe(until, true), 1200);
      }
      return stop("弹窗需人工核对，请在平台上处理。已停止自动操作。");
    }
    if (notices.length === 1 && shortage.test(notices[0]) && !/已提交|排队中|预约成功|开机中/.test(notices[0])) return retry();
    if (notices.length || Date.now() >= until) return stop("已点击开机，请核对控制台结果。未重复提交。");
    later(() => observe(until, confirmed), 400);
  }

  function check(until) {
    if (!valid()) return;
    const row = findRow(job.id);
    if (!row || all(document, ".instance-table .el-loading-mask").length) {
      if (Date.now() < until) return later(() => check(until), 500);
      return stop("未找到唯一匹配行，请检查完整 ID、当前分页和页面布局。");
    }
    if (dialogs().length || alerts().length) return stop("请先处理页面提示，再开始。");
    if (warning.test(label(row.cells[1]))) return stop("请核对页面提示，已停止。");
    const state = label(row.cells[1]);
    if (activeState.test(state)) return stop("已停止重试，请核对运行状态和计费。", state.match(activeState)[0]);
    if (!stopped(state)) {
      return stop("实例状态不符合开机条件，已停止。请核对控制台。");
    }
    const actions = all(row.cells[row.cells.length - 1], buttons).filter(el => startLabel.test(label(el)));
    if (actions.length > 1) return stop("开机按钮不唯一，请手动核对。");
    if (shortage.test(state + label(row.cells[2])) || (actions.length && !enabled(actions[0]))) return retry();
    if (!actions.length) return stop("未识别开机按钮，请手动检查页面。");
    detail.textContent = "已点击开机，正在核对结果。";
    actions[0].click();
    later(() => observe(Date.now() + 12000), 350);
  }


  function begin(task) {
    job = task;
    ui.foldPanel(false);
    ui.setup.hidden = true;
    ui.progress.hidden = false;
    ui.id.textContent = task.id;
    toggle.disabled = false;
    toggle.textContent = "停止等待";
    toggle.classList.add("stop");
    detail.textContent = "正在核对实例…";
    document.title = originalTitle;
    tick();
    check(Date.now() + 15000);
  }

  function syncPage() {
    if (job && valid()) tick();
    ui.host.style.display = onList() ? "block" : "none";
    if (onList() && !job) updateOptions();
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type === "busy") respond(job?.key ?? null);
    if (message.type === "show") {
      if (onList()) ui.foldPanel(false);
      respond(onList());
    }
  });

  toggle.onclick = async event => {
    if (!event.isTrusted || !ready || claiming) return;
    if (job) return stop("已停止等待。已提交的开机请求请到控制台核对。");
    const id = selected();
    const row = findRow(id);
    if (!onList() || !idFormat.test(id) || !row || !stopped(label(row.cells[1]))) {
      return stop("实例已变化，请重新选择。");
    }
    const url = pageKey();
    const minutes = Number(ui.limit.value);
    if (!confirm("为 " + id + " 尝试有卡开机？\n\n请先核对控制台价格。开机后按平台价格计费，不自动关机。\n最长等待 " + minutes + " 分钟，缺卡时每 45 秒刷新一次。")) return;
    const task = {id, url, end: Date.now() + minutes * 60000, round:1, key:crypto.randomUUID()};
    claiming = true;
    toggle.disabled = true;
    try {
      const ok = await send({type:"claim", key:task.key, end:task.end});
      claiming = false;
      if (!ok) return stop("已有等卡任务。点击浏览器工具栏的 Hello GPU 图标返回该页面。");
      begin(task);
    } catch {
      claiming = false;
      stop("无法连接扩展，请刷新页面后重试。");
    }
  };

  syncPage();
  setInterval(syncPage, 1000);
  window.addEventListener("pagehide", () => { clearTimeout(timer); });
  window.addEventListener("pageshow", event => {
    if (event.persisted && job) stop("页面已离开，等卡已停止。");
  });
  send({type:"take", reload:performance.getEntriesByType("navigation")[0]?.type === "reload",
    url:pageKey()}).then(task => {
    ready = true;
    if (task && onList()) begin(task);
    else syncPage();
  }).catch(() => stop("扩展连接失败，请刷新页面。"));
})();
