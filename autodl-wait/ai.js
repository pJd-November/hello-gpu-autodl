// Only the desktop's data-only browser projection is accepted. Never import action flags.
function setupPlanImport({ui, send, market, onList, available, change, clearPicks, selected}) {
  const modes = {wait:"原实例等卡",clone:"同区克隆",rent:"租新卡"};
  const names = {mode:"模式",gpu:"型号",cuda:"驱动至少支持",cards:"卡数",min_vram:"显存 GB",region:"地区",
    image:"基础镜像",max_price:"整机上限 元/时",clone_after:"先等原机 分钟",wait_minutes:"最长等待 分钟",retry_seconds:"间隔 秒"};
  const bad = msg => { throw Error(msg); };
  function validate(p) {
    if (!p || typeof p.mode!=="string" || !Object.hasOwn(modes,p.mode) ||
        Object.keys(p).some(k=>!Object.hasOwn(names,k))) bad("请使用工作台的「复制选卡配置」，不要粘贴完整训练方案。");
    const has = k => Object.hasOwn(p,k);
    const range = (k,a,b) => !has(k) || (Number.isInteger(p[k]) && p[k]>=a && p[k]<=b);
    for (const [key,select] of [["retry_seconds",ui.interval],["wait_minutes",ui.limit],["clone_after",ui.grace]]) {
      if (has(key) && (!Number.isInteger(p[key]) || !Array.from(select.options).some(o=>Number(o.value)===p[key])))
        bad("请检查"+names[key]+"。");
    }
    if ((p.clone_after || 0)>=(p.wait_minutes ?? 60) || !range("cards",1,8) || !range("min_vram",1,1024))
      bad("请检查等待时间、显存或卡数。");
    if (has("gpu") && (!Array.isArray(p.gpu) || !p.gpu.length || p.gpu.length>20 ||
        !p.gpu.every(s=>typeof s==="string" && /^[a-zA-Z0-9 .()+/-]{1,50}$/.test(s) && /\d/.test(s))))
      bad("请核对 GPU 型号。");
    if (has("max_price") && (typeof p.max_price!=="number" || !(p.max_price>0 && p.max_price<100000) ||
        !/^\d+(?:\.\d{1,4})?$/.test(String(p.max_price)))) bad("整机上限无效。");
    if (has("cuda") && (typeof p.cuda!=="string" || !/^\d{1,2}\.\d{1,2}$/.test(p.cuda))) bad("CUDA 请填写字符串，如 12.1。");
    if (has("region") && (typeof p.region!=="string" || !/^[\u4e00-\u9fffA-Za-z0-9-]{1,80}区$/.test(p.region))) bad("地区名无效。");
    if (has("image") && (typeof p.image!=="string" || p.image.length>180 || p.image.split("/").length!==4 ||
        !p.image.split("/").every(v=>v.trim()) || /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(p.image)))
      bad("请核对基础镜像路径。");
    if ((p.mode!=="rent" && (has("region") || has("image"))) || (p.mode!=="clone" && has("clone_after")) ||
        (p.mode==="wait" && ["cards","min_vram","max_price"].some(has))) bad("部分设置不适用于所选模式。");
    if (market.cloning() || (market.renting() && p.mode!=="rent")) bad("请回到实例列表导入。");
    if (p.mode==="clone" && (!selected() || !ui.target.value || ui.target.value==="!"))
      bad("请先选择已关机的克隆来源，再导入。");
    if (p.mode!=="wait" && ui.cap.value.trim() && (!Number(ui.cap.value) || p.max_price>Number(ui.cap.value)))
      bad("已有的整机限价更低或无效。请先自行核对预算。");
  }
  function fill(p) {
    validate(p);
    ui.charge.checked = false;
    ui.code.value = "";
    ui.daily.value = "";
    ui.cloneDisks.value = "both";
    ui.mode.value = p.mode;
    ui.multi.open = p.mode==="wait";
    clearPicks();
    change();
    ui.limit.value = String(p.wait_minutes ?? 60);
    ui.interval.value = String(p.retry_seconds ?? 45);
    ui.grace.value = String(p.clone_after ?? 0);
    if (p.mode==="wait") {
      ui.gpu.value = p.gpu?.join(", ") || "";
      ui.cuda.value = p.cuda || "";
      ui.compare.value = "min";
    } else {
      if (p.gpu) ui.models.value = p.gpu.join(", ");
      if (p.cards) ui.cards.value = String(p.cards);
      if (p.max_price) ui.cap.value = String(p.max_price);
      if (p.region) ui.region.value = p.region;
      if (p.image) ui.imagePath.value = p.image;
      ui.driver.value = p.cuda || "";
      ui.memory.value = String(p.min_vram || "");
      ui.extra.open = Boolean(p.min_vram || p.cuda || ui.avoid.value);
    }
    change();
    ui.aiPlan.value = "";
    ui.aiBox.open = true;
    ui.aiMessage.textContent = p.mode==="wait" ? "已筛选，仍需勾选候选。要训练请另填配对码。" :
      "已填入，保持预演。请核对克隆内容或镜像、型号及价格。";
  }
  ui.aiImport.onclick = async event => {
    if (!event.isTrusted || !available()) return;
    try {
      let p;
      try { p = JSON.parse(ui.aiPlan.value); }
      catch { bad("没有识别到 JSON，请重新复制选卡配置。"); }
      validate(p);
      const redirect = onList() && p.mode==="rent";
      const lines = Object.keys(p).map(k=>names[k]+"　"+(k==="mode"?modes[p.mode]:p[k])).join("\n");
      if (!confirm(lines+"\n\n将清除配对码、已选候选及付费授权，不启动任务。"+
          (redirect?"将打开 AutoDL 新建页并填写。":"确认填入？"))) return;
      if (!available()) return;
      if (redirect) {
        if (!await send({type:"draft",plan:p}) || !available()) bad("无法传递配置，请到新建页重新粘贴。");
        location.assign("/create");
      } else fill(p);
    } catch (e) { ui.aiMessage.textContent = e.message; }
  };
  return async () => {
    if (!market.renting()) return;
    const plan = await send({type:"readDraft"});
    if (plan && available()) fill(plan);
  };
}
