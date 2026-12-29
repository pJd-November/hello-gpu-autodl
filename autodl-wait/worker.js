const store = chrome.storage.session;
const list = "https://www.autodl.com/console/instance/list";

// Serialize claims so two tabs cannot start two jobs in one browser profile.
let queue = Promise.resolve();
function enqueue(fn) {
  const result = queue.then(fn);
  queue = result.catch(() => {});
  return result;
}

async function live(active) {
  if (!active || active.end <= Date.now()) return false;
  if (active.saved && Date.now() - active.saved < 90000) return true;
  try {
    return await chrome.tabs.sendMessage(active.tab, {type: "busy"}) === active.key;
  } catch {
    return false;
  }
}

function cloneDestination(task, url) {
  const dest = new URL(url);
  return dest.origin === new URL(task.url).origin && /\/cloneInstance\/?$/.test(dest.pathname) &&
    dest.searchParams.getAll("id").length===1 && dest.searchParams.get("id")===task.id &&
    dest.searchParams.getAll("copy_data_disk").length===1 &&
    dest.searchParams.get("copy_data_disk")===(task.market.copyData===false ? "0" : "1");
}

// The secondary list tab never claims the job. All billable actions pass through
// the same serialized worker queue; an unconfirmed power attempt fences cloning.
async function dropWatch(active) {
  if (!active?.watch) return;
  try {
    if (active.power) {
      await chrome.tabs.update(active.watch,{active:true});
      await chrome.tabs.sendMessage(active.watch,{type:"detach",key:active.key});
    } else if (await chrome.tabs.sendMessage(active.watch,{type:"owned",key:active.key})) {
      await chrome.tabs.remove(active.watch);
    }
  } catch { /* Already closed, or navigated away. */ }
}

async function watch(active, action) {
  const local = chrome.storage.local;
  if (!active.source || active.end<=Date.now()) return "halt";
  if (action==="open") {
    if (active.watch || active.power) return "halt";
    const page = await chrome.tabs.create({url:active.source.url,active:false,openerTabId:active.tab});
    await store.set({active:{...active,watch:page.id}});
    return "opened";
  }
  if (!active.watch || !["read","power","observe"].includes(action)) return "halt";
  if (active.power !== (action==="observe")) return "halt";
  const {src,dry} = active.source;
  const rules = (await local.get("blocked")).blocked || [];
  if (rules.some(x=>x.id===src.id || x.machine===src.machine)) return "blocked";
  if (action==="power") {
    if (dry || (await local.get("receipt")).receipt) return "locked";
    await local.set({receipt:{key:active.key,text:"原机开机结果待核对",at:Date.now()}});
    await store.set({active:{...active,power:true}});
  }
  let result;
  try {
    result = await chrome.tabs.sendMessage(active.watch,{type:"source",action,key:active.key,src,end:active.end});
  } catch { return action==="read" ? "loading" : "unknown"; }
  if ((action==="observe" || action==="power") && result==="empty") {
    if ((await local.get("receipt")).receipt?.key!==active.key) return "unknown";
    await local.set({receipt:null});
    await store.set({active:{...active,power:false}});
  }
  return result || "unknown";
}

