"""Guided, review-only configuration for the desktop and the extension."""
import json
import queue
import threading
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from tkinter.scrolledtext import ScrolledText

import ai_config as ai

BLUE = "#2455d8"
NAVY = "#15244b"
PRESET = ("https://api.deepseek.com", "deepseek-flash")
LABELS = {"mode":"选卡方式","gpu":"显卡","cuda":"驱动支持下限","cards":"卡数","min_vram":"每卡显存 GB",
          "region":"地区","image":"基础镜像","max_price":"新机上限 元/时","clone_after":"原机优先 分钟",
          "wait_minutes":"最长等待 分钟","retry_seconds":"重试间隔 秒","name":"任务名","work":"云端项目",
          "output":"结果子目录","download":"必需文件","auto_shutdown":"建议自动关机","notes":"AI 提示",
          "command":"待核对的前台命令"}


def text(box):
    return box.get("1.0","end-1c").strip()


def replace(box, value):
    box.delete("1.0","end")
    box.insert("1.0",value)


def summary(plan):
    lines = []
    for k, title in LABELS.items():
        if k not in plan:
            continue
        v = plan[k]
        if k=="mode":
            v = ai.MODES[v]
        elif k=="auto_shutdown":
            v = "是（仍需在工作台勾选）" if v else "否"
        elif isinstance(v,list):
            v = ", ".join(v)
        lines.append(title+"　"+str(v))
    return "\n".join(lines)


