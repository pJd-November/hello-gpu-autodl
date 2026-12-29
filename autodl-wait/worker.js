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
  if (active.saved && Date.now() - active.saved < 30000) return true;
  try {
    return await chrome.tabs.sendMessage(active.tab, {type: "busy"}) === active.key;
  } catch {
    return false;
  }
}

function cloneDestination(task, url) {
  const dest = new URL(url);
  return dest.origin === new URL(task.url).origin && /\/cloneInstance\/?$/.test(dest.pathname) &&
    dest.searchParams.get("id") === task.id && dest.searchParams.get("copy_data_disk") === "1";
}

async function handle(message, tab) {
  const {active} = await store.get("active");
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
    await store.set({active: {tab, key: message.key, end: message.end}});
    return true;
  }
  if (active?.tab !== tab) return null;
  if (message.type === "take") {
    const {saved, task, end, key} = active;
    if (saved && Date.now() - saved < 30000 && end > Date.now() &&
        ((message.reload && task.url === message.url && !task.transfer) ||
         (task.transfer && cloneDestination(task, message.url)))) {
      await store.set({active: {tab, key, end}});
      return task;
    }
    await store.remove("active");
    return null;
  }
  if (message.key !== active.key) return false;
  if (message.type === "reserve") {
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
  if (message.type === "finish") await store.remove("active");
  return true;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!sender.tab) return;
  enqueue(() => handle(message, sender.tab.id)).then(respond, () => respond({error: true}));
  return true;
});

chrome.tabs.onRemoved.addListener(tab => enqueue(async () => {
  await store.remove("draft-" + tab);
  if ((await store.get("active")).active?.tab === tab) await store.remove("active");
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