async function handle(message, tab) {
  const {active} = await store.get("active");
  const historyKey = "log-" + tab;
  if (message.type==="history") return (await store.get(historyKey))[historyKey] || null;
  if (message.type==="record") {
    if (active?.tab===tab && active.key===message.key) await store.set({[historyKey]:message.log});
    return true;
  }
  if (message.type==="take" && active?.watch===tab) {
    return {observer:true,key:active.key,url:active.source.url};
  }
  if (message.type === "draft" || message.type === "readDraft") {
    const key = "draft-" + tab;
    if (message.type === "draft") {
      if (message.plan?.mode !== "rent" || JSON.stringify(message.plan).length > 8192) return false;
      await store.set({[key]:{plan:message.plan, expiry:Date.now()+60000}});
      return true;
    }
    const draft = (await store.get(key))[key];
    if (draft) await store.remove(key);
    return draft?.expiry > Date.now() ? draft.plan : null;
  }
  if (message.type === "cudaNotes") {
    const local = chrome.storage.local;
    const notes = (await local.get("cudaNotes")).cudaNotes || [];
    if (message.id && /^[\w-]{6,80}$/.test(message.id)) {
      const cudaNotes = notes.filter(note => note.id !== message.id);
      if (message.version) {
        if (!/^\d{1,2}\.\d{1,2}$/.test(message.version)) throw new Error("Invalid CUDA version");
        cudaNotes.push({id:message.id, version:message.version});
      }
      await local.set({cudaNotes});
      return cudaNotes;
    }
    return notes;
  }
  if (message.type === "rules") {
    const local = chrome.storage.local;
    const rules = (await local.get("blocked")).blocked || [];
    if (message.id && /^[\w-]{6,80}$/.test(message.id)) {
      const blocked = rules.filter(rule => rule.id !== message.id);
      if (!message.remove) blocked.push({id:message.id, reason:String(message.reason).slice(0,100), machine:message.machine || ""});
      await local.set({blocked});
      return blocked;
    }
    return rules;
  }
  const local = chrome.storage.local;
  if (message.type === "receipt") return (await local.get("receipt")).receipt || null;
  if (message.type === "review") {
    if (await live(active)) return false;
    if ((await local.get("receipt")).receipt?.key !== message.key) return false;
    await local.set({receipt:null});
    return true;
  }
  if (message.type === "claim") {
    if (await live(active)) return false;
    await dropWatch(active);
    const source = message.source;
    if (source) {
      const dest = new URL(source.url);
      if (!/^https:\/\/(www\.)?autodl\.com$/.test(dest.origin) ||
          !/^\/console\/instance(?:\/list)?\/?$/.test(dest.pathname)) return false;
    }
    await store.set({active: {tab, key: message.key, end: message.end,source,power:false}});
    return true;
  }
  if (active?.tab !== tab) return null;
  if (message.type === "take") {
    const {saved, task, end, key, source} = active;
    await dropWatch(active);
    if (!active.power && saved && Date.now() - saved < 90000 && end > Date.now() &&
        ((message.reload && task.url === message.url && !task.transfer) ||
         (task.transfer && cloneDestination(task, message.url)))) {
      await store.set({active: {tab, key, end,source,power:false}});
      return task;
    }
    await store.remove("active");
    return null;
  }
  if (message.key !== active.key) return false;
  if (message.type === "watch") return watch(active,message.action);
  if (message.type === "reserve") {
    if (active.power || (active.source && (!active.watch || active.source.dry))) return false;
    if (active.end <= Date.now() || (await local.get("receipt")).receipt) return false;
    const blocked = (await local.get("blocked")).blocked || [];
    if (blocked.some(item => item.id === message.source || item.machine === message.host)) return false;
    // Durable before the first billable click, including a crash or lost response.
    await local.set({receipt:{key:active.key, text:message.text, at:Date.now()}});
    return true;
  }
  if (message.type === "desktop") {
    if (!/^[a-f0-9]{24}$/.test(message.code) || !["check","ready"].includes(message.event)) return false;
    const response = await fetch("http://127.0.0.1:47198/task", {
      method:"POST", redirect:"error", credentials:"omit", signal:AbortSignal.timeout(4500),
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({code:message.code, event:message.event, ids:message.ids,
        remaining:Math.min(86400, Math.ceil((active.end - Date.now()) / 1000))})
    });
    return response.status === 204;
  }
  if (message.type === "save") {
    await store.set({active: {...active, task: message.task, saved: Date.now()}});
    return true;
  }
  if (message.type === "finish") {
    await dropWatch(active);
    await store.remove("active");
  }
  return true;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender.tab) return;
  enqueue(() => handle(message, sender.tab.id)).then(respond, () => respond({error: true}));
  return true;
});

chrome.tabs.onRemoved.addListener(tab => enqueue(async () => {
  await store.remove("draft-" + tab);
  await store.remove("log-"+tab);
  const {active} = await store.get("active");
  if (active?.tab === tab) {
    await dropWatch(active);
    await store.remove("active");
  }
}));

chrome.action.onClicked.addListener(async tab => {
  const {active} = await store.get("active");
  const id = await live(active) ? active.tab : tab.id;
  try {
    const shown = await chrome.tabs.sendMessage(id, {type: "show"});
    if (shown) {
      const target = await chrome.tabs.update(id, {active: true});
      await chrome.windows.update(target.windowId, {focused: true});
      return;
    }
  } catch { /* No content script on this page. */ }
  await chrome.tabs.create({url: list});
});
