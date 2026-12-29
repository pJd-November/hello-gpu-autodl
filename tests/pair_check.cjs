const {spawn} = require("node:child_process");
const path = require("node:path");
const assert = require("node:assert/strict");
const server = spawn(process.env.TEST_PYTHON || "python", [path.join(__dirname, "pair_server.py")], {
  windowsHide:true, stdio:["ignore","pipe","inherit"]
});
const lines = require("node:readline").createInterface({input:server.stdout});
let paired = false, ok = false;
lines.on("line", line => {
  if (line === "paired") {paired=true; return;}
  assert.match(line,/^[a-f0-9]{24}$/);
  const browser = spawn(process.execPath,[path.join(__dirname,"autodl_extension_check.cjs"), "msedge"], {
    env:{...process.env, HELLO_TEST_CODE:line}, windowsHide:true, stdio:"inherit"
  });
  browser.on("exit", code => {
    ok = code === 0;
    if (!ok) server.kill();
  });
});
process.on("beforeExit", () => {
  assert(ok && paired, "Missing paired browser or client event");
  console.log("PASS paired local desktop");
});
