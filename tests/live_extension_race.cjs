// Real extension service worker and isolated worlds; no live AutoDL requests.
const assert = require("node:assert/strict");
module.exports = async (ctx,page,url)=>{
  const clone = new URL("/cloneInstance?id=123456-abcd&region=beijing-A&expand_size=0&copy_data_disk=1&image_cuda=12.1",url).href;
  let visits=0,starts=0,orders=0;
  await ctx.exposeFunction("power",()=>{starts++;});
  await ctx.exposeFunction("order",()=>{orders++;});
  await ctx.route("**/*",route=>{
    const dest=route.request().url();
    if (![url,clone].includes(dest)) { console.log("unmatched fixture",dest.slice(0,180)); return route.abort(); }
    const list=dest===url;
    const full=list && ++visits===1;
    const radio = name=>'<label><input checked type="radio">'+name+'</label>';
    const body=list ?
      '<div class="instance-table"><table><tbody><tr class="el-table__row"><td>北京A区 / 360机<br>123456-abcd</td>'+
      '<td>已关机'+(full?" 空闲GPU不足":"")+'</td><td>RTX 3090 × 1卡</td><td>'+
      '<button tabindex="-1" onclick="power();document.querySelectorAll(\'td\')[1].innerText=\'开机中\'">开机</button>'+
      '<button tabindex="-1" aria-describedby="tools" onmouseenter="document.getElementById(\'tools\').hidden=false">更多</button></td></tr></tbody></table></div>'+
      '<div id="tools" class="el-popover" hidden><div>转包年包月</div>'+
      '<div><span onclick="document.querySelector(\'dialog\').show()">克隆实例</span><span>新</span></div>'+
      '<div>跨实例拷贝数据</div><div>释放实例</div></div>'+
      '<dialog role="dialog">克隆实例<label class="is-active">克隆给自己</label><label class="is-checked">系统盘</label>'+
      '<label><input type="checkbox">数据盘</label><button onclick="location.assign(\''+clone.replaceAll('&','&amp;')+'\')">继续</button></dialog>' :
      radio("按量计费")+radio("北京A区")+radio("RTX 3090 (1/8)")+radio("1")+
      '<table><thead><tr><th>选择</th><th>主机</th><th>GPU</th><th>空闲GPU</th><th>驱动</th></tr></thead>'+
      '<tbody><tr><td><input name="host" type="radio" value="h333"></td><td>333机</td><td>RTX 3090 24GB</td><td>1/8</td><td>CUDA:12.8</td></tr></tbody></table>'+
      '实例规格：GPU型号 RTX 3090 × 1卡 数据盘 免费 50GB 付费 0GB 以实例：123456-abcd的系统创建新实例'+
      ' 配置费用：￥1.20/时 日常费用：￥0/日 <button onclick="order()">创建并开机</button>';
    return route.fulfill({contentType:"text/html",body:'<meta charset="utf-8">'+body});
  });
  page.on("dialog",d=>d.accept());
  // Chromium can start a tabs.create navigation before Playwright can route it.
  // Attach to a blank helper first, then navigate under interception.
  await ctx.setOffline(true);
  const worker=ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await worker.evaluate(()=>{
    const create=chrome.tabs.create.bind(chrome.tabs);
    chrome.tabs.create=options=>create({...options,url:"about:blank"});
  });
  const helper=ctx.waitForEvent("page",{timeout:13000}).then(child=>child.goto(url));
  await page.goto(url);
  await page.waitForSelector("#hello-gpu");
  await page.waitForTimeout(550);
  const tab=async n=>{for(let i=0;i<n;i++)await page.keyboard.press("Tab");};
  await tab(2);
  await page.keyboard.press("ArrowDown");
  await tab(6);
  await page.keyboard.press("ArrowDown");
  await tab(3);
  await page.keyboard.type("2");
  await tab(2);
  await page.keyboard.press("Space");
  await tab(3);
  await page.keyboard.press("Enter");
  try {
    await page.waitForURL(clone,{timeout:8500});
    await helper;
    await page.waitForFunction(()=>document.title.includes("原机已启动"),null,{timeout:19000});
    assert.deepEqual([visits,starts,orders],[2,1,0]);
    const snapshot=await ctx.serviceWorkers()[0].evaluate(async()=>chrome.storage.session.get(null));
    assert(Object.values(snapshot).some(v=>v.lines?.some(x=>x.includes("原机可尝试开机"))));
    console.log("PASS real extension two-tab arbitration on local fixtures");
  } catch (error) {
    console.error("counts",visits,starts,orders,await page.title());
    console.error(await ctx.serviceWorkers()[0].evaluate(async()=>chrome.storage.session.get(null)));
    throw error;
  }
};
