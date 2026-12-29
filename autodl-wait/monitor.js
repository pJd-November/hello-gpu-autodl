// This journal stores only locally generated progress messages. Never add page
// text, exception dumps, task objects, URLs, machine names, IDs or credentials.
function createJournal(ui,send) {
  let log;
  function render() {
    ui.history.hidden = false;
    ui.events.textContent = log.lines.join("\n");
    ui.events.scrollTop = ui.events.scrollHeight;
    ui.copied.textContent = "";
    ui.report.hidden = true;
  }
  function write(message) {
    if (!log) return;
    log.lines.push(new Date().toTimeString().slice(0,8)+"  "+message);
    log.lines = log.lines.slice(-60);
    render();
    send({type:"record",key:log.key,log}).catch(()=>{});
  }
  function start(task) {
    const mode = task.market?.both ? "同时等卡" : task.market?.src ? (task.market.copyData===false ? "仅系统盘克隆" : "双盘克隆") : task.market ? "租新卡" : "原机等卡";
    if (log?.key!==task.key) log={key:task.key,lines:[]};
    log.running = true;
    ui.history.open = true;
    ui.outcome.hidden = true;
    write(mode+(task.market?.dry?" · 预演":"")+" · 第 "+task.round+" 轮 · 间隔 "+task.interval/1000+" 秒");
  }
  function restore(previous, resumed) {
    if (!previous) return;
    log = previous;
    render();
    if (!resumed) {
      ui.outcome.hidden = false;
      ui.outcome.textContent = log.running ? "上次任务未能接续，已停止。请核对平台状态，查看日志后再启动。" :
        "上次任务 · "+log.lines.at(-1);
      ui.history.open = !!log.running;
    }
  }
  function finish(status,reason) {
    if (!log) return;
    log.running = false;
    // Some ordinary UI results contain an instance ID or an order quote.
    const generic = /已点击一次|未提交。核对网页|已通知桌面端|已停止重试|已通知工作台/.test(reason);
    const safe = generic ? "请查看平台结果" : reason.replace(/[a-zA-Z0-9_./:@?=%&-]{6,}/g,"…").slice(0,100);
    write(status+" · "+safe);
    ui.outcome.hidden = false;
    ui.outcome.textContent = status+" · "+reason;
    ui.history.open = true;
  }
  ui.diagnose.onclick = async e => {
    if (!e.isTrusted || !log) return;
    const data = "Hello GPU "+(chrome.runtime.getManifest?.().version || "2.2.3")+" · "+
      (/Edg\//.test(navigator.userAgent)?"Edge":"Chrome")+" · "+(log.running && ui.outcome.hidden?"运行中":"已结束或中断")+
      "\n"+log.lines.join("\n");
    try {
      await navigator.clipboard.writeText(data);
      ui.copied.textContent = "已复制";
    } catch {
      ui.report.hidden = false;
      ui.report.value = data;
      ui.report.select();
      ui.copied.textContent = "请按 Ctrl+C 复制";
    }
  };
  return {start,restore,write,finish};
}

// Two pages read inventory concurrently. Only the owning page decides which
// action may proceed. The helper cannot start a job from a page event.
function sameSource(actual,expected) {
  return !!actual && ["id","machine","region","model","cards"].every(k=>actual[k]===expected[k]);
}

function createSourceMonitor({ui,send,findRow,all,label,enabled,buttons,dialogs,alerts,shortage,warning,
    activeState,startLabel,splitTokens,onList,pageKey,getJob,banned,sourceInfo,stop,log}) {
  let observer, attempted=false, confirmed=false;
  function attach(task) {
    observer=task;
    ui.setup.hidden = ui.toggle.hidden = ui.bill.hidden = true;
    ui.status.textContent = "原机辅助页";
    ui.detail.textContent = "正在为克隆页检查原机，请保留此页。停止和日志在主任务页。";
  }
  function source(src) {
    const row = findRow(src.id);
    if (!row || all(document,".instance-table .el-loading-mask").length) return {state:"loading"};
    const state = label(row.cells[1]);
    if (activeState.test(state)) return {state:"active"};
    if (banned(src.id) || !sameSource(sourceInfo(src.id),src)) return {state:"changed"};
    if (dialogs().length || alerts().length || warning.test(state)) return {state:"warning"};
    const action = all(row.cells[row.cells.length-1],buttons).filter(b=>startLabel.test(label(b)));
    const idle = label(row).match(/GPU空闲\/总量[:：]?(\d+)\//i);
    if (shortage.test(state+label(row.cells[2])) || (idle && +idle[1]<src.cards)) return {state:"empty"};
    if (action.length!==1) return {state:"loading"};
    return enabled(action[0]) ? {state:"ready",button:action[0]} : {state:"empty"};
  }
  function handle(message) {
    if (!observer && message.type==="source") return "loading";
    if (!observer || observer.key!==message.key || !onList() || pageKey()!==observer.url) return false;
    if (message.type==="owned") return true;
    if (message.type==="detach") {
      observer={key:null};
      ui.status.textContent="待核对";
      ui.detail.textContent="原机开机已尝试，请核对平台提示和计费。刷新可恢复主面板。";
      return true;
    }
    const {action,src,end} = message;
    if (Date.now()>=end || banned(src.id)) return "halt";
    if (!attempted) {
      const info = source(src);
      if (action==="read" || info.state!=="ready") return info.state;
      if (action!=="power") return "halt";
      attempted=true;
      info.button.click();
      return "clicked";
    }
    if (action!=="observe") return "unknown";
    const row = findRow(src.id);
    if (!row) return "unknown";
    if (activeState.test(label(row.cells[1]))) return "active";
    const boxes = dialogs(), notices = alerts(), signals = [...boxes,...notices];
    if (!signals.length) return "pending";
    if (signals.length!==1 || warning.test(label(signals[0]))) return "warning";
    const msg = label(signals[0]);
    if (shortage.test(msg) && !/已提交|排队中|预约成功|开机中/.test(msg) &&
        sameSource(sourceInfo(src.id),src)) return "empty";
    if (!confirmed && boxes.length===1 && /开机/.test(msg) && splitTokens(boxes[0].innerText).includes(src.id) &&
        !/无卡|释放|迁移|克隆|购买|续费|重启|关机|删除|切换|变更|升配|降配/.test(msg)) {
      const yes = all(boxes[0],buttons).filter(b=>enabled(b) && /^(确定|确认|确认开机|确定开机|正常开机|有卡开机|开机)$/.test(label(b)));
      if (yes.length===1) {
        confirmed=true;
        yes[0].click();
        return "pending";
      }
    }
    return "warning";
  }

  // An explicit shortage is the only negative outcome that releases a power
  // reservation. A lost response must never trigger another billable action.
  function watch(task) {
    let exhausted = false;
    const current = () => getJob()===task && !task.sleeping && Date.now()<task.end && pageKey()===task.url;
    const ask = action => current() ? send({type:"watch",key:task.key,action}) : "halt";
    async function inspect(first) {
      if (exhausted) return "empty";
      try {
        if (first && await ask("open")!=="opened") return "loading";
        const deadline=Date.now()+16000;
        let status=await ask("read");
        while (status==="loading" && Date.now()<deadline && current()) {
          await new Promise(r=>setTimeout(r,350));
          status=await ask("read");
        }
        if (!current()) return "halt";
        if (status==="empty") {
          if (first) log("原机暂无可用卡，继续核对新机");
          return "empty";
        }
        if (status==="ready") {
          if (task.market.dry) {
            stop("原机开机按钮可用，同轮优先原机。预演未点击开机。","预演通过");
            return "halt";
          }
          task.powerPending=true;
          log("原机可尝试开机，暂停新机提交");
          status=await ask("power");
          const until=Date.now()+14000;
          while (["clicked","pending"].includes(status) && Date.now()<until && current()) {
            await new Promise(r=>setTimeout(r,400));
            status=await ask("observe");
          }
          if (!current()) return "halt";
          if (status==="empty") {
            exhausted=true;
            task.powerPending=false;
            log("平台明确返回原机缺卡，继续新机流程");
            return "empty";
          }
        }
        if (status==="loading" && !task.powerPending) return "loading";
        if (current()) {
          if (status==="active") stop("检测到原机已启动，已停止克隆，请核实运行状态和计费。","原机已启动");
          else stop(task.powerPending ? "原机开机结果待核对，已禁止克隆。请检查原机页面和计费。" :
            "原机状态变化、被拉黑或出现提示，未提交克隆。请检查原机。");
        }
      } catch {
        if (!task.powerPending) return "loading";
        if (current()) stop("原机辅助页通信失败，已中止克隆，请核实原机状态。");
      }
      return "halt";
    }
    log("同时读取原机和新主机库存");
    const initial=inspect(true);
    return async () => {
      const result=await initial;
      return result==="empty" && !exhausted && current() ? inspect(false) : result;
    };
  }
  return {attach,handle,watch,source,observing:()=>!!observer};
}
