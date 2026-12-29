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
  const delayMs = () => [15,30,45,60,120].includes(Number(ui.interval.value)) ? Number(ui.interval.value)*1000 : 45000;
  const duration = minutes => minutes < 60 ? minutes + " 分钟" : (minutes / 60) + " 小时";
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
  const time = ms => {
    const end = new Date(ms);
    return (end.toDateString() === new Date().toDateString() ? "" : "明天 ") +
      end.toLocaleTimeString("zh-CN", {hour12:false});
  };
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
  const alerts = () => all(document, '.el-message,.el-notification,[role=alert]').filter(a =>
    !a.closest(".el-alert") || /登录|验证|限流|频繁|余额不足|欠费|调价|价格变动|操作受限|错误|失败/.test(label(a)));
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


  let rules = [], notes = [], poolKey = "";
  const picks = new Set();
  const banned = id => rules.some(r => r.id === id);
  function filters() {
    return {gpu:ui.gpu.value.trim(), cuda:ui.cuda.value.trim(), compare:ui.compare.value};
  }
  function hints(cell) {
    const parts = [cell.innerText];
    for (const node of [cell, ...cell.querySelectorAll("[title],[aria-label],[aria-describedby],[data-tooltip]")]) {
      for (const attr of ["title", "aria-label", "data-tooltip"]) parts.push(node.getAttribute(attr));
      for (const ref of (node.getAttribute("aria-describedby") || "").split(/\s+/)) {
        const tip = ref && document.getElementById(ref);
        if (tip && tip.matches('[role="tooltip"],.el-popper,.el-tooltip__popper')) parts.push(tip.textContent);
      }
    }
    return parts.filter(Boolean).join("\n");
  }

  function machineName(row) {
    const pattern = /([\u4e00-\u9fffA-Za-z0-9-]{1,12}区)\s*(?:[/／|·-]\s*)?(?:主机(?:编号)?[:：]?\s*)?([A-Za-z0-9-]+)\s*(?:号)?机/;
    for (const cell of [row.cells[0], row.cells[2]]) {
      const found = hints(cell).match(pattern);
      if (found) return found[1] + "/" + found[2] + "机";
    }
    return "";
  }

  function specs(row) {
    const spec = row.cells[2].innerText.trim();
    const model = spec.split(/\n|CUDA/i)[0].trim().replace(/^GPU\s*[:：]\s*/i, "")
      .replace(/\s*[*×x]\s*(\d+)\s*(?:张|卡)/i, " * $1卡").slice(0, 60);
    const text = Array.from(row.cells).slice(1,-1).map(hints).join("\n");
    const versions = new Set(Array.from(text.matchAll(/\bCUDA\s*(?:(?:最高|最大|版本|支持|上限|可用|version|max|supported|up to|驱动|[:：=≤≥<>v()（）])\s*){0,10}(\d{1,2}\.\d{1,2})(?!\d)/gi), m => m[1]));
    const marked = notes.find(note => note.id === instanceId(row))?.version;
    // Conflicting page values cannot be safely used for automatic filtering.
    const cuda = versions.size === 1 ? [...versions][0] : versions.size === 0 ? marked : "";
    return {model, cuda, source:versions.size > 1 ? "页面版本冲突" :
      versions.size === 1 ? "页面" : marked ? "手动" : "未标注"};
  }

  function describe(row) {
    const id = instanceId(row);
    const {model, cuda, source} = specs(row);
    const machine = machineName(row);
    const title = machine ? machine + "/" + model : id + " · " + model;
    const info = (machine ? id + " · " : "") + (cuda ? "CUDA " + cuda + (source === "手动" ? "（手动）" : "") : "CUDA " + source);
    return {id, title, info, source};
  }

  const display = id => {
    const row = findRow(id);
    return row ? describe(row).title : id;
  };

  ui.annotate.onclick = async e => {
    const id = selected();
    if (!e.isTrusted || !findRow(id) || banned(id)) return;
    const note = notes.find(x => x.id === id);
    const value = prompt("为 " + id + " 标注已核实的驱动支持上限，如 12.4。留空清除。页面有明确版本时以页面为准。", note?.version || "");
    if (value === null) return;
    const version = value.trim();
    if (version && !/^\d{1,2}\.\d{1,2}$/.test(version)) return alert("请按 12.4 这样的格式输入");
    try {
      notes = await send({type:"cudaNotes", id, version});
      change();
    } catch { alert("标注保存失败，请刷新后重试。"); }
  };

  function fits(row, rule) {
    const {model, cuda} = specs(row);
    if (rule.gpu) {
      const compact = s => s.toUpperCase().replace(/\s+/g, "");
      const names = rule.gpu.split(/[,，]/).map(compact).filter(Boolean);
      const text = compact(model).replace(/^(?:NVIDIA)?(?:GEFORCE)?(?:RTX|GTX)?/, "");
      if (!names.some(n => {
        const name = n.replace(/^(?:NVIDIA)?(?:GEFORCE)?(?:RTX|GTX)?/, "");
        return name && text.startsWith(name) && !/[A-Z0-9]/.test(text.charAt(name.length));
      })) return false;
    }
    if (!rule.cuda) return true;
    if (!cuda || !/^\d{1,2}\.\d{1,2}$/.test(rule.cuda)) return false;
    const version = s => Number(s.split(".")[0]) * 1000 + Number(s.split(".")[1]);
    return rule.compare === "eq" ? version(cuda) === version(rule.cuda) : version(cuda) >= version(rule.cuda);
  }
  function eligible(id, rule) {
    const row = findRow(id);
    return row && !banned(id) && stopped(label(row.cells[1])) && fits(row, rule);
  }
  function selection() {
    return ui.multi.open ? [...picks].filter(id => eligible(id, filters())) :
      (eligible(selected(), {}) ? [selected()] : []);
  }
  async function editRule(id, remove=false) {
    if (!idFormat.test(id)) return alert("请输入完整实例 ID");
    const reason = remove ? "" : prompt("拉黑 " + id + "，可备注原因", "JupyterLab 无法打开");
    if (reason === null) return;
    try {
      const row = findRow(id);
      const machine = row ? machineName(row) : "";
      rules = await send({type:"rules", id, remove, reason, machine});
      picks.delete(id);
      ui.badId.value = "";
      poolKey = "";
      change();
    } catch { alert("保存失败，请检查扩展状态。"); }
  }
  function entry(parent, text, button, action) {
    const line = document.createElement("div");
    line.className = "pick";
    const caption = document.createElement("label");
    caption.textContent = text;
    const btn = document.createElement("button");
    btn.textContent = button;
    btn.onclick = e => { if (e.isTrusted) action(); };
    line.append(caption, btn);
    parent.append(line);
    return caption;
  }
  function drawPool(choices) {
    const key = JSON.stringify([choices, rules, filters()]);
    if (key === poolKey) return;
    poolKey = key;
    ui.pool.replaceChildren();
    ui.blocked.replaceChildren();
    ui.blackTitle.textContent = "黑名单管理（" + rules.length + "）";
    for (const rule of rules) {
      entry(ui.blocked, rule.id + (rule.machine ? " · " + rule.machine : "") + " · " + rule.reason, "移除", () => editRule(rule.id, true));
    }
    for (const {id,title,info} of choices) {
      if (!eligible(id, filters())) {
        picks.delete(id);
        continue;
      }
      const caption = entry(ui.pool, title, "拉黑", () => editRule(id));
      const extra = document.createElement("small");
      extra.textContent = info;
      caption.append(extra);
      const box = document.createElement("input");
      box.type = "checkbox";
      box.checked = picks.has(id);
      box.onchange = () => {
        if (box.checked) picks.add(id);
        else picks.delete(id);
        change();
      };
      caption.prepend(box);
    }
    if (!ui.pool.children.length) ui.pool.textContent = "没有符合条件的关机实例。限定 CUDA 时跳过未知版本。";
  }
  ui.deny.onclick = e => { if (e.isTrusted) editRule(selected()); };
  ui.blockId.onclick = e => { if (e.isTrusted) editRule(ui.badId.value.trim()); };
  ui.multi.ontoggle = ui.gpu.oninput = ui.cuda.oninput = ui.compare.onchange = change;

  const journal = createJournal(ui,send);
  const log = journal.write;
  const monitor = createSourceMonitor({ui,send,findRow,all,label,enabled,buttons,dialogs,alerts,shortage,warning,
    activeState,startLabel,splitTokens,onList,pageKey,getJob:()=>job,banned,sourceInfo:id=>market.sourceInfo(id),stop,log});
  const market = createMarket({ui, all, label, enabled, dialogs, alerts, buttons, send, findRow, instanceId,
    machineName, specs, stopped, getRules:()=>rules, pageKey, onList, getJob:()=>job, stop, retry,log,watch:monitor.watch,recover});
  const loadDraft = setupPlanImport({ui,send,market,onList,selected,change,
    available:()=>ready && !job && !claiming, clearPicks:()=>{picks.clear(); poolKey="";}});
  const supported = () => onList() || market.here();
  const refreshReceipt = () => send({type:"receipt"}).then(market.showReceipt).catch(()=>{});
  ui.mode.onchange = () => {
    ui.charge.checked = false;
    ui.multi.open = false;
    ui.grace.value = "0";
    change();
  };
  ui.charge.onchange = change;

  function updateOptions() {
    if (job || claiming || !ready || monitor.observing()) return;
    const list = rows();
    const ids = list.map(instanceId);
    const choices = list.flatMap((row, i) => {
      const id = ids[i];
      if (!id || banned(id) || ids.indexOf(id) !== ids.lastIndexOf(id) || !stopped(label(row.cells[1]))) return [];
      return [describe(row)];
    });
    const titles = choices.map(item => item.title);
    for (const item of choices) {
      if (titles.indexOf(item.title) !== titles.lastIndexOf(item.title)) item.title += " · " + item.id;
    }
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
    const choice = choices.find(item => item.id === selected());
    ui.identity.hidden = !choice;
    ui.selectionInfo.textContent = choice?.info || "";
    ui.annotate.hidden = choice?.source !== "未标注" && !notes.some(n => n.id === selected());
    ui.annotate.textContent = choice?.source === "手动" ? "改标注" : "标注 CUDA";
    drawPool(choices);
    ui.single.hidden = ui.deny.hidden = ui.multi.open;
    ui.deny.disabled = !selected() || banned(selected());
    ui.aiBox.hidden = market.cloning();
    if (market.render(selected())) {
      if (!result) detail.textContent = "请保持电脑唤醒、标签页打开。";
      return;
    }
    toggle.disabled = !selection().length;
    if (!result) {
      detail.textContent = !manual.hidden && toggle.disabled ? "请核对完整 ID，目标必须在当前页且处于关机状态。" :
        !choices.length ? "请打开普通容器实例列表，检查关机状态及分页。" :
        (delayMs() < 30000 ? "间隔较短，可能触发限流。" : "") + "请保持电脑唤醒、标签页打开。";
    }
  }
  function change() {
    result = false;
    ui.status.textContent = ui.mode.value==="wait" ? "选择实例" : "配置任务";
    updateOptions();
  }
  target.onchange = manual.oninput = ui.interval.onchange = change;

  function stop(reason, status = "已停止") {
    clearTimeout(timer);
    if (job) {
      journal.finish(status,reason);
      send({type:"finish", key:job.key}).catch(() => {});
    }
    next = 0;
    result = true;
    if (job) {
      if (job.market) {
        market.restore(job.market);
        refreshReceipt();
      }
      ui.interval.value = String((job.interval || 45000)/1000);
      ui.limit.value = String(job.minutes || 60);
    }
    job = null;
    ui.setup.hidden = false;
    ui.progress.hidden = true;
    ui.status.textContent = status;
    ui.foldPanel(false);
    toggle.classList.remove("stop");
    toggle.textContent = "开始等卡";
    detail.textContent = reason;
    document.title = "【" + status + "】" + reason;
    updateOptions();
    if (!ui.outcome.hidden) {
      ui.outcome.textContent=status+" · "+reason;
      ui.outcome.closest("main").scrollTop=0;
    }
    else if (!ui.market.hidden) ui.detail.scrollIntoView({block:"center"});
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
    if ((pageKey() !== job.url && !(job.transfer && market.cloning())) || Date.now() >= job.end) {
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

  const networkNotice = a => /网络错误|网络超时|请求超时|加载失败|网络连接失败/.test(label(a)) && !warning.test(label(a));
  function recover(why) {
    if (!job || !valid()) return;
    if (job.powerPending || job.orderPending || dialogs().length || alerts().some(a=>!networkNotice(a)))
      return stop("请先核对平台提示和计费，已暂停自动操作。");
    job.transfer=false;
    job.errors=(job.errors || 0)+1;
    log("暂时无法检查 · "+why);
    retry(null,true);
    detail.textContent=why+"。暂未提交，将自动重试。";
  }

  function retry(shortageBox = null, recovering=false) {
    if (!recovering) {
      if (job.market && onList()) job.shortageSeen = true;
      job.errors=0;
    }
    job.sleeping=true;
    const interval = Math.min(180000,(job.interval || 45000)*Math.pow(2,Math.min(3,Math.max(0,(job.errors||0)-1))));
    log((recovering ? "加载重试" : "本轮暂无可用卡")+" · "+interval/1000+" 秒后刷新");
    next = Date.now() + interval;
    detail.textContent = shortageBox ? "缺卡提示会在刷新时关闭，无需点击弹窗。" : "GPU 暂不可用，保留此标签页即可。";
    tick();
    later(async () => {
      const current = job;
      const boxes = dialogs();
      if (boxes.some(el => el !== shortageBox || !shortage.test(label(el)) || warning.test(label(el))) ||
          alerts().some(el => !(recovering && networkNotice(el)) && (!shortage.test(label(el)) || warning.test(label(el))))) {
        return stop("页面有提示，已停止。请手动检查。");
      }
      if (!navigator.onLine) return recover("网络已断开，等待恢复");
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
  async function reportReady(state) {
    const current = job;
    let reason = current.id + " 已停止重试，请核对状态和计费。";
    if (current.code) {
      try {
        if (/无卡/.test(state) || banned(current.id) || !await send({type:"desktop", key:current.key,
            code:current.code, event:"ready", ids:[current.id]})) throw new Error();
        reason = current.id + " 已通知桌面端。请核对训练及计费。";
      } catch { reason = "开机已触发，桌面端未确认。请立即检查训练和计费。"; }
    }
    if (job === current) stop(reason, state.match(activeState)[0]);
  }

  // A tariff-only dialog must be confirmed by the human. Only observe the same row.
  function followManual(until) {
    const row = findRow(job.id);
    if (!row || banned(job.id) || Date.now() >= until) return stop("请核对开机、训练及计费状态。");
    const state = label(row.cells[1]);
    if (activeState.test(state)) return reportReady(state);
    if (alerts().some(a => warning.test(label(a)) || shortage.test(label(a)))) {
      return stop("平台返回提示，未通知桌面端，请检查。");
    }
    later(() => followManual(until), 1000);
  }

  function observe(until, confirmed = false) {
    if (banned(job.id)) return stop("已列入黑名单，请核实是否已开机。");
    const row = findRow(job.id);
    const state = row && label(row.cells[1]);
    if (state && activeState.test(state)) {
      return reportReady(state);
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
      if (job.code && !confirmed && boxes.length === 1 && /开机/.test(msg) &&
          !/无卡|释放|克隆|删除|重启|迁移|切换|购买|续费|关机/.test(msg)) {
        detail.textContent = "请手动核对 ID、价格并确认开机。助手只观察目标行 90 秒。";
        return later(() => followManual(Date.now()+90000), 1000);
      }
      return stop("弹窗需人工核对，请在平台上处理。已停止自动操作。");
    }
    if (notices.length === 1 && shortage.test(notices[0]) && !/已提交|排队中|预约成功|开机中/.test(notices[0])) return retry();
    if (notices.length || Date.now() >= until) return stop("已点击开机，请核对控制台结果。未重复提交。");
    later(() => observe(until, confirmed), 400);
  }

  async function check(until) {
    if (!valid()) return;
    const current = job;
    try {
      rules = await send({type:"rules"});
      if (job !== current || !valid()) return;
      if (job.code && !await send({type:"desktop", key:job.key, event:"check", code:job.code, ids:job.ids})) {
        return stop("桌面端未就绪，核对配对码和候选 ID 后重新开始。");
      }
    } catch { if (job === current) stop("无法核对黑名单或桌面配对，未开机。"); return; }
    if (job !== current || !valid()) return;
    if (job.ids.some(id => {
      const row = findRow(id);
      return row && activeState.test(label(row.cells[1]));
    })) return stop("候选中已有实例启动，已停止其他开机操作。请检查控制台。");
    if (job.market && !onList()) return market.run(job);
    const pool = job.ids.filter(id => eligible(id,job.rule));
    const candidates = pool.slice((job.round-1)%pool.length).concat(pool.slice(0,(job.round-1)%pool.length));
    const available = candidates.find(id => {
      const r = findRow(id);
      return !shortage.test(label(r.cells[1])+label(r.cells[2])) &&
        all(r.cells[r.cells.length-1], buttons).some(b => startLabel.test(label(b)) && enabled(b));
    });
    job.id = available || pool[0];
    ui.id.textContent = job.id ? display(job.id) : "重新核对候选…";
    const row = findRow(job.id);
    if (!row || all(document, ".instance-table .el-loading-mask").length) {
      if (Date.now() < until) return later(() => check(until), 500);
      if (job.market && !banned(job.ids[0]) && (!rows().length || all(document, ".instance-table .el-loading-mask").length)) return recover("来源列表加载超时");
      return stop("没有可用的匹配行，请检查分页、筛选和黑名单。");
    }
    if (job.market && !dialogs().length && alerts().length && alerts().every(networkNotice)) return recover("网络加载失败");
    if (dialogs().length || alerts().length) return stop("请先处理页面提示，再开始。");
    if (warning.test(label(row.cells[1]))) return stop("请核对页面提示，已停止。");
    const state = label(row.cells[1]);
    if (activeState.test(state)) return stop("该实例已运行，未重新提交。请核对状态。");
    if (!stopped(state)) {
      return stop("实例状态不符合开机条件，已停止。请核对控制台。");
    }
    if (job.market?.both) {
      const original=monitor.source(job.market.src);
      if (original.state==="changed" || original.state==="warning") return stop("原机信息变化或存在平台提示，请核对。");
      if (original.state==="ready" && (!job.shortageSeen || /GPU空闲\/总量[:：]?[1-9]/i.test(label(row)))) {
        log("原机开机按钮可用，同轮优先原机");
        if (job.market.dry) return stop("预演发现原机可尝试开机，未点击。","预演通过");
      } else {
        log("原机暂不可用，转入同时检查");
        return market.run(job);
      }
    } else if (job.market && (job.market.dry || !job.market.grace ||
        (job.shortageSeen && Date.now() >= job.switchAt))) return market.run(job);
    const actions = all(row.cells[row.cells.length - 1], buttons).filter(el => startLabel.test(label(el)));
    if (actions.length > 1) return stop("开机按钮不唯一，请手动核对。");
    if (shortage.test(state + label(row.cells[2])) || /GPU空闲\/总量[:：]?0\//i.test(label(row))) return retry();
    if (actions.length && !enabled(actions[0])) {
      if (job.market) return stop("原机按钮不可用且未明确缺卡，未转克隆。请先核对，或选择直接找新主机。");
      return retry();
    }
    if (!actions.length) return stop("未识别开机按钮，请手动检查页面。");
    log("尝试原机开机，等待平台响应");
    detail.textContent = "已点击开机，正在核对结果。";
    actions[0].click();
    later(() => observe(Date.now() + 12000), 350);
  }


  function begin(task) {
    if (task.transfer) {
      task.url = pageKey();
      task.transfer = false;
    }
    job = task;
    job.sleeping=false;
    journal.start(task);
    if (task.market) market.restore(task.market);
    ui.foldPanel(false);
    ui.setup.hidden = true;
    ui.progress.hidden = false;
    ui.id.textContent = task.id ? display(task.id) : "核对新机配置…";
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
    ui.host.style.display = supported() ? "block" : "none";
    if (supported() && !job) updateOptions();
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (["source","owned","detach"].includes(message.type)) return respond(monitor.handle(message));
    if (message.type === "busy") respond(job?.key ?? null);
    if (message.type === "show") {
      if (supported()) ui.foldPanel(false);
      respond(supported());
    }
  });

  toggle.onclick = async event => {
    if (!event.isTrusted || !ready || claiming || monitor.observing()) return;
    if (job) return stop("已停止等待。已提交的开机请求请到控制台核对。");
    if (!supported()) return;
    if (ui.mode.value === "rent" && onList()) {
      location.assign("/create");
      return;
    }
    let spec;
    if (ui.mode.value !== "wait") {
      try { spec = market.configure(selected()); }
      catch (e) { return stop(e.message); }
      if (!spec) return;
    }
    const ids = spec ? (spec.src ? [spec.src.id] : []) : selection();
    const id = ids[0];
    const code = spec ? "" : ui.code.value.trim();
    if (code && !/^[a-f0-9]{24}$/.test(code)) return stop("请粘贴完整桌面配对码，或清空以仅等卡。");
    if (!spec && (!onList() || !ids.length)) {
      return stop("实例已变化，请重新选择。");
    }
    const url = pageKey();
    const minutes = Number(ui.limit.value);
    const interval = delayMs();
    const summary = ids.map(item => display(item) + "  [" + item + "]").join("\n");
    if (!spec && !confirm("只尝试开一台：\n" + summary + (code ? "\n已配对时将执行桌面训练及所选关机策略。" : "\n仅开机，不自动关机。") + "\n请核对价格，开机后按平台计费。\n最长等待 " + duration(minutes) + "，缺卡时每 " + interval/1000 + " 秒刷新一次。")) return;
    const task = {id, ids, code, minutes, interval, rule:ui.multi.open ? filters() : {}, url, end: Date.now() + minutes * 60000, round:1, key:crypto.randomUUID()};
    if (spec) {
      task.market = spec;
      task.rule = {};
      task.switchAt = Date.now()+spec.grace*60000;
    }
    claiming = true;
    toggle.disabled = true;
    try {
      const source = spec?.both ? {src:spec.src,url:spec.sourceUrl,dry:spec.dry} : null;
      const ok = await send({type:"claim", key:task.key, end:task.end,source});
      claiming = false;
      if (!ok) return stop("已有等卡任务。点击浏览器工具栏的 Hello GPU 图标返回该页面。");
      ui.code.value = "";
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
  chrome.storage?.onChanged?.addListener((changes, area) => {
    if (area === "local" && changes.receipt) market.showReceipt(changes.receipt.newValue);
    if (area === "local" && changes.cudaNotes) {
      notes = changes.cudaNotes.newValue || [];
      updateOptions();
    }
    if (area === "local" && changes.blocked) {
      rules = changes.blocked.newValue || [];
      if (job && banned(job.id)) stop("目标已拉黑，已停止。请核实已提交的请求。");
      updateOptions();
    }
  });
  refreshReceipt();
  Promise.all([send({type:"rules"}), send({type:"cudaNotes"}), send({type:"take", reload:performance.getEntriesByType("navigation")[0]?.type === "reload",
    url:pageKey()}),send({type:"history"})]).then(([saved, cudaNotes, task, history]) => {
    notes = cudaNotes;
    rules = saved;
    ready = true;
    if (task?.observer) return monitor.attach(task);
    journal.restore(history,!!task);
    if (task && supported()) begin(task);
    else { syncPage(); loadDraft().catch(()=>stop("请重新粘贴选卡配置。")); }
  }).catch(() => stop("扩展连接失败，请刷新页面。"));
})();
