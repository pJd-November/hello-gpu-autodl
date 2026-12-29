const {chromium} = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");
const dir = path.resolve(__dirname, "..", "autodl-wait");
const channel = process.argv[2] || "msedge";
const url = "https://www.autodl.com/console/instance/list";

(async () => {
  const ctx = await chromium.launchPersistentContext("", {
    channel, headless:true, ignoreDefaultArgs:["--disable-extensions"],
    args: ["--disable-extensions-except=" + dir, "--load-extension=" + dir]
  });
  try {
    const page = ctx.pages()[0];
    page.setDefaultTimeout(5000);
    if (process.argv.includes("--both")) {
      await require("./live_extension_race.cjs")(ctx,page,url);
      return;
    }
    let count = 0;
    ctx.on("requestfailed", r => {if (r.url().includes("127.0.0.1")) console.log(r.failure());});
    await ctx.route("**/*", route => {
      if (process.env.HELLO_TEST_CODE && route.request().url() === "http://127.0.0.1:47198/task") return route.continue();
      if (route.request().url() !== url) return route.abort();
      const action = ++count === 1 ?
        'document.body.insertAdjacentHTML("beforeend",\'<div class="el-message-box">空闲GPU不足，是否无卡开机？<button onclick="window.clicks++">确定</button></div>\')' :
        'document.querySelectorAll("td")[1].innerText="开机中"';
      return route.fulfill({contentType:"text/html", body:
        '<meta charset="utf-8"><div class="instance-table"><table><tbody><tr class="el-table__row">' +
        '<td>123456-abcd</td><td>已关机</td><td>RTX</td><td><button onclick="clicked()" tabindex="-1">开机</button></td>' +
        '</tr></tbody></table></div><script>window.clicks=0;function clicked(){window.clicks++;' + action + '}</script>'});
    });
    page.on("dialog", d => d.accept());
    await page.goto(url);
    await page.waitForSelector("#hello-gpu");
    await page.waitForTimeout(600);
    console.log(channel, ctx.browser().version(), "workers", ctx.serviceWorkers().length);
    // Fold, mode, AI, block, target, CUDA note, candidates, blacklist, pairing.
    for (let i = 0; i < 9; i++) await page.keyboard.press("Tab");
    if (process.env.HELLO_TEST_CODE) {
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await page.keyboard.type(process.env.HELLO_TEST_CODE);
    }
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(1200);
    if (await page.evaluate(() => window.clicks) !== 1) throw new Error("No first click: "+await page.title());
    assert.equal(await ctx.serviceWorkers()[0].evaluate(async () =>
      Boolean((await chrome.storage.session.get("active")).active)), true);
    await page.waitForEvent("load", {timeout:53000});
    await page.waitForTimeout(1500);
    assert.equal(count, 2);
    assert.equal(await page.evaluate(() => window.clicks), 1);
    assert.match(await page.title(), /开机中/);
    console.log("PASS unpacked extension, 45-second retry, simulated AutoDL page");
  } finally { await ctx.close(); }
})().catch(e => { console.error(e); process.exitCode=1; });
