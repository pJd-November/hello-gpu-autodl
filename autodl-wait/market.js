// AutoDL ordinary containers. Only interact with visible controls in the user's tab.
function createMarket({ui, all, label, enabled, dialogs, alerts, buttons, send, findRow, instanceId,
    machineName, specs, stopped, getRules, pageKey, onList, getJob, stop, retry, log, watch, recover}) {
  const one = list => list.length === 1 ? list[0] : null;
  const clean = s => s.replace(/\s/g,"").toUpperCase();
  const gpu = s => clean(s).replace(/^(?:NVIDIA)?(?:GEFORCE)?(?:RTX|GTX)?/,"");
  const split = s => s.split(/[,，、]/).map(x => x.trim()).filter(Boolean);
  const path = s => s.split(/[/／]/).map(x => x.trim()).filter(Boolean);
  const version = v => /^\d{1,2}\.\d{1,2}$/.test(v) ? +v.split(".")[0]*1000 + +v.split(".")[1] : 0;
  const money = v => /^\d{1,5}(?:\.\d{1,4})?$/.test(v) ? +v : NaN;
  const selected = el => el && (el.querySelector("input") ? el.querySelector("input").checked :
    el.matches(".is-active,.is-checked,[aria-checked=true]"));
  const renting = () => /^\/create\/?$/.test(location.pathname);
  const cloning = () => /^\/(?:console\/(?:instance\/)?)?cloneInstance\/?$/.test(location.pathname);
  const here = () => renting() || cloning();
  const fail = message => { throw Object.assign(Error(message),{known:true}); };
  const transient = message => { throw Object.assign(Error(message),{temporary:true}); };
  const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
  const busy = () => all(document,".el-loading-mask,button.is-loading,[aria-busy=true]").length;
  const warning = () => alerts().some(a => !a.closest(".el-alert") ||
    /限流|操作频繁|验证码|余额不足|欠费|价格变动|重新登录/.test(label(a)));
  let priorSource, cloneContext, receipt, sourceUrl;
  ui.grace.onchange = () => {
    ui.raceNote.hidden = ui.grace.value!=="both";
    ui.charge.checked = false;
  };
  const diskName = copy => copy ? "系统盘 + 数据盘" : "仅系统盘";
  function renderDisks() {
    const copy = ui.cloneDisks.value==="both";
    ui.cloneDisks.disabled = cloning();
    ui.storage.hidden = ui.mode.value!=="clone" || !copy;
    ui.diskHint.textContent = (copy ? "扩容上限留空会自动取消新机付费扩容。" :
      "不复制 /root/autodl-tmp，不付费扩容。") +
      (cloning() ? "更改克隆内容请回实例列表。" : "两盘都不要请选自动租新卡。");
  }
  ui.cloneDisks.onchange = () => {
    ui.daily.value = "";
    ui.charge.checked = false;
    renderDisks();
    ui.charge.onchange();
  };
  function showReceipt(value) {
    receipt = value;
    ui.receipt.hidden = !value;
    ui.receiptText.textContent = value ? "请核对上次尝试（" + new Date(value.at).toLocaleString() +
      "）" + value.text + "。可能已计费，请勿重复创建。" : "";
  }
  ui.review.onclick = async e => {
    if (!e.isTrusted || !receipt || getJob() || !confirm("请先查看 AutoDL 实例列表和计费记录。已确认上次结果，可以解除保护？")) return;
    if (await send({type:"review",key:receipt.key})) showReceipt(null);
    else showReceipt(await send({type:"receipt"}));
  };

  function controls() {
    return all(document,"label").filter(x => !x.closest("tbody") && x.querySelector("input[type=radio],input[type=checkbox]"))
      .map(el => {
        const tag = el.querySelector(".region-tag");
        const name = label(el).replace(tag ? label(tag) : "", "");
        const model = name.match(/^(.+?)[（(]\d+\/\d+[）)]$/)?.[1];
        return {el, name, model, on:selected(el)};
      });
  }
  function imageInput() { return one(all(document,".el-cascader input:not([type=hidden])")); }
  ui.readForm.onclick = e => {
    if (!e.isTrusted || !renting()) return;
    const checked = controls().filter(x => x.on);
    ui.region.value = one(checked.filter(x => x.name.endsWith("区")))?.name || "";
    ui.models.value = checked.filter(x => x.model).map(x=>x.model).join(", ");
    ui.cards.value = one(checked.filter(x => /^[1-8]卡?$/.test(x.name)))?.name.replace("卡","") || "";
    ui.imagePath.value = imageInput()?.value || "";
    ui.charge.checked = false;
    ui.detail.textContent = "已读取。请核对地区、型号、卡数、镜像并填写整机限价。";
  };

  function sourceInfo(id) {
    const row = findRow(id);
    if (!row || !stopped(label(row.cells[1])) || getRules().some(x=>x.id===id)) return null;
    const machine = machineName(row);
    const match = specs(row).model.replace(/查看详情/g,"").match(/^(.+?)\s*[*×xX]\s*(\d+)\s*(?:张|卡)?$/);
    if (!machine || !match) return null;
    return {id, region:machine.split("/")[0], machine, model:match[1].trim(), cards:+match[2]};
  }

  function render(id) {
    if (renting()) ui.mode.value = "rent";
    if (cloning()) ui.mode.value = "clone";
    ui.mode.disabled = here();
    const clone = ui.mode.value === "clone", rent = ui.mode.value === "rent";
    const openPage = rent && onList();
    if ((rent || clone) && ui.status.textContent==="选择实例") ui.status.textContent = "配置任务";
    ui.sourceLine.hidden = ui.single.hidden = rent || here() || (!clone && ui.multi.open);
    ui.multi.hidden = ui.pair.hidden = clone || rent;
    ui.black.hidden = here() || rent;
    ui.deny.hidden = !clone && ui.multi.open;
    ui.sourceTitle.textContent = clone ? "选择已关机的来源" : "要开机的实例";
    ui.fallback.hidden = !clone || (here() && !sourceUrl);
    ui.raceNote.hidden = ui.grace.value!=="both";
    for (const option of ui.grace.options) option.disabled = here() && Number(option.value)>0;
    ui.newImage.hidden = clone;
    ui.cloneOptions.hidden = !clone;
    renderDisks();
    ui.limitLine.hidden = ui.intervalLine.hidden = openPage;
    ui.market.hidden = (!clone && !rent) || openPage || (cloning() && !cloneContext);
    ui.intro.hidden = !clone && !openPage;
    ui.bill.textContent = clone || rent ? "新机可能持续计费，请在控制台核对并关机" : "开机后计费，关机策略由桌面端单独设置";
    if (!clone && !rent) { ui.toggle.textContent = "开始等卡"; return false; }
    const src = cloning() ? cloneContext : sourceInfo(id);
    if (clone && src && priorSource !== src.id) {
      ui.models.value = src.model;
      ui.cards.value = src.cards;
      ui.charge.checked = false;
      priorSource = src.id;
    }
    ui.intro.textContent = openPage ? "打开 AutoDL 新建页后，按网页选择识别配置。打开页面不会下单。" :
      src ? "从 " + src.machine + " 克隆到同区其他主机，保留原机。" :
      "请从实例列表选择能识别地区、机号、型号和卡数的关机实例。";
    ui.toggle.disabled = clone && !src;
    ui.toggle.textContent = openPage ? "打开 AutoDL 新建页 →" :
      !ui.charge.checked ? "开始预演 · 不下单" : clone ? "启动自动克隆" : "启动自动租新卡";
    return true;
  }

  function configure(id) {
    const clone = ui.mode.value === "clone";
    const src = clone ? (cloning() ? cloneContext : sourceInfo(id)) : null;
    if (clone && !src) fail("来源已变化，请回到实例列表重新选择。");
    const region = clone ? src.region : ui.region.value.trim();
    const models = [...new Set(split(ui.models.value).map(gpu))];
    const image = clone ? [] : path(ui.imagePath.value);
    const cards = Number(ui.cards.value), cap = money(ui.cap.value.trim());
    const copyData = clone && ui.cloneDisks.value==="both";
    const daily = copyData ? money(ui.daily.value.trim() || "0") : 0;
    const memory = Number(ui.memory.value), driver = ui.driver.value.trim();
    const exclude = split(ui.avoid.value).map(n => clean(n).replace(/机$/,"")+"机");
    if (!/^[\u4e00-\u9fffA-Za-z0-9-]+区$/.test(region)) fail("请填写网页上的完整地区名，例如北京A区。");
    if (!models.length || models.some(m => !m || !/\d/.test(m))) fail("请填写完整 GPU 型号。");
    if (!Number.isInteger(cards) || cards<1 || cards>8) fail("卡数请填 1 到 8。");
    if (image.length !== 4 && !clone) fail("请在网页选好四级基础镜像，再点「读取网页选择」。");
    if (!(cap > 0) || !(daily>=0)) fail("请填写正数整机时价上限，扩容日价上限可留空或填 0。");
    if (!Number.isInteger(memory) || memory<0 || (driver && !version(driver))) fail("请核对显存和驱动版本，例如 24 和 12.1。");
    if (exclude.some(x => !/^[A-Z0-9-]+机$/.test(x))) fail("排除主机请填机号，如 360机,117机。");
    const both = clone && ui.grace.value==="both";
    const grace = clone && !both && onList() && ui.charge.checked ? Number(ui.grace.value) : 0;
    if (both && (exclude.includes(clean(src.machine.split("/")[1])) ||
        getRules().some(x=>x.machine && clean(x.machine)===clean(src.machine)))) fail("原机在排除名单内，请改用直接找新主机。");
    if (grace >= Number(ui.limit.value)) fail("请把最长等待设得比原机等待更长。");
    const dry = !ui.charge.checked;
    if (!dry && receipt) fail("上次下单结果待核对，请先检查实例列表。");
    const spec = {src,region,models,image,cards,cap,daily,copyData,memory,driver,exclude,dry,grace,both,
      sourceUrl:clone ? (onList() ? pageKey() : sourceUrl) : ""};
    const explain = (dry ? "仅预演，不开机、不下单。" : "允许自动创建并开机一台，可能持续扣费。") +
      (both ? "\n同时检查原机和新机，同轮优先原机。原机按原价，以下规格和上限仅约束新机。会打开辅助标签页。" : "") +
      (grace ? "\n先按原机报价尝试开机 " + grace + " 分钟（新机限价不适用于原机）。仅明确缺卡时才转克隆。" : "") +
      (src ? "\n克隆给自己（" + diskName(copyData) + "），保留来源 " + src.id : "\n基础镜像 " + image.join(" / ")) +
      "\n" + region + " · " + models.join(" 或 ") + " × " + cards + "卡" +
      (memory ? "\n每卡显存 ≥ " + memory + " GB" : "") + (driver ? "\n驱动支持 CUDA ≥ " + driver : "") +
      (exclude.length ? "\n跳过 " + exclude.join("、") : "") +
      "\n新机整机 ≤ " + cap + " 元/时，扩容 ≤ " + daily + " 元/日。" +
      "\n最长等 " + ui.limit.value + " 分钟。不会自动训练或关机。";
    return confirm(explain) ? spec : null;
  }
  function restore(s) {
    if (s.src) cloneContext = s.src;
    priorSource = s.src?.id;
    ui.mode.value = s.src ? "clone" : "rent";
    ui.region.value = s.region;
    ui.models.value = s.models.join(", ");
    ui.cards.value = s.cards;
    ui.cap.value = s.cap;
    ui.imagePath.value = s.image.join(" / ");
    ui.avoid.value = s.exclude.join(", ");
    ui.memory.value = s.memory || "";
    ui.driver.value = s.driver;
    ui.cloneDisks.value = s.copyData===false ? "system" : "both";
    ui.daily.value = s.daily || "";
    sourceUrl = s.sourceUrl;
    ui.grace.value = s.both ? "both" : (here() ? "0" : s.grace);
    ui.charge.checked = false;
  }

  function guard(task) {
    if (getJob() !== task || Date.now() >= task.end || task.url !== pageKey()) fail("页面或任务已变化，已停止。");
    if (alerts().length && alerts().every(a=>/网络错误|网络超时|请求超时|加载失败|网络连接失败/.test(label(a)) && !/验证码|限流|频繁|余额|登录/.test(label(a)))) transient("网络加载失败");
    if (warning()) fail("请先处理平台提示，未继续操作。");
    if (task.id && getRules().some(x=>x.id===task.id)) fail("来源已拉黑。");
  }
  async function until(task, read, why, timeout=8500) {
    const deadline = Date.now()+timeout;
    do {
      guard(task);
      const result = read();
      if (result) return result;
      await wait(180);
    } while (Date.now()<deadline);
    transient(why);
  }

  // Element may mount the popup under body, not in the source table row.
  // Match the complete action (including a possible 新 badge), never a substring.
  const cloneLabel = /^克隆实例新?$/;
  const popupSelector = ".el-popover,.el-dropdown-menu,.el-popper,[role=menu],[role=tooltip],ul";
  function cloneMenu(trigger) {
    const owner = trigger.closest("[aria-controls],[aria-owns],[aria-describedby]");
    const refs = ["aria-controls","aria-owns","aria-describedby"]
      .flatMap(attr=>(owner?.getAttribute(attr) || "").split(/\s+/)).filter(Boolean);
    const menus = new Set(all(document,popupSelector));
    for (const id of refs) {
      const linked = document.getElementById(id);
      if (linked?.getClientRects().length) menus.add(linked);
    }
    const targets = new Set();
    const entries = "li,[role=menuitem],.el-dropdown-menu__item,.menu-item,button,a,[role=button]";
    for (const menu of menus) {
      if (!label(menu).includes("克隆实例")) continue;
      for (const node of all(menu,entries+",div,p,span")) {
        if (!cloneLabel.test(label(node))) continue;
        // A nested span may only be part of an unrelated action (e.g. 克隆实例给他人).
        const item = node.closest(entries) || node.closest("p,div");
        if (item && menu.contains(item) && item!==menu && !cloneLabel.test(label(item))) continue;
        targets.add(node);
      }
    }
    // Click the innermost matching label so a listener on it or its parent fires.
    const items = [...targets].filter(item=>![...targets].some(other=>other!==item && item.contains(other)));
    if (items.length>1) fail("克隆实例入口不唯一，请收起其他菜单。");
    const item = items[0];
    if (!item) return null;
    if (refs.length && !refs.some(id=>document.getElementById(id)?.contains(item)))
      fail("菜单不属于所选实例的「更多」入口，未点击。");
    if (!enabled(item) || item.closest("[disabled]")) fail("克隆实例入口不可用，请检查关机状态和权限。");
    return item;
  }

  async function enterClone(task) {
    const source = () => {
      guard(task);
      if (!sameSource(sourceInfo(task.id),task.market.src)) fail("来源规格或状态变化，已停止。");
      return findRow(task.id);
    };
    log("核对来源并查找克隆入口");
    const row = source();
    const action = row.cells[row.cells.length-1];
    const find = (scope, selector, pattern) => one(all(scope,selector).filter(x=>pattern.test(label(x)) && enabled(x)));
    let item = find(action,buttons,cloneLabel);
    if (!item) {
      const trigger = find(action,buttons,/^更多(?:操作)?$/) ||
        find(action,".el-dropdown>span,span[aria-haspopup],span[aria-describedby],.el-popover__reference",/^更多(?:操作)?$/);
      if (!trigger) transient("未找到原机的更多操作入口");
      if (all(document,popupSelector).some(x=>label(x).includes("克隆实例")))
        fail("请先收起其他实例菜单，核对「更多」入口。");
      trigger.dispatchEvent(new MouseEvent("mouseenter",{bubbles:false}));
      trigger.dispatchEvent(new MouseEvent("mouseover",{bubbles:true}));
      await wait(350);
      source();
      const menuItem = () => cloneMenu(trigger);
      // Clicking a hover-triggered popover a second time may close it.
      if (!menuItem() && !all(document,popupSelector).some(m=>/克隆实例|跨实例拷贝数据/.test(label(m)))) trigger.click();
      item = await until(task,menuItem,"更多菜单未显示可识别的克隆实例入口。");
    }
    source();
    if (dialogs().length || (item.closest("tr") && instanceId(item.closest("tr"))!==task.id)) fail("请核对来源行。");
    if (!item.isConnected || !enabled(item) || !cloneLabel.test(label(item))) transient("克隆入口变化，请等待刷新");
    log(label(item)==="克隆实例新" ? "已识别带新角标的克隆入口，等待磁盘选项" : "已找到克隆入口，等待磁盘选项");
    item.click();
    const box = await until(task,()=>one(dialogs()),"没有识别到克隆弹窗。");
    const option = name => one(all(box,"label").filter(x=>label(x)===name));
    const verify = () => {
      source();
      const text = label(box);
      if (one(dialogs())!==box || !text.includes("克隆实例") ||
          (!selected(option("克隆给自己")) && !(/需要克隆的数据/.test(text) && /源实例不受影响/.test(text) && !/他人|账号|接收方/.test(text))) ||
          selected(option("克隆给他人")) || !selected(option("系统盘")) ||
          all(box,"label").some(x=>selected(x) && !["系统盘","数据盘","克隆给自己"].includes(label(x))) ||
          all(box,"input:not([type=radio]):not([type=checkbox]),textarea,select").length) fail("无法确认仅克隆给自己并保留原机。");
    };
    verify();
    const copy = task.market.copyData!==false;
    const disk = option("数据盘");
    if (!disk) fail("数据盘不可选，未继续。");
    if (selected(disk)!==copy) {
      if (!enabled(disk) || disk.querySelector(":disabled")) fail("数据盘不可选，未继续。");
      disk.click();
    }
    await wait(300);
    task.transfer = true;
    if (!await send({type:"save",key:task.key,task})) fail("无法保存克隆任务。");
    verify();
    const go = find(box,buttons,/^继续$/);
    if (!go || selected(option("数据盘"))!==copy) fail("无法核实克隆内容，未继续。");
    log("已核实克隆给自己 · "+diskName(copy)+"，正在进入选机页");
    go.click();
    // Some versions use client-side navigation, others load a new document.
    for (let n=0; n<125 && getJob()===task; n++) {
      await wait(200);
      if (cloning()) {
        const saved = await send({type:"take",url:pageKey()});
        if (!saved || getJob()!==task) fail("克隆来源或数据盘参数不符。");
        task.url = pageKey();
        task.transfer = false;
        return;
      }
    }
    transient("克隆页面跳转超时");
  }

  function disks(s) {
    if (!s.src) {
      if (!renting() || [...new URL(location.href).searchParams.keys()].some(k=>k!=="_random_")) fail("请使用普通新建页，避免带入其他订单参数。");
      return {gb:0,cuda:s.image[3].replace(/^CUDA\s*[:：]?\s*/i,"")};
    }
    const q = new URL(location.href).searchParams;
    const field = k => q.getAll(k).length===1 && q.get(k);
    const bytes = field("expand_size");
    if (!cloning() || field("id")!==s.src.id || !field("region") || field("copy_data_disk")!==(s.copyData===false ? "0" : "1") ||
        q.getAll("use_address").some(Boolean) || !/^\d+$/.test(bytes) || !Number.isSafeInteger(+bytes)) {
      fail("来源、地区或克隆参数不完整。请回实例列表重新开始。");
    }
    const sourceGB = s.copyData===false ? 0 : Math.ceil(+bytes/1073741824);
    return {gb:s.daily ? sourceGB : 0, needsBudget:sourceGB>0 && !s.daily, cuda:field("image_cuda") || ""};
  }

  // Find a single next change, then re-read the reactive form after the site updates.
  function nextChoice(s, model) {
    const choices = controls();
    const exact = name => one(choices.filter(c=>c.name===name));
    const wanted = [exact("按量计费"),exact(s.region),one(choices.filter(c=>c.model && gpu(c.model)===model)),
      exact(String(s.cards)) || exact(s.cards+"卡")];
    for (let i=0;i<wanted.length;i++) {
      const item = wanted[i];
      if (!item) return {missing:["按量计费",s.region,model,s.cards+"卡"][i], index:i};
      if (!item.on) return {item,index:i};
      if (i===2) {
        const other = choices.find(c=>c.model && c!==item && c.on);
        if (other) return {item:other,index:2};
      }
    }
    if (choices.some(c=>c.on && c.name.endsWith("区") && c!==wanted[1])) fail("地区选择不唯一。");
    if (choices.some(c=>c.on && /^[1-8]卡?$/.test(c.name) && c!==wanted[3])) fail("卡数不唯一。");
    return null;
  }
  async function setFilters(task,model) {
    const s = task.market;
    for (let i=0;i<24;i++) {
      await until(task,()=>!busy(),"网页加载超时。");
      const step = nextChoice(s,model);
      if (!step) return true;
      if (step.missing) {
        if (step.index===2 && s.models.length>1) return false;
        if (step.index===2) return false;
        if (i<10) { await wait(450); continue; }
        transient("选机表单未加载完整，请核对地区、卡数和计费方式");
      }
      if (step.item.el.querySelector(":disabled") || !enabled(step.item.el)) {
        if (step.index>=2) return false;
        fail("该地区或按量计费不可选。");
      }
      step.item.el.click();
      await wait(420);
    }
    fail("平台未确认筛选，请手动检查。");
  }

  function offers(s,model,disk) {
    const head = one(all(document,"th").filter(h=>/^空闲GPU$/i.test(label(h)) && !h.closest(".el-table__fixed,.el-table__fixed-right")));
    if (!head) return null;
    const table = head.closest(".el-table") || head.closest("table");
    const rows = all(table,"tbody tr").filter(r=>!r.closest(".el-table__fixed,.el-table__fixed-right"));
    const result = [];
    for (const row of rows) {
      const text = label(row), cells = [...row.cells];
      const pick = one([...row.querySelectorAll("input[type=radio]")]);
      if (!pick || pick.disabled || !pick.value || pick.value==="on" || /已售罄|不可租|不可用|维护中|故障/.test(text)) continue;
      const idle = cells[head.cellIndex] && label(cells[head.cellIndex]).match(/^(\d+)(?:卡|张)?(?:\/(\d+))?$/);
      if (!idle || +idle[1]<s.cards || (idle[2] && +idle[1]>+idle[2])) continue;
      const lines = cells.flatMap(c=>c.innerText.trim().split(/\n/).map(t=>t.trim()));
      const machine = one(lines.flatMap(t=>t.match(/(?:^|[\s/／])([A-Z0-9-]+机)$/i)?.[1] || []));
      const full = s.region + "/" + machine;
      if (!machine || s.exclude.includes(clean(machine)) || (s.src && clean(full)===clean(s.src.machine)) ||
          getRules().some(x=>x.machine && clean(x.machine)===clean(full))) continue;
      if (lines.some(t=>/区\s*[/／]/.test(t) && !clean(t).startsWith(clean(s.region)))) continue;
      const spec = lines.find(t=>gpu(t)===model || gpu(t.replace(/\s+\d+\s*GB$/i,""))===model);
      if (!spec) continue;
      const mem = spec.match(/(?:\s|[(（])(\d+)\s*GB/i) || text.match(/显存[:：]?(\d+)GB/i) ||
        cells.find(c=>c.innerText.trim().split(/\n/).includes(spec))?.innerText.match(/\n\s*(\d+)\s*GB\b/i);
      if (s.memory && (!mem || +mem[1]<s.memory)) continue;
      const cuda = one([...row.innerText.matchAll(/CUDA\s*(?:版本|上限)?\s*[:：]?\s*(\d{1,2}\.\d{1,2})(?!\d)/gi)]);
      const required = Math.max(version(s.driver),version(disk.cuda));
      if (required && (!cuda || version(cuda[1])<required)) continue;
      const room = text.match(/可扩容[:：]([\d,]+(?:\.\d+)?)(GB|TB)/i);
      if (disk.gb && (!room || +room[1].replace(/,/g,"")*(room[2].toUpperCase()==="TB"?1024:1)<disk.gb)) continue;
      const price = one([...text.matchAll(/[￥¥](\d+(?:\.\d+)?)\/(?:卡\/)?(?:小时|时|h)/gi)]);
      if (price && +price[1]*s.cards > s.cap + 1e-8) continue;
      result.push({pick,full,model,rate:price ? +price[1] : Infinity});
    }
    return result.sort((a,b)=>a.rate-b.rate);
  }

  const correctImage = s => controls().some(c=>c.name==="基础镜像" && c.on) &&
    clean(path(imageInput()?.value || "").join("/"))===clean(s.image.join("/"));
  async function setImage(task) {
    const s = task.market;
    if (correctImage(s)) return;
    const base = one(controls().filter(x=>x.name==="基础镜像"));
    if (!base) fail("无法确认基础镜像选项。");
    if (!base.on) { base.el.click(); await wait(350); }
    const input = await until(task,imageInput,"未找到基础镜像菜单。");
    if (!all(document,".el-cascader-menu").length) input.click();
    for (const [index,name] of s.image.entries()) {
      const node = await until(task,()=>{
        const menu = all(document,".el-cascader-menu")[index];
        return menu && one(all(menu,".el-cascader-node").filter(n=>enabled(n) &&
          clean(label(n.querySelector(".el-cascader-node__label") || n))===clean(name)));
      },"无法唯一匹配第 "+(index+1)+" 级镜像，请重新读取网页选择。",3500);
      node.click();
      await wait(200);
    }
    await until(task,()=>correctImage(s),"基础镜像版本不符。");
  }

  function sizeInput() {
    return one(all(document,'.el-input-number input,input[type=number],input[role=spinbutton]').filter(n=>!n.closest(".el-pagination")));
  }
  // Only a candidate-specific disk problem may advance to another host.
  class DiskMismatch extends Error {}
  function expansion() {
    const choices = controls().filter(c=>c.name==="需要扩容");
    if (choices.length>1) throw new DiskMismatch("扩容选项不唯一");
    return choices[0];
  }
  async function setDisk(task,disk) {
    guard(task);
    if (dialogs().length) fail("请先处理网页弹窗。");
    const control = expansion();
    if (control && control.on!==Boolean(disk.gb)) {
      const box = one([...control.el.querySelectorAll("input")]);
      let target = control.el;
      if (box?.type==="radio" && !disk.gb) {
        const group = target.closest(".el-radio-group,[role=radiogroup]");
        target = one(controls().filter(x=>{
          const other = x.el.querySelector("input[type=radio]");
          return /^(?:不需要扩容|不扩容)$/.test(x.name) && other && !x.on &&
            (group ? group.contains(x.el) : box.name && box.name===other.name && box.form===other.form);
        }))?.el;
      }
      if (!box || !target || target.querySelector(":disabled") || box.indeterminate || !enabled(target))
        throw new DiskMismatch("无法安全切换付费扩容");
      if (!disk.gb) log("网页已勾选付费扩容，正在自动取消");
      target.click();
      await wait(350);
      await until(task,()=>!busy(),"等待扩容信息更新");
      if (dialogs().length) fail("请核对扩容弹窗，未继续。");
      if (expansion()?.on!==Boolean(disk.gb) || (target!==control.el && !selected(target)))
        throw new DiskMismatch("网页未确认扩容设置");
      if (!disk.gb) log("已取消付费扩容，等待复核日价");
    }
    if (!disk.gb) return;
    const input = sizeInput();
    if (!input) throw new DiskMismatch("无法核实扩容大小");
    if (+input.value===disk.gb) return;
    if (!enabled(input)) throw new DiskMismatch("无法匹配原扩容大小");
    input.value = String(disk.gb);
    for (const type of ["input","change","blur"]) input.dispatchEvent(new Event(type,{bubbles:true}));
    await wait(350);
  }

  function verify(task,host) {
    guard(task);
    const s = task.market, disk = disks(s);
    if (busy() || dialogs().length || nextChoice(s,host.model)) fail("筛选或页面状态已变化。");
    const selectedHost = one(offers(s,host.model,disk)?.filter(x=>x.pick.checked) || []);
    if (!selectedHost && !task.orderPending && (!host.pick.isConnected || host.pick.disabled))
      transient("候选主机已被占用或列表已刷新");
    if (!selectedHost || selectedHost.full!==host.full || selectedHost.pick.value!==host.id ||
        selectedHost.rate!==host.rate) fail("主机、报价或空闲卡数已变化，请核对。");
    const text = label(document.body);
    const summary = text.split(/实例规格[:：]/).pop();
    const spec = one([...summary.matchAll(/GPU型号[:：]?(.+?)[*×](\d+)卡/g)]);
    if (!spec || gpu(spec[1])!==host.model || +spec[2]!==s.cards) fail("最终实例规格无法核实。");
    if (s.src) {
      if (!summary.replaceAll("：",":").includes("以实例:"+s.src.id+"的系统创建新实例")) fail("订单中的系统盘来源不符。");
    } else if (!correctImage(s) || text.includes("的系统创建新实例")) fail("订单中的镜像不符。");
    const control = expansion();
    const paid = [...summary.matchAll(/付费([\d,]+(?:\.\d+)?)GB/g)];
    if (paid.length>1 || (paid.length && +paid[0][1].replace(/,/g,"")!==disk.gb) ||
        (disk.gb && (!paid.length || Number(sizeInput()?.value)!==disk.gb)) ||
        (control && (control.on!==Boolean(disk.gb) || control.el.querySelector(":indeterminate"))))
      throw new DiskMismatch("付费扩容与授权不符");
    const hour = one([...text.matchAll(/配置费用[:：][￥¥](\d+(?:\.\d+)?)\/(?:小时|时)/g)]);
    const day = one([...text.matchAll(/日常费用[:：][￥¥](\d+(?:\.\d+)?)\/(?:天|日)/g)]);
    if (!hour || !(+hour[1]>0) || !day || (disk.gb && !(+day[1]>0))) fail("整机时价或扩容日价无法核实。");
    if (!disk.gb && +day[1]!==0) throw new DiskMismatch("未授权扩容，日价仍非零");
    if (+day[1]>s.daily) throw new DiskMismatch("扩容日价超限");
    const button = one(all(document,"button,[role=button]").filter(b=>label(b)==="创建并开机"));
    if (!button || !enabled(button)) fail("没有唯一可用的「创建并开机」。");
    return {button, over:+hour[1]>s.cap,
      text:host.full+" / "+host.model+" × "+s.cards+"卡，"+hour[1]+" 元/时，"+day[1]+" 元/日"};
  }

  async function run(task) {
    try {
      const s = task.market;
      if (onList()) {
        ui.detail.textContent = "核对克隆给自己和磁盘选项…";
        await enterClone(task);
      }
      guard(task);
      log("核对页面、地区和数据盘");
      const disk = disks(s);
      if (dialogs().length) fail("请先处理网页弹窗。");
      const original = s.both ? watch(task) : null;
      ui.id.textContent = s.region + " · " + s.models.join(" / ") + " × " + s.cards + "卡";
      ui.detail.textContent = (s.dry ? "预演 · " : "自动下单 · ") + "整机上限 " + s.cap + " 元/时";
      await until(task,()=>!busy() && controls().some(c=>c.model),"未识别普通容器筛选表单。",15000);
      async function newHostAllowed() {
        if (!original) return true;
        const status = await original();
        if (status==="loading") transient("原机列表加载超时，本轮暂不下单");
        guard(task);
        return status==="empty";
      }
      if (disk.needsBudget) {
        const why = "来源数据盘有扩容，复制前请设扩容日价上限，或回实例列表选仅系统盘";
        if (!original) fail(why+"。");
        log(why+"，本轮只等原机");
        if (!await newHostAllowed()) return;
        retry();
        ui.detail.textContent = why+"。仍在等原机。";
        return;
      }
      let skipped = 0;
      for (const model of s.models) {
        if (dialogs().length) fail("请先处理网页弹窗。");
        log("检查第 "+(s.models.indexOf(model)+1)+" 个目标型号");
        if (!await setFilters(task,model)) { log("本轮该型号或卡数不可选"); continue; }
        const rows = await until(task,()=>!busy() && offers(s,model,disk),"未识别空闲 GPU 表格。");
        log("当前页初筛通过 "+rows.length+" 台新主机");
        const queue = rows.map(x=>({full:x.full,id:x.pick.value,rate:x.rate}));
        for (const candidate of queue) {
          guard(task);
          const current = one((offers(s,model,disk) || []).filter(x=>x.full===candidate.full &&
            x.pick.value===candidate.id && x.rate===candidate.rate));
          if (!current) { log("库存或价格已更新，跳过该主机"); continue; }
          const host = {...current,id:candidate.id};
          if (dialogs().length) fail("主机列表有弹窗，请重新检查。");
          if (!host.pick.checked) host.pick.click();
          await wait(500);
          await until(task,()=>!busy() && host.pick.checked,"网页没有确认所选主机。");
          if (!s.src) await setImage(task);
          let quote;
          try {
            await setDisk(task,disk);
            await wait(550);
            await until(task,()=>!busy(),"订单仍在加载。");
            log("复核主机、卡数、来源和报价");
            quote = verify(task,host);
            if (!quote.over && original) {
              if (!await newHostAllowed()) return;
              // The original may have taken several seconds to reject the request.
              quote = verify(task,host);
            }
          } catch (error) {
            if (!(error instanceof DiskMismatch)) throw error;
            guard(task);
            if (dialogs().length) fail("请先处理网页弹窗。");
            log(error.message+"，跳过该主机");
            skipped++;
            continue;
          }
          if (quote.over) { log("报价超限，跳过"); continue; }
          guard(task);
          log("新主机符合要求，完成提交前核对");
          if (s.dry) return stop(quote.text + "。未提交。核对网页后可勾选正式下单。","预演通过");
          task.orderPending=true;
          if (!await send({type:"reserve",key:task.key,source:task.id,host:host.full,text:quote.text})) fail("下单已锁定，或来源、主机已被拉黑。");
          // No asynchronous gap between this final check and the only submission.
          const fresh = verify(task,host);
          if (fresh.over || fresh.text!==quote.text || fresh.button!==quote.button) fail("报价或按钮变化，未点击。请核对并解除下单锁。");
          log("已锁定新机，只尝试一次创建");
          fresh.button.click();
          return stop(quote.text + "。已点击一次，请核对平台回执、计费" + (s.src && s.copyData!==false?"及数据盘复制进度":"") + "。","待核对");
        }
      }
      if (!await newHostAllowed()) return;
      guard(task);
      retry();
      ui.detail.textContent = skipped ? "因扩容设置或日价跳过 "+skipped+" 台，等待刷新。" :
        "当前页无符合规格、余量和限价的主机，等待刷新。";
    } catch (error) {
      if (task!==getJob()) return;
      if (error instanceof DiskMismatch && task.orderPending)
        return stop("锁定后扩容配置或报价变化，未点击。请核对并解除下单锁。");
      if (error.temporary && !task.powerPending && !task.orderPending) return recover(error.message);
      stop((error.known ? error.message : "页面读取失败，请检查扩展状态。") + " 请核对控制台。");
    }
  }
  return {here,renting,cloning,render,restore,configure,run,showReceipt,sourceInfo};
}
