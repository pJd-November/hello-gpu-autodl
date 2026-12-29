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
    let receive, store = {}, fixture, accept = true, local = {};
    const pages = new Map();
    const api = {
      storage:{local:{get:async () => local, set:async data => Object.assign(local,data)},session:{
        get:async () => store, set:async data => Object.assign(store, data),
        remove:async key => delete store[key]
      }},
      runtime:{onMessage:{addListener:fn => receive=fn}},
      tabs:{onRemoved:{addListener(){}}, sendMessage:(tab, message) =>
        pages.get(tab).evaluate(m => new Promise(resolve => window.listener(m, {}, resolve)), message)},
      action:{onClicked:{addListener(){}}}
    };
    const signals = [];
    vm.runInNewContext(read("worker.js"), {chrome:api,URL,AbortSignal, fetch:async (url,req)=>{
      assert.equal(url,"http://127.0.0.1:47198/task");
      signals.push(JSON.parse(req.body).event);
      return {status:204};
    }});
    await ctx.route("**/*", route => route.request().url() === url ?
      route.fulfill({contentType:"text/html",body:fixture}) : route.abort());
    async function newTab(tab) {
      const page = await ctx.newPage();
      pages.set(tab, page);
      page.setDefaultTimeout(4500);
      await page.exposeFunction("send", message => new Promise(resolve => receive(message, {tab:{id:tab}}, resolve)));
      await page.exposeFunction("getPosition",()=>({panelPosition:local.panelPosition}));
      await page.exposeFunction("savePosition",data=>{local.panelPosition=data.panelPosition;});
      page.on("dialog", d => accept ? d.accept(d.type()==="prompt" ?
        (d.message().includes("标注") ? "12.4" : "JupyterLab 无法打开") : undefined) : d.dismiss());
      await page.addInitScript(s => {
        const timeout = window.setTimeout, now = Date.now;
        window.offset = 0;
        Date.now = () => now() + window.offset;
        window.setTimeout = (fn, ms, ...args) => timeout(fn, [15000,45000].includes(ms) ? 1800 : ms, ...args);
        window.chrome.storage = {local:{get:window.getPosition,set:window.savePosition}};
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
    if (process.argv.includes("--ai")) {
      const field = key=>p.locator("#"+key);
      const fill = async plan=>{
        if (!await field("aiPlan").isVisible()) await p.locator("#aiBox summary").click();
        await field("aiPlan").fill(JSON.stringify(plan,null,2));
        await field("aiImport").click();
      };
      const plan = {mode:"clone",gpu:["RTX 4090"],min_vram:24,max_price:2,clone_after:15};
      await open(row("北京A区 / 360机<br>"+id).replace("RTX 3090","RTX 3090 × 1卡"));
      await fill({...plan,charge:true});
      assert.equal(await field("mode").inputValue(),"wait");
      await fill({...plan,command:"python train.py"});
      assert.equal(await field("mode").inputValue(),"wait");
      await fill(plan);
      assert.equal(await field("models").inputValue(),"RTX 4090");
      assert.equal(await field("grace").inputValue(),"15");
      assert.equal(await field("cap").inputValue(),"2");
      await field("avoid").fill("111机");
      await field("charge").check();
      await fill({...plan,max_price:5});
      assert.equal(await field("cap").inputValue(),"2");
      await fill({...plan,max_price:1.5});
      assert.equal(await field("avoid").inputValue(),"111机");
      assert(!await field("charge").isChecked());
      await check([]);
      await open(row(id)+row(other).replace("RTX 3090","RTX 4090"));
      await fill({mode:"wait",gpu:["3090"],retry_seconds:30,wait_minutes:120});
      assert.equal(await p.locator("#pool input").count(),1);
      assert(await toggle.isDisabled());
      assert.equal(await field("interval").inputValue(),"30");
      assert.equal(await field("limit").inputValue(),"120");
      await check([]);
      await open();
      const rent = {mode:"rent",gpu:["3090"],cards:2,region:"北京A区",max_price:3,cuda:"12.1"};
      await p.setViewportSize({width:1280,height:1060});
      await p.locator("#aiBox summary").click();
      await field("aiPlan").fill(JSON.stringify(rent));
      await shot("ai");
      const create = new URL("/create",url).href;
      await ctx.route(create, route=>route.fulfill({contentType:"text/html",body:html("")}));
      await fill(rent);
      await p.waitForURL(create);
      await field("aiMessage").filter({hasText:"保持预演"}).waitFor();
      assert.equal(await field("region").inputValue(),"北京A区");
      assert.equal(await field("driver").inputValue(),"12.1");
      assert.equal(await field("cards").inputValue(),"2");
      assert(!await field("charge").isChecked());
      assert(!store.active && !store["draft-1"]);
      await check([]);
      console.log("PASS",channel,"AI import, safe controls, wait filters, clone and rental handoff");
      return;
    }
    if (process.argv.includes("--market") || process.argv.includes("--both")) {
      await require("./market_cases.cjs")({ctx,p,open,shot,id,row,toggle,out,url,local,api,newTab,pages,html,store});
      console.log("PASS",channel,b.version(),"offline clone + rental, quote and submission guards");
      return;
    }
    await open(row(id)+row(id)); assert(await toggle.isDisabled());
    await open(row(id, "运行中")); assert(await toggle.isDisabled());
    await open(row(id, "关机中")); assert(await toggle.isDisabled());
    await open(row(id+"...")); assert(await toggle.isDisabled());
    await open(row("Workstation 1<br>实例 ID："+id)); assert.equal(await target.inputValue(), id);
    await open(row("华北区 / A1机<br>z3x235-jk4ftc<br>工作站")); assert.equal(await target.inputValue(), "z3x235-jk4ftc");
    const named = row("北京A区 / 360机<br>"+id).replace("RTX 3090","RTX 2080 Ti × 1卡");
    await open(named);
    assert.equal(await target.locator("option:checked").innerText(), "北京A区/360机/RTX 2080 Ti * 1卡");
    assert.equal(await target.inputValue(),id);
    assert.match(await p.locator("#selectionInfo").innerText(),/未标注/);
    await p.locator("#annotate").click();
    await p.locator("#selectionInfo").filter({hasText:"12.4"}).waitFor();
    await open(named);
    assert.match(await p.locator("#selectionInfo").innerText(),/12.4（手动）/);
    await open(named.replace("RTX 2080 Ti",'<span title="最高支持 CUDA 版本：12.8">RTX 2080 Ti</span>'));
    assert.match(await p.locator("#selectionInfo").innerText(),/12.8/);
    await shot("choose");
    await open(named.replace("RTX 2080 Ti",'<span aria-describedby="tip">RTX 2080 Ti</span>')+
      '<tr hidden><td><span id="tip" role="tooltip">CUDA 最高支持 12.6</span></td></tr>');
    assert.match(await p.locator("#selectionInfo").innerText(),/12.6/);
    await open(named+named.replace(id,other));
    assert.match(await target.locator("option").nth(1).innerText(),new RegExp(id));
    await open(row(id, "已关机", "disabled"));
    await p.locator("#limit").selectOption("1440");
    await p.locator("#interval").selectOption("15");
    await toggle.click();
    await p.locator("#clock").filter({hasText:"秒后刷新"}).waitFor();
    assert(store.active.end - Date.now() > 86390000);
    await p.waitForEvent("load");
    await p.locator("#clock").filter({hasText:/1[45] 秒后刷新/}).waitFor();
    await toggle.click();
    assert.equal(await p.locator("#limit").inputValue(),"1440");
    assert.equal(await p.locator("#interval").inputValue(),"15");
    const a = row("北京A区 / 360机<br>"+id).replace("RTX 3090","RTX 3090 * 1卡 CUDA 12.10");
    const bRow = row("北京B区 / 117机<br>"+other).replace("RTX 3090","RTX 4090D * 1卡 CUDA 12.1");
    const pair = a+bRow+row("b09adf-1055");
    await open(pair);
    await p.locator("#multi summary").click();
    await p.locator("#cuda").fill("12.2");
    assert.equal(await p.locator("#pool input").count(),1);
    await p.locator("#gpu").fill("4090");
    await p.locator("#cuda").fill("12.1");
    assert.equal(await p.locator("#pool input").count(),0);
    await p.locator("#gpu").fill("3090,4090D");
    assert.equal(await p.locator("#pool input").count(),2);
    await p.locator("#compare").selectOption("eq");
    assert.equal(await p.locator("#pool input").count(),1);
    await p.locator("#compare").selectOption("min");
    await p.locator("#pool input").first().check();
    await p.locator("#pool input").last().check();
    await shot("pool");
    await p.locator("#pool button").first().click();
    await p.waitForFunction(()=>document.querySelector("#hello-gpu").shadowRoot.querySelectorAll("#pool input").length===1);
    await toggle.click();
    await p.waitForFunction(()=>window.clicked.length===1);
    await check(["北京B区 / 117机\n"+other]);
    await open(a);
    assert(await toggle.isDisabled());
    await target.selectOption("!");
    await p.locator("#manual").fill(id);
    assert(await toggle.isDisabled());
    await p.locator("#black summary").click();
    await p.locator("#blocked button").click();
    await p.waitForFunction(()=>document.querySelector("#hello-gpu").shadowRoot.querySelector("#blocked").children.length===0);
    await open(row(id,"已关机","disabled")+bRow);
    await p.locator("#multi summary").click();
    await p.locator("#pool input").first().check();
    await p.locator("#pool input").last().check();
    await toggle.click(); await p.waitForFunction(()=>window.clicked.length===1); await check(["北京B区 / 117机\n"+other]);
    await open(row(id)+row(other)); assert(await toggle.isDisabled());
    await target.selectOption("!");
    await p.locator("#manual").fill(id.slice(0,6)); assert(await toggle.isDisabled());
    await target.selectOption(id);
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
    await open(row(id),popup("确认开机吗？按小时计费"));
    await p.locator("#pair summary").click();
    await p.locator("#code").fill("a".repeat(24));
    await toggle.click();
    await out.filter({hasText:"手动核对"}).waitFor();
    await check([id]);
    await p.evaluate(()=>{document.querySelector(".el-message-box").remove();document.querySelector("td:nth-child(2)").innerText="开机中";});
    await out.filter({hasText:"已通知桌面端"}).waitFor();
    assert.deepEqual(signals,["check","ready"]);
    await open(row(id),'document.body.insertAdjacentHTML("beforeend",\'<div class="el-message">空闲GPU不足</div>\')');
    await toggle.click(); await p.waitForTimeout(600);
    assert.match(await p.locator("#clock").innerText(), /秒后刷新/);
    await p.evaluate(() => window.offset=3601000);
    await p.waitForTimeout(1500); await check([id]); assert.match(await out.innerText(), /到期/);
    console.log("PASS", channel, b.version(), "offline UI with simulated storage, tabs and AutoDL");
  } finally { await b.close(); }
}
run().catch(e => { console.error(e); process.exitCode=1; });
