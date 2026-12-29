const {chromium} = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const read = file => fs.readFileSync(path.resolve(__dirname, "..", "autodl-wait", file), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const source = manifest.content_scripts[0].js.map(read).join("\n").replace('mode:"closed"', 'mode:"open"');
const channel = process.argv[2] || "chrome";
const id = "a31de2f4-295a";
const other = "b73a95b2-02d3";
const url = "https://www.autodl.com/console/instance/list";

function row(name, status = "已关机", disabled = "") {
  return '<tr class="el-table__row"><td>' + name + '</td><td>' + status + '</td><td>RTX 3090</td>' +
    '<td><button ' + disabled + ' onclick="clicked.push(this.closest(\'tr\').cells[0].innerText);react()">开机</button></td></tr>';
}

function html(rows, action = "") {
  return '<meta charset="utf-8"><div class="instance-table"><div class="el-table__body-wrapper"><table>' +
    rows + '</table></div></div><script>window.clicked=[];function react(){' + action + '}</script>';
}

async function run() {
  const b = await chromium.launch({channel, headless:true});
  try {
    const ctx = await b.newContext({serviceWorkers:"block"});
    let receive, store = {}, fixture, accept = true;
    const pages = new Map();
    const api = {
      storage:{session:{
        get:async () => store, set:async data => Object.assign(store, data),
        remove:async key => delete store[key]
      }},
      runtime:{onMessage:{addListener:fn => receive=fn}},
      tabs:{onRemoved:{addListener(){}}, sendMessage:(tab, message) =>
        pages.get(tab).evaluate(m => new Promise(resolve => window.listener(m, {}, resolve)), message)},
      action:{onClicked:{addListener(){}}}
    };
    vm.runInNewContext(read("worker.js"), {chrome:api});
    await ctx.route("**/*", route => route.request().url() === url ?
      route.fulfill({contentType:"text/html",body:fixture}) : route.abort());
    async function newTab(tab) {
      const page = await ctx.newPage();
      pages.set(tab, page);
      page.setDefaultTimeout(4500);
      await page.exposeFunction("send", message => new Promise(resolve => receive(message, {tab:{id:tab}}, resolve)));
      page.on("dialog", d => accept ? d.accept() : d.dismiss());
      await page.addInitScript(s => {
        const timeout = window.setTimeout, now = Date.now;
        window.offset = 0;
        Date.now = () => now() + window.offset;
        window.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 45000 ? 1800 : ms, ...args);
        window.chrome.runtime = {sendMessage:window.send, onMessage:{addListener:fn => window.listener = fn}};
        window.addEventListener("DOMContentLoaded", () => eval(s));
      }, source);
      return page;
    }
    const p = await newTab(1);
    const target = p.locator("#target"), toggle = p.locator("#toggle"), out = p.locator("#detail");
    const open = async (rows = row(id), action) => {
      fixture = html(rows, action);
      await p.goto(url);
      await p.waitForFunction(() => document.querySelector("#hello-gpu")?.shadowRoot.querySelector("#target").options.length);
    };
    const check = async expected => assert.deepEqual(await p.evaluate(() => window.clicked), expected);
    const shot = async name => {
      if (process.argv.includes("--screenshots")) await p.locator("#hello-gpu").screenshot({
        path:path.join(__dirname, "..", "docs", name + ".png")
      });
    };
    await open(row(id)+row(id)); assert(await toggle.isDisabled());
    await open(row(id, "运行中")); assert(await toggle.isDisabled());
    await open(row(id, "关机中")); assert(await toggle.isDisabled());
    await open(row(id+"...")); assert(await toggle.isDisabled());
    await open(row("Workstation 1<br>实例 ID："+id)); assert.equal(await target.inputValue(), id);
    await open(row("华北区 / A1机<br>z3x235-jk4ftc<br>工作站")); assert.equal(await target.inputValue(), "z3x235-jk4ftc");
    await open(row(id)+row(other)); assert(await toggle.isDisabled());
    await target.selectOption("!");
    await p.locator("#manual").fill(id.slice(0,6)); assert(await toggle.isDisabled());
    await target.selectOption(id);
    await shot("choose");
    accept=false; await toggle.click(); await check([]); accept=true;
    await open(row(id, "已关机", "disabled"));
    assert.equal(await target.inputValue(), id);
    await p.locator("#limit").selectOption("15");
    await toggle.click();
    await shot("waiting");
    await check([]);
    assert(store.active.end - Date.now() <= 900500);
    const second = await newTab(2);
    await second.goto(url);
    await second.locator("#toggle").click();
    await second.locator("#detail").filter({hasText:"已有等卡"}).waitFor();
    assert.deepEqual(await second.evaluate(() => window.clicked), []);
    assert.equal(store.active.tab, 1);
    await toggle.click();
    await p.waitForTimeout(1950);
    assert.equal(await p.locator("#status").innerText(), "已停止");
    await check([]);
    await open(row(id,"已关机 空闲GPU不足")+row(other));
    await target.selectOption(id);
    await toggle.click(); await check([]);
    fixture = html(row(other)+row(id),'history.replaceState({}, "", "?_random_=12");document.querySelectorAll("tr")[1].cells[1].innerText="开机中"');
    await p.waitForEvent("load");
    await p.waitForFunction(() => window.clicked.length === 1);
    await p.waitForTimeout(550);
    await check([id]);
    assert.match(await p.title(), /开机中/);
    await open();
    await toggle.click(); await p.waitForTimeout(550);
    await p.evaluate(() => window.offset=16000);
    await p.waitForTimeout(650); await check([id]); assert.match(await out.innerText(), /未重复/);
    const popup = m => 'document.body.insertAdjacentHTML("beforeend",\'<div class="el-message-box">' + m +
      '<button onclick="window.clicked.push(1);this.parentNode.remove()">确定</button></div>\')';
    await open(row(id),popup("确认开机 "+id+"？"));
    await toggle.click(); await p.waitForTimeout(550); await check([id,1]);
    for (const m of ["开机 "+other+"？","请确认开机","无卡开机 "+id,"释放实例并开机 "+id,"验证码 "+id+" 开机"]) {
      await open(row(id),popup(m)); await toggle.click(); await p.waitForTimeout(550);
      await check([id]); assert.match(await out.innerText(), /人工/);
    }
    await open(row(id),'document.body.insertAdjacentHTML("beforeend",\'<div class="el-message">空闲GPU不足</div>\')');
    await toggle.click(); await p.waitForTimeout(600);
    assert.match(await p.locator("#clock").innerText(), /秒后刷新/);
    await p.evaluate(() => window.offset=3601000);
    await p.waitForTimeout(1500); await check([id]); assert.match(await out.innerText(), /到期/);
    console.log("PASS", channel, b.version(), "offline UI with simulated storage, tabs and AutoDL");
  } finally { await b.close(); }
}
run().catch(e => { console.error(e); process.exitCode=1; });
