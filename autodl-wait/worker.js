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

async function handle(message, tab) {
  const {active} = await store.get("active");
  if (message.type === "claim") {
    if (await live(active)) return false;
    await store.set({active: {tab, key: message.key, end: message.end}});
    return true;
  }
  if (active?.tab !== tab) return null;
  if (message.type === "take") {
    const {saved, task, end, key} = active;
    if (saved && Date.now() - saved < 30000 && end > Date.now() &&
        message.reload && task.url === message.url) {
      await store.set({active: {tab, key, end}});
      return task;
    }
    await store.remove("active");
    return null;
  }
  if (message.key !== active.key) return false;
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
