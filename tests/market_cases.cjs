const assert = require("node:assert/strict");

module.exports = async ({ctx,p,open,shot,id,row,toggle,out,url,local}) => {
  p.setDefaultTimeout(9500);
  await p.setViewportSize({width:1280,height:1400});
  const ui = key => p.locator("#"+key);
  const image = ["PyTorch","2.1.0","3.10(ubuntu22.04)","12.1"];
  const radio = (name,type="radio") => '<label><input type="'+type+'" checked>'+name+'</label>';
  const host = (number,price,driver) => '<tr><td><input name="host" type="radio" value="h'+number+'"></td>'+
    '<td>'+number+'机</td><td>RTX 3090 24GB</td><td>2 / 8</td><td>CUDA：'+driver+'</td><td>￥'+price+'/时</td></tr>';
  let total = "1.20", daily = "0", wrongSource = false;
  let orders = 0;
  await p.exposeFunction("order",()=>{ orders++; });
  const create = new URL("/create",url).href;
  await ctx.route(/\/(create|cloneInstance)(\?|$)/, route => {
    const clone = route.request().url()!==create;
    const form = clone ? '以实例：'+(wrongSource?"other-id":id)+'的系统创建新实例' :
      radio("基础镜像")+'<div class="el-cascader"><input readonly value="'+image.join(" / ")+'"></div>';
    return route.fulfill({contentType:"text/html",body:'<meta charset="utf-8">'+
      radio("按量计费")+radio("北京A区")+radio("RTX 3090 (6/8)","checkbox")+radio("1")+
      '<table><thead><tr><th>选择</th><th>编号</th><th>型号</th><th>空闲 GPU</th><th>驱动</th><th>单价</th></tr></thead><tbody>'+
      host(360,0.5,"12.8")+host(111,0.7,"12.8")+host(222,0.8,"11.8")+host(333,1.2,"12.8")+host(444,3,"12.8")+
      '</tbody></table>实例规格：GPU型号 RTX 3090 × 1卡 数据盘 免费 50GB 付费 0GB '+form+
      ' 配置费用：￥'+total+'/时 日常费用：￥'+daily+'/日 <button onclick="order()">创建并开机</button>'+
      '<script>window.clicked=[];</script>'});
  });
  const expect = async text => {
    try { await out.filter({hasText:text}).waitFor(); }
    catch (e) { console.error("page",p.url(),await ui("hello-gpu").evaluate(x=>x.shadowRoot.textContent.slice(-530))); throw e; }
  };
  const source = async (state="已关机") => {
    await open(row("北京A区 / 360机<br>"+id,state,"disabled").replace("RTX 3090","RTX 3090 × 1卡")
      .replace("</td></tr>",'<button onclick="document.querySelector(\'ul\').hidden=false">更多</button></td></tr>'));
    await p.evaluate(id=>{
      document.body.insertAdjacentHTML("beforeend",'<ul hidden><li>释放实例</li><li>克隆实例</li></ul>'+
        '<div role="dialog" hidden>克隆实例<label class="is-active">克隆给自己</label><label>克隆给他人</label>'+
        '<label><input type="checkbox" checked disabled>系统盘</label>'+
        '<label><input type="checkbox">数据盘</label>'+'<button>继续</button></div>');
      const box = document.querySelector("[role=dialog]");
      document.querySelector("li:last-child").onclick=()=>{box.hidden=false;};
      box.querySelector("button").onclick=()=>{
        const copy = box.querySelectorAll("input")[1]?.checked ? 1 : 0;
        location.href="/cloneInstance?id="+id+"&region=beijing-A&expand_size=0&copy_data_disk="+copy+"&image_cuda=12.1";
      };
    },id);
    await ui("mode").selectOption("clone");
    await ui("cap").fill("1.50");
    await p.locator("#extra summary").click(); await ui("avoid").fill("111机");
  };
  const tutorial = async name => {
    await p.locator("#extra summary").click();
    await p.evaluate(()=>document.querySelector("#hello-gpu").shadowRoot.activeElement?.blur());
    await shot(name);
  };
  const submit = async () => { await ui("charge").check(); await toggle.click(); };
  // Advance only the simulated source tab past its grace period on the next retry.
  await p.addInitScript(()=>document.addEventListener("DOMContentLoaded",()=>{
    if (!sessionStorage.getItem("nextCheck")) return;
    sessionStorage.removeItem("nextCheck");
    window.offset=301000;
    document.body.insertAdjacentHTML("beforeend",'<ul hidden><li>克隆实例</li></ul><div role="dialog" hidden>克隆实例<label class="is-active">克隆给自己</label><label class="is-checked">系统盘</label></div>');
    document.querySelector("li").onclick=()=>document.querySelector("[role=dialog]").hidden=false;
  }));
  await source("已关机 空闲GPU不足");
  await p.evaluate(()=>sessionStorage.setItem("nextCheck","yes"));
  await ui("grace").selectOption("5");
  await submit();
  await ui("clock").filter({hasText:"秒后刷新"}).waitFor();
  assert.deepEqual(await p.evaluate(()=>window.clicked),[]);
  await p.waitForEvent("load");
  await expect("数据盘不可选");
  assert.equal(orders,0);
  wrongSource = true;
  await source(); await submit(); await expect("系统盘来源不符"); assert.equal(orders,0);
  wrongSource = false;
  await source(); await tutorial("clone");
  await toggle.click(); await expect("未提交");
  assert.match(await p.locator("input[name=host]:checked").inputValue(),/^h333$/);
  assert.equal(orders,0);
  await submit(); await expect("已点击一次"); assert.equal(orders,1);
  assert(local.receipt);
  await p.reload(); await ui("review").click();
  await ui("receipt").waitFor({state:"hidden"});
  assert(!local.receipt);
  await open();
  await ui("mode").selectOption("rent"); await toggle.click(); await p.waitForURL(create);
  await ui("readForm").click(); await ui("cap").fill("1.50");
  await p.locator("#extra summary").click(); await ui("avoid").fill("360,111");
  await tutorial("rent");
  await p.evaluate(()=>document.querySelector(".el-cascader input").value="");
  await p.evaluate(parts=>{
    const input = document.querySelector(".el-cascader input");
    const add = i=>{
      const menu = document.createElement("div");
      menu.className="el-cascader-menu";
      menu.innerHTML='<button class="el-cascader-node">'+parts[i]+'</button>';
      menu.firstChild.onclick=()=>{if(i===3)input.value=parts.join(" / ");else add(i+1);};
      document.body.append(menu);
    };
    input.onclick=()=>add(0);
  },image);
  await submit(); await expect("已点击一次"); assert.equal(orders,2);
  await p.reload(); await ui("readForm").click(); await ui("cap").fill("2");
  await submit(); await expect("上次下单结果待核对"); assert.equal(orders,2);
  await ui("review").click();
  await ui("receipt").waitFor({state:"hidden"});
  for (const scenario of ["over","disk"]) {
    total = scenario==="over"?"3.50":"1.20";
    daily = scenario==="disk"?"1":"0";
    await p.reload(); await ui("readForm").click(); await ui("cap").fill("1.50");
    await submit();
    await expect(scenario==="over"?"等待刷新":"日价无法核实");
    if (scenario==="over") await toggle.click();
    assert.equal(orders,2);
  }
};