class Wizard:
    def __init__(self, app):
        self.app = app
        self.win = w = tk.Toplevel(app.root)
        w.title("Hello GPU   /   AI 帮我配置")
        w.configure(bg="white")
        w.geometry(f"760x{min(710, w.winfo_screenheight()-80)}")
        w.minsize(655,530)
        w.transient(app.root)
        w.grab_set()
        self.plan = None
        self.running = False
        self.status = tk.StringVar(value="先描述需求。已有 JSON 可直接点第 3 步。")
        tk.Label(w,text="AI 帮我配置    /    先预览，再填入",bg=NAVY,fg="white",padx=18,pady=12,
                 font=("Microsoft YaHei UI",13,"bold"),anchor="w").pack(fill="x")
        self.tabs = ttk.Notebook(w)
        self.tabs.pack(fill="both",expand=True,padx=12,pady=10)
        tk.Label(w,textvariable=self.status,bg="#edf3ff",fg=NAVY,padx=10,pady=8,
                 justify="left",anchor="w",wraplength=620).pack(fill="x")
        self.steps = []
        for title in ("1  描述需求", "2  选择 AI", "3  导入回复", "4  核对并填写"):
            frame = tk.Frame(self.tabs,bg="white",padx=13,pady=8)
            self.steps.append(frame)
            self.tabs.add(frame,text="  "+title+"  ")
        first, send, reply, review = self.steps
        self.note(first,"想训练什么？例如“用 train.py 训练 100 轮，原机等 15 分钟再克隆，下载 best.pt 和 CSV”。")
        self.goal = self.box(first,4)
        line = self.line(first)
        self.cap = self.entry(line,"新机整机上限（元/时，可留空）",10)
        self.button(line,"填入示例",self.demo)
        self.note(first,"可选 · 只提取根目录的常见入口、参数名和依赖。云端检查需已开机并测试过 SSH。")
        line = self.line(first)
        self.button(line,"选本地项目",self.local)
        self.button(line,"读取云端项目与环境",self.cloud)
        self.button(line,"清空摘要",lambda:replace(self.info,""))
        self.info = self.box(first,4,True)
        self.note(first,"上方摘要可编辑。不要填写密钥、密码、配对码或私人数据。")
        self.button(self.line(first),"下一步 · 预览提示词",self.prepare,True)

        self.note(send,"下框是将复制或发送的完整提示词，可修改。免 Key 请复制给常用 AI，再带着回复回到第 3 步。")
        self.prompt = self.box(send,4,True)
        self.button(self.line(send),"免 Key · 复制提示词",self.copy_prompt,True)
        self.note(send,"也可使用自己的 API，按服务商规则计费。密钥仅本次请求使用，切换服务或关闭向导即清空。")
        line = self.line(send)
        self.provider = ttk.Combobox(line,width=21,state="readonly",values=("DeepSeek","自定义兼容接口"))
        self.provider.current(0)
        self.provider.pack(side="left",padx=(0,6))
        self.provider.bind("<<ComboboxSelected>>",self.set_provider)
        self.model = self.entry(line,"模型 ID",22,expand=True)
        self.url = self.entry(self.line(send),"HTTPS 接口",48,expand=True)
        self.key = self.entry(self.line(send),"API Key",34,expand=True,show="●")
        self.set_provider()
        self.button(self.line(send),"使用我的 API 生成",self.generate,True)

        self.note(reply,"粘贴 AI 返回的 JSON，或载入之前导出的方案。可修改后再检查。")
        line = self.line(reply)
        self.button(line,"粘贴回复",self.paste)
        self.button(line,"打开 JSON 文件",self.open_file)
        self.answer = self.box(reply,7,True)
        self.button(self.line(reply),"检查配置并预览",self.inspect,True)
        self.note(review,"只填入列出的字段。未提供的设置保留原值，请复查。自动关机授权会重置。")
        self.preview = self.box(review,8,True)
        self.preview.config(state="disabled")
        self.note(review,"训练命令请逐字核对。浏览器只接收选卡字段，在扩展中展开「AI 配置」并粘贴。")
        line = self.line(review)
        self.button(line,"导出方案",self.export)
        self.button(line,"复制选卡配置",self.copy_browser)
        self.button(line,"填入工作台并复制选卡配置",self.apply,True)
        self.tabs.bind("<<NotebookTabChanged>>",self.switch)
        w.protocol("WM_DELETE_WINDOW",self.close)
        self.goal.focus_set()

    def close(self):
        self.key.delete(0,"end")
        self.win.destroy()

    def switch(self,event):
        i = self.tabs.index("current")
        if i != 3:
            self.plan = None
        if i == 0:
            replace(self.prompt,"")
        if i == 3 and self.plan is None:
            self.tabs.select(2)
            self.status.set("请先检查回复。")
        if i == 1 and not text(self.prompt) and text(self.goal):
            self.prepare()

    def line(self,parent):
        frame = tk.Frame(parent,bg="white")
        frame.pack(fill="x",pady=4)
        return frame

    def box(self,parent,height,expand=False):
        box = ScrolledText(parent,bg="#f3f6ff",fg=NAVY,font=("Microsoft YaHei UI",10),height=height,
                           width=45,relief="flat",wrap="char",padx=8,pady=5)
        box.pack(fill="both" if expand else "x",expand=expand,pady=3)
        return box

    def note(self,parent,msg):
        tk.Label(parent,text=msg,fg="#42567b",bg="white",anchor="w",justify="left",
                 wraplength=610).pack(fill="x",pady=4)

    def entry(self,line,title,width,expand=False,show=""):
        tk.Label(line,text=title,bg="white",fg=NAVY).pack(side="left")
        box = ttk.Entry(line,width=width,show=show)
        box.pack(side="left",fill="x",expand=expand,padx=6)
        return box

    def button(self,parent,title,fn,blue=False):
        def invoke():
            if self.running:
                return
            try:
                fn()
            except (ValueError, OSError, tk.TclError) as exc:
                self.status.set(str(exc)[:200] if isinstance(exc,ValueError) else "读写失败，请检查文件或剪贴板。")
        tk.Button(parent,text=title,command=invoke,bg=BLUE if blue else "#e9effc",fg="white" if blue else NAVY,
                  relief="flat",cursor="hand2",padx=10,pady=5).pack(side="left",padx=(0,6))

    def async_job(self, fn, done):
        q = queue.Queue()
        self.running = True
        def run():
            try:
                q.put((True,fn()))
            except ValueError as exc:
                q.put((False,str(exc)[:200]))
            except Exception:
                q.put((False,"无法读取，请核对连接、项目目录、指纹和权限，或改用手动描述。"))
        def poll():
            try:
                ok, value = q.get_nowait()
            except queue.Empty:
                self.win.after(120,poll)
                return
            self.running = False
            if ok:
                done(value)
            else:
                self.status.set(value)
        threading.Thread(target=run,daemon=True).start()
        self.win.after(120,poll)

    def set_provider(self,event=None):
        self.key.delete(0,"end")
        preset = self.provider.current()==0
        for box,value in zip((self.url,self.model),PRESET):
            box.config(state="normal")
            box.delete(0,"end")
            if preset:
                box.insert(0,value)
        if preset:
            self.url.config(state="readonly")

    def demo(self):
        replace(self.goal,"原机等 15 分钟后转同区克隆，优先 RTX 3090，至少 24GB 显存。"
                "运行 python -u train.py --epochs 100，结果在 runs，必须有 best.pt 和 CSV，校验完成后希望关机。")
        if not self.cap.get():
            self.cap.insert(0,"2")

    def load_info(self, info):
        replace(self.info,info)
        self.status.set("已生成本地摘要。请核对后再生成提示词。")

    def local(self):
        root = filedialog.askdirectory(parent=self.win,title="选择项目根目录")
        if root:
            self.status.set("正在提取项目摘要…")
            self.async_job(lambda:ai.local_info(root),self.load_info)

    def cloud(self):
        conn, secret = self.app.connection()
        work = self.app.fields["work"].get().strip()
        instance = self.app.profile.get().strip()
        if not conn.get("pin"):
            raise ValueError("请先返回工作台测试 SSH 连接并核对指纹。")
        if messagebox.askyesno("读取云端摘要",work+"\n在已开机实例读取常见入口、参数名、依赖及默认 Python 和 GPU 信息。不会发送给 AI。继续？",parent=self.win):
            self.status.set("正在检查云端项目和环境…")
            self.async_job(lambda:ai.cloud_info(conn,secret,work,instance),self.load_info)

    def prepare(self):
        try:
            content = ai.prompt(text(self.goal),text(self.info),self.cap.get())
        except ValueError as exc:
            self.status.set(str(exc))
            return
        replace(self.prompt,content)
        self.tabs.select(1)
        self.status.set("核对将要发给 AI 的内容，选择免 Key 或自有接口。")

    def copy(self,value):
        self.win.clipboard_clear()
        self.win.clipboard_append(value)

    def copy_prompt(self):
        self.copy(ai.check_public(text(self.prompt)))
        self.tabs.select(2)
        self.status.set("已复制。粘贴给 AI，再复制它的 JSON 回复回来。")

    def generate(self):
        url, model, key = (box.get().strip() for box in (self.url,self.model,self.key))
        ai.endpoint(url)
        content = ai.check_public(text(self.prompt))
        if not key or not model or key in content or key in url or key in model:
            raise ValueError("请填写模型和密钥。密钥只能填在 API Key 框里。")
        if not messagebox.askyesno("确认 API 请求",f"接口　{url}\n模型　{model}\n\n将使用你的密钥向该地址发送上述提示词，可能计费。仅信任该服务时继续。",default="no",parent=self.win):
            return
        self.key.delete(0,"end")
        self.status.set("正在等待 AI 回复，请稍候…")
        def received(value):
            replace(self.answer,value)
            self.tabs.select(2)
            self.status.set("已收到回复，请点击检查配置。")
        self.async_job(lambda:ai.ask(url,model,key,content),received)

    def paste(self):
        replace(self.answer,self.win.clipboard_get()[:ai.LIMIT+1])
        self.status.set("已粘贴，请点击检查配置。")

    def open_file(self):
        path = filedialog.askopenfilename(parent=self.win,filetypes=[("配置","*.json")])
        if path:
            with Path(path).open(encoding="utf-8-sig") as f:
                replace(self.answer,f.read(ai.LIMIT+1))
            self.status.set("文件已读取，尚未应用。")

    def inspect(self):
        self.plan = ai.parse(text(self.answer),self.cap.get())
        self.preview.config(state="normal")
        replace(self.preview,summary(self.plan))
        self.preview.config(state="disabled")
        self.tabs.select(3)
        self.status.set("仅生成草稿，不会启动训练或购买实例。")

    def export(self):
        path = filedialog.asksaveasfilename(parent=self.win,defaultextension=".json",initialfile="HelloGPU-plan.json",
                                            filetypes=[("配置","*.json")])
        if path:
            Path(path).write_text(json.dumps(self.plan,ensure_ascii=False,indent=2),encoding="utf8")
            self.status.set("已导出明文方案，含训练命令，请妥善保管。")

    def copy_browser(self):
        values = ai.browser(self.plan)
        if not values:
            raise ValueError("本方案没有选卡设置，可直接填入工作台。")
        self.copy(json.dumps(values,ensure_ascii=False,indent=2))
        self.status.set("已复制选卡参数。到 AutoDL 面板展开「AI 配置」后粘贴。")

    def apply(self):
        if not self.plan or self.app.busy:
            return
        plan = self.plan
        if not messagebox.askyesno("填入配置", "将覆盖预览中列出的工作台字段，清除关机勾选。"
                "请核对脚本、输出目录和必需文件后再手动启动。继续？",default="no",parent=self.win):
            return
        if ai.browser(plan):
            self.copy_browser()
        for field in ("name","work","output"):
            if field in plan:
                self.app.fields[field].set(plan[field])
        if "download" in plan:
            self.app.fields["required"].set(",".join(plan["download"]))
        if "command" in plan:
            replace(self.app.cmd,plan["command"])
        self.app.after.set(False)
        msg = "选卡参数已复制，请到扩展「AI 配置」粘贴。" if ai.browser(plan) else "已填入训练设置。"
        self.app.message.set(msg+"请核对工作台，按需手动勾选关机。")
        self.close()
