# Hello GPU · AutoDL 原实例等卡助手

给想继续使用原来那台 AutoDL 普通容器实例的人。选一台关机实例，设好最长等待时间，确认后尝试有卡开机。缺卡时每 45 秒刷新一次。支持电脑端 Edge 和 Chrome。

**[下载安装包](https://github.com/pJd-November/hello-gpu-autodl/releases/latest/download/Hello-GPU.zip)**　·　[查看发布记录](https://github.com/pJd-November/hello-gpu-autodl/releases)　·　[打开 AutoDL 实例列表](https://www.autodl.com/console/instance/list)

> **开机会产生费用。** 有卡时可能立即开机。等待时长限制的是重试时间，开机后按平台价格持续计费，没有最高价限制。停止等待不会撤销已提交的开机请求。请核对控制台状态，用完自行关机。

| 选择要开的实例 | 缺卡时查看倒计时 |
| :---: | :---: |
| ![选择实例和最长等待时间](docs/choose.png) | ![等待进度和停止按钮](docs/waiting.png) |

截图使用模拟实例。扩展只尝试打开选定的原实例，不新租、不克隆、不自动关机。

## 第一次安装

1. 下载上面的 **Hello-GPU.zip**，右键选择“全部解压”，放到长期保留的位置。双击解压后的 **安装指南.html** 可以查看离线教程，里面有复制地址的按钮。
2. 按下表打开你使用的浏览器扩展管理页。把地址复制到地址栏，按回车。
3. 开启开发者模式，点击加载按钮，选中解压后的 **autodl-wait** 文件夹。选到能看到 `manifest.json` 的这一级即可。
4. 扩展管理页出现 **Hello GPU · AutoDL 等卡助手** 后，刷新已打开的 AutoDL 页面。更新旧版时先停止等待，停用或移除旧版再加载新版，避免重复操作。

| 浏览器 | 地址栏输入 | 在扩展管理页操作 |
| --- | --- | --- |
| Microsoft Edge | `edge://extensions/` | 开发人员模式 → 加载解压缩的扩展 |
| Google Chrome | `chrome://extensions/` | 开发者模式 → 加载已解压的扩展程序 |

下载的是源代码 ZIP 也可以使用，解压后进入项目目录再选 **autodl-wait**。日常使用无需安装 Node.js、Python 或油猴。安装后请保留该文件夹。

## 开始等卡

1. 在装好扩展的浏览器中登录 AutoDL，打开[普通容器实例列表](https://www.autodl.com/console/instance/list)。目标实例应当已关机，且刷新后仍在当前页。建议放在第一页。
2. 在右下角选择目标。只有一台可选时会自动选中。请对照列表核对完整 ID、GPU 规格和当前价格。若选择“手动输入完整 ID”，也必须能在页面上唯一匹配到该实例。
3. 最长等待可选 15、30、60、120 分钟，默认 60 分钟。点击 **开始等卡** 并确认。请保留这个标签页，让电脑保持唤醒。浏览器后台限速可能推迟刷新。
4. 出现 **开机中** 或 **运行中** 后，去控制台核实实际状态、GPU 和计费。助手不会启动训练。要提前退出，点 **停止等待**。面板右上角的减号只会收起面板。
5. 点击浏览器工具栏里的 Hello GPU 图标可返回任务页或打开列表。同一个浏览器配置内只运行一项任务。不同浏览器或配置之间不会互相协调，请勿同时操作同一实例。

## 常见问题

**没有助手面板**　确认已启用扩展并允许访问 AutoDL 控制台。刷新实例列表。扩展用于普通容器实例，不支持 Pro、算力市场或新租实例。

**开始按钮是灰色**　检查登录状态、列表分页、完整 ID 和关机状态。重复、截断、未识别的 ID 会被跳过。平台改版可能影响识别。

**弹窗需要人工处理**　自动确认要求弹窗中有完整目标 ID、明确的开机文字和唯一可用的确认按钮。若只显示价格、出现验证码、限流、未知提示或提交结果不明，助手会停止。先检查控制台是否已经受理，再决定是否继续。

**关闭或刷新后不再等待**　只有助手自己发起的缺卡刷新会恢复任务。手动刷新、关闭标签页或退出浏览器后请检查平台状态，需要时重新开始。

**如何更新和卸载**　停止等待后，用新版扩展文件替换旧文件，在扩展管理页点击重新加载，再刷新实例列表。卸载时在管理页移除扩展即可。

## 权限与验证范围

这是非官方浏览器扩展。它使用当前网页登录状态，通过页面可见按钮操作，不读取密码、Cookie 或 Token，不调用私有 API，不接入推送服务。脚本仅在 AutoDL 控制台匹配的页面加载。扩展使用 `storage` 在浏览器会话内协调任务并在自动刷新时临时保存目标 ID、列表地址和截止时间。反馈问题请遮挡实例 ID、账号、余额和 SSH 信息。

使用前请确认符合平台规则。扩展不提供排队优先权，也无法保证抢到 GPU。可查阅 [AutoDL 实例类型](https://www.autodl.com/docs/instance_pro/)、[计费说明](https://www.autodl.com/docs/price/)、[Edge 安装说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)和 [Chrome 安装说明](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)。

### 开发者测试

在装有 Node.js 和相应浏览器的测试环境执行以下命令。前两项使用模拟扩展接口检查面板、跨标签页互斥和计费确认，第三项在 Edge 临时配置中加载完整扩展并等待一次实际的 45 秒重试。测试页面均为本地模拟，不会在真实账户上付费开机。Chrome 的完整扩展手动安装流程及真实 AutoDL 账号尚未实测。

```sh
npm install --no-save --package-lock=false playwright
node tests/autodl_wait_check.cjs chrome
node tests/autodl_wait_check.cjs msedge
node tests/autodl_extension_check.cjs msedge
```
