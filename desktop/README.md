# Hello GPU 2.2.3 构建与测试

日常使用请下载 [Windows x64 附件](https://github.com/pJd-November/hello-gpu-autodl/releases/latest/download/Hello-GPU.zip)。以下步骤供开发者复现，在项目根目录以 PowerShell 执行。

## 构建

使用带有 Tcl/Tk 的 CPython 3.12 x64。工作台将 SSH 和传输依赖一起打包。云端 runner.py 只使用 Python 标准库。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r desktop\requirements.txt
.\desktop\build.ps1
.\desktop\package.ps1
```

生成目录是 dist/bin/HelloGPU。请保留 _internal 和程序的相对位置。工作台的 --self-test 在临时目录构造隐藏界面、加载图标并填充示例，不打开 SSH 连接。

## 测试

Python 测试需要 Git Bash 或 Linux Bash。浏览器测试需要 Node.js、Playwright 和已安装的相应浏览器。配对测试使用临时 Edge 配置和本机 127.0.0.1:47198，运行前先退出其他正在等待配对的任务。

```powershell
$env:TEST_PYTHON = (Resolve-Path .venv\Scripts\python.exe).Path
& $env:TEST_PYTHON tests/test_ai.py
& $env:TEST_PYTHON tests/test_desktop.py
& $env:TEST_PYTHON tests/test_transport.py
npm install --no-save --package-lock=false playwright
node tests/autodl_wait_check.cjs chrome
node tests/autodl_wait_check.cjs msedge
node tests/autodl_wait_check.cjs chrome --market
node tests/autodl_wait_check.cjs msedge --market
node tests/autodl_wait_check.cjs chrome --ai
node tests/autodl_wait_check.cjs msedge --ai
node tests/autodl_wait_check.cjs chrome --market --menu
node tests/autodl_wait_check.cjs chrome --market --disk
node tests/autodl_wait_check.cjs chrome --both
node tests/autodl_wait_check.cjs msedge --both
node tests/autodl_extension_check.cjs msedge --both
node tests/pair_check.cjs
```

- 克隆菜单测试覆盖带“新”角标的菜单项、悬停展开、禁用项、重复项和菜单与来源不匹配。
- 同时等卡使用两页本地模拟数据，覆盖原机优先、新机先可用、明确缺卡后克隆、回执不明、预演、加载恢复和诊断脱敏。Edge 完整扩展测试使用离线浏览器上下文，先打开空白辅助页，再导航到模拟的实例列表，以便拦截新标签页的首次请求。
- AI 向导测试使用临时目录和离线替身，检查摘要、无密钥提示词、HTTPS 请求和错误响应、导入验证、预算、命令及关机授权。浏览器 --ai 测试覆盖筛选、保留排除名单、拒绝超限和跨页草稿。未调用真实收费模型。
- 两种浏览器的模拟页面用替代的扩展接口验证筛选、黑名单、候选轮换、跨标签页互斥、确认、停止与超时。Edge 另加载完整扩展，真实等待 45 秒再刷新，通过本机服务测试一次性配对。
- `--market --disk` 验证标题栏拖动、刷新恢复、边界和复位，双盘与仅系统盘切换，取消预选扩容、禁用与回弹、换机、原扩容限价和锁定后变价。使用模拟页面，不涉及真实订单。
- 新租和克隆使用本地合成页面模拟跳转、选机、选择镜像和下单。测试预演、来源不符、缺少数据盘、时价超限、额外日费和刷新后的下单保护。不会访问真实账户或付款。
- 本地 Bash 执行样例任务，检查文件变更、失败退出、丢失提交回执、恢复、完整性和关机保护。回环 SSH/SFTP 测试使用临时主机密钥，检查主机指纹和大文件断点续传。关机使用替身，测试不触发系统关机。
- 尚未用真实 AutoDL 付费实例测试整条链路，包括平台页面、Linux 守护进程启动和实际关机。Chrome 测试使用模拟扩展接口。首次实机运行请先使用回传示例并保持自动关机关闭。
- 桌面端使用 Paramiko 等第三方库。版本记录见 requirements.txt，安装包附带相应许可证与库元数据。上游源代码可从相应 PyPI 版本页面下载。
