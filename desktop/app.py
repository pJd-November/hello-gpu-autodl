"""Hello GPU desktop for Windows."""
import ctypes
import json
import os
import queue
import re
import sys
import threading
import webbrowser
from pathlib import Path
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

import engine
from assistant_ui import Wizard
from bridge import Pair
from runner import write_json

NAVY = "#15244b"
BLUE = "#2455d8"
MUTED = "#4c6286"
BG = "#edf2fa"
HERE = Path(__file__).resolve().parent
HOME = Path(os.environ.get("APPDATA", Path.home())) / "HelloGPU"
DEFAULTS = {"name":"训练任务", "work":"/root/autodl-tmp/project", "output":"runs",
            "required":"", "local":str(Path.home() / "HelloGPU"), "command":""}
LIST = "https://www.autodl.com/console/instance/list"


class Window:
    def __init__(self, root, home=HOME):
        self.root = root
        self.home = home
        self.pinfile = home / "connections.json"
        self.template = home / "task.json"
        self.known = self.load(self.pinfile)
        self.secrets = {}
        self.candidates = {}
        self.inbox = queue.Queue()
        self.stop = threading.Event()
        self.busy = False
        self.folder = None
        self.code = ""
        self.fields = {}
        self.controls = []
        self.profile = tk.StringVar()
        self.passwd = tk.StringVar()
        self.after = tk.BooleanVar()
        self.message = tk.StringVar(value="准备就绪 · 登录密码只在本次会话使用")
        root.title("Hello GPU   /   训练工作台  2.2.0")
        root.configure(bg=BG)
        root.option_add("*Font", ("Microsoft YaHei UI", 10))
        root.geometry(f"1040x{min(794, root.winfo_screenheight()-75)}")
        root.minsize(890, 610)
        try:
            self.icon = tk.PhotoImage(file=str(HERE / "128.png" if getattr(sys, "frozen", False)
                                               else HERE.parent / "autodl-wait/icons/128.png"))
            root.iconphoto(True, self.icon)
        except tk.TclError:
            pass
        head = tk.Frame(root, bg=NAVY, padx=23, pady=12)
        head.pack(fill="x")
        tk.Label(head, text="Hello GPU", bg=NAVY, fg="white",
                 font=("Segoe UI", 17, "bold")).pack(side="left")
        tk.Label(head, text="  /   训练工作台    2.2.0", bg=NAVY, fg="#c5dcff").pack(side="left")
        self.button(head, "打开 AutoDL ↗", lambda: webbrowser.open(LIST), active=True).pack(side="right")
        self.button(head, "使用指南", self.guide, active=True).pack(side="right", padx=8)

        self.button(head, "AI 帮我配置", lambda:Wizard(self), blue=True).pack(side="right")

        # Scrolling keeps every control accessible on smaller notebook displays.
        frame = tk.Frame(root, bg=BG)
        frame.pack(fill="both", expand=True)
        canvas = tk.Canvas(frame, bg=BG, highlightthickness=0)
        bar = ttk.Scrollbar(frame, command=canvas.yview)
        bar.pack(side="right", fill="y")
        canvas.pack(side="left", fill="both", expand=True)
        canvas.configure(yscrollcommand=bar.set)
        body = tk.Frame(canvas, bg=BG)
        window = canvas.create_window((0,0), window=body, anchor="nw")
        body.bind("<Configure>", lambda e: canvas.configure(scrollregion=canvas.bbox("all")))
        canvas.bind("<Configure>", lambda e: canvas.itemconfigure(window, width=e.width))
        def scroll(event):
            if event.widget.winfo_toplevel() == root and not isinstance(event.widget, tk.Text):
                canvas.yview_scroll(-int(event.delta / 120), "units")
        root.bind_all("<MouseWheel>", scroll)
        body.columnconfigure(0, weight=11, uniform="panels")
        body.columnconfigure(1, weight=10, uniform="panels")
        left, right = [tk.Frame(body, bg="white", padx=18, pady=12) for _ in range(2)]
        left.grid(row=0, column=0, sticky="nsew", padx=(14,6), pady=14)
        right.grid(row=0, column=1, sticky="nsew", padx=(6,14), pady=14)

        self.title(left, "01   云端实例")
        line = self.line(left)
        tk.Label(line,text="实例 ID",fg=NAVY,bg="white").pack(side="left",padx=(0,4))
        self.profiles = ttk.Combobox(line, textvariable=self.profile, values=list(self.known), width=17)
        self.profiles.pack(side="left", fill="x", expand=True)
        self.profiles.bind("<<ComboboxSelected>>", self.restore)
        self.controls.append(self.profiles)
        self.button(line, "加入候选", self.add).pack(side="right", padx=(4,0))
        self.button(line, "测试连接", lambda:self.launch("probe")).pack(side="right", padx=(4,0))
        self.note(left, "配对等卡请填完整实例 ID。单机直连可留空。")
        self.entry(left, "SSH 指令", "ssh")
        line = self.line(left)
        self.label(line, "登录密码")
        e = ttk.Entry(line, textvariable=self.passwd, show="●", width=12)
        e.pack(side="left", expand=True, fill="x")
        self.controls.append(e)
        self.button(line, "选私钥", self.key).pack(side="left", padx=(6,0))
        self.keytext = tk.StringVar(value="使用密码登录")
        self.note(left, self.keytext)
        self.keypath = ""
        self.title(left, "02   训练任务")
        self.entry(left, "任务名", "name")
        self.entry(left, "项目目录", "work")
        line = self.line(left)
        self.label(line, "前台命令")
        self.button(line, "填入回传示例", self.example).pack(side="right")
        self.cmd = tk.Text(left, height=4, wrap="word", font=("Consolas",10), bg="#f4f7ff", fg=NAVY,
                           relief="flat", padx=9, pady=6, undo=True)
        self.cmd.pack(fill="x")
        self.controls.append(self.cmd)
        self.entry(left, "结果子目录", "output")
        self.entry(left, "必需文件", "required")
        self.note(left, "例：*.pt,*.csv　留空时至少要有一个新写入的非空文件")
        self.entry(left, "下载到", "local", self.select_dir)
        tasks = self.load(self.template)
        for name in DEFAULTS:
            value = tasks.get(name, DEFAULTS[name])
            if name == "command":
                self.cmd.insert("1.0", value)
            else:
                self.fields[name].set(value)
        line = self.line(left)
        self.button(line, "保存任务模板", self.save).pack(side="left")
        self.button(line, "清除当前候选", self.clear).pack(side="right")

        self.title(right, "03   启动与回传")
        self.pool = tk.StringVar(value="直连使用左侧实例。等卡时先加入候选。")
        self.note(right, self.pool, wrap=390)
        self.check = tk.Checkbutton(right, variable=self.after, text="本次训练成功且结果校验通过后，自动关机",
                                    bg="white", activebackground="white", fg=NAVY, anchor="w")
        self.check.pack(fill="x", pady=(6,2))
        self.controls.append(self.check)
        self.note(right, "默认保持开机。失败、断网或缺文件时请检查计费。", wrap=385)
        line = self.line(right)
        self.button(line, "配对等卡", lambda:self.launch("pair"), blue=True).pack(side="left", fill="x", expand=True)
        self.button(line, "已开机，直接训练", lambda:self.launch("direct")).pack(side="left", fill="x", expand=True, padx=(6,0))
        line = self.line(right)
        self.paircode = tk.StringVar(value="配对码会显示在这里")
        ttk.Entry(line, state="readonly", textvariable=self.paircode, width=24).pack(side="left", fill="x", expand=True)
        self.button(line, "复制配对码", self.copy, active=True).pack(side="right", padx=(6,0))
        self.note(right, "浏览器选择候选，展开「连接桌面端训练」，粘贴后再点开始等卡。", wrap=385)
        self.title(right, "运行状态")
        tk.Label(right, textvariable=self.message, bg="#edf3ff", fg="#14398d", padx=10, pady=9,
                 justify="left", wraplength=370, anchor="w").pack(fill="x", pady=(1,6))
        self.log = tk.Text(right, height=11, wrap="char", font=("Consolas",10), bg=NAVY, fg="#e6f0ff",
                           relief="flat", padx=10, pady=9, state="disabled")
        self.log.pack(fill="both", expand=True)
        line = self.line(right)
        self.stop_btn = self.button(line, "停止跟踪", self.stop_task, active=True)
        self.stop_btn.pack(side="left")
        self.stop_btn.config(state="disabled", fg="#9a2531")
        self.button(line, "恢复回传", self.resume).pack(side="left", padx=5)
        self.button(line, "打开下载目录", self.open_folder, active=True).pack(side="right")
        self.note(right, "停止跟踪不会终止已启动的云端命令，也不会关机。", wrap=385)
        self.log_write("等待任务。首次使用可先点「测试连接」。\n")
        root.protocol("WM_DELETE_WINDOW", self.close)
        root.after(120, self.poll)

    def load(self, path):
        try:
            return json.loads(path.read_text(encoding="utf8"))
        except (OSError, ValueError):
            return {}

    def line(self, parent):
        frame = tk.Frame(parent, bg="white")
        frame.pack(fill="x", pady=4)
        return frame

    def button(self, parent, title, fn, blue=False, active=False):
        btn = tk.Button(parent, text=title, command=fn, padx=9, pady=4, relief="flat",
                        borderwidth=0, bg=BLUE if blue else "#e9effc",
                        fg="white" if blue else NAVY, cursor="hand2", activebackground="#cbdcff")
        if not active:
            self.controls.append(btn)
        return btn

    def label(self, parent, title):
        tk.Label(parent, text=title, bg="white", fg=NAVY, width=10, anchor="w").pack(side="left")

    def title(self, parent, text):
        tk.Label(parent, text=text, bg="white", fg=NAVY,
                 font=("Microsoft YaHei UI",12,"bold")).pack(anchor="w", pady=(6,4))

    def note(self, parent, text, wrap=415):
        kwargs = {"text":text} if isinstance(text, str) else {"textvariable":text}
        tk.Label(parent, **kwargs, bg="white", fg=MUTED, anchor="w", justify="left",
                 wraplength=wrap, font=("Microsoft YaHei UI",9)).pack(fill="x", pady=2)

    def entry(self, parent, label, name, browse=None):
        line = self.line(parent)
        self.label(line, label)
        self.fields[name] = tk.StringVar()
        box = ttk.Entry(line, textvariable=self.fields[name], width=18)
        box.pack(side="left", expand=True, fill="x", ipady=2)
        self.controls.append(box)
        if browse:
            self.button(line, "选择", browse).pack(side="right", padx=(4,0))

    def guide(self):
        folder = Path(sys.executable).parent if getattr(sys, "frozen", False) else HERE.parent
        guide = folder / "安装指南.html"
        if not guide.exists():
            guide = folder.parent / "安装指南.html"
        webbrowser.open(guide.as_uri() if guide.exists() else "https://github.com/pJd-November/hello-gpu-autodl")

    def select_dir(self):
        path = filedialog.askdirectory()
        if path:
            self.fields["local"].set(path)

    def key(self):
        if self.keypath:
            self.keypath = ""
        else:
            self.keypath = filedialog.askopenfilename(title="选择自己的 OpenSSH 私钥文件")
        self.passwd.set("")
        self.show_key()

    def show_key(self):
        self.keytext.set("私钥 " + Path(self.keypath).name + " · 密码框可填口令，再点选私钥切回密码" if self.keypath else "使用密码登录")

    def example(self):
        if self.cmd.get("1.0", "end").strip() and not messagebox.askyesno("回传示例", "替换当前命令和结果目录设置？"):
            return
        self.cmd.delete("1.0", "end")
        self.cmd.insert("1.0", "echo 'hello gpu' > \"$HELLO_GPU_OUTPUT/check.txt\"\necho 'transfer test complete'")
        self.fields["output"].set("hello-gpu-example")
        self.fields["required"].set("check.txt")
        self.after.set(False)

    def task(self):
        return {**{k:v.get().strip() for k,v in self.fields.items() if k!="ssh"},
                "command":self.cmd.get("1.0","end").strip()}

    def save(self):
        if messagebox.askyesno("保存模板", "训练命令将明文保存在本机，覆盖上次模板。请勿在命令中包含令牌或密码。继续？"):
            self.home.mkdir(parents=True, exist_ok=True)
            write_json(self.template, self.task())
            self.message.set("已保存任务模板，不含 SSH 密码和自动关机授权")

    def restore(self, event=None):
        cfg = self.known[self.profile.get()]
        self.fields["ssh"].set(cfg["ssh"])
        self.keypath = cfg.get("key","")
        self.passwd.set(self.secrets.get(cfg["ssh"], ""))
        self.show_key()

    def connection(self):
        ssh = self.fields["ssh"].get().strip()
        host = engine.parse_login(ssh)
        secret = self.passwd.get()
        if not self.keypath and not secret:
            raise ValueError("请输入登录密码或选择私钥")
        if self.keypath and not Path(self.keypath).is_file():
            raise ValueError("请重新选择私钥")
        pin = next((c["pin"] for c in self.known.values() if engine.parse_login(c["ssh"])==host), "")
        return {"ssh":ssh, "key":self.keypath, "pin":pin}, secret

    def add(self):
        try:
            name = self.profile.get().strip()
            if not re.fullmatch("[A-Za-z0-9_-]{6,80}", name):
                raise ValueError("请先填入候选实例的完整 ID")
            conn, secret = self.connection()
            if not conn["pin"] or self.known.get(name,{}).get("ssh") != conn["ssh"]:
                raise ValueError("请在该实例开机时先填入 ID 并测试连接，核对指纹后再加入候选")
            if any(engine.parse_login(item[0]["ssh"]) == engine.parse_login(conn["ssh"])
                   for k,item in self.candidates.items() if k != name):
                raise ValueError("相同 SSH 地址不能绑定到多台候选")
            self.candidates[name] = (conn, secret)
            self.pool.set("本次候选：" + "、".join(self.candidates))
        except ValueError as exc:
            messagebox.showwarning("添加候选", str(exc))

    def clear(self):
        self.candidates.clear()
        self.pool.set("候选已清空。可重新添加，或使用单机直连。")

    def log_write(self, text):
        self.log.config(state="normal")
        self.log.insert("end", text)
        self.log.see("end")
        self.log.config(state="disabled")

    def copy(self):
        if self.code:
            self.root.clipboard_clear()
            self.root.clipboard_append(self.code)
            self.message.set("已复制，粘贴到浏览器助手的「连接桌面端训练」")

    def open_folder(self):
        folder = Path(self.folder or self.fields["local"].get())
        if folder.is_dir():
            os.startfile(str(folder.resolve()))
        else:
            messagebox.showinfo("下载位置", "提交任务后会创建下载目录。")

    def resume(self):
        path = filedialog.askopenfilename(title="选择下载目录中的 job.json", filetypes=[("任务记录","job.json")])
        if path:
            self.launch("resume", Path(path))

    def confirm_pin(self, hostname, fp):
        reply = queue.Queue()
        self.inbox.put(("confirm",(hostname,fp,reply)))
        return reply.get()

    def launch(self, mode, resume=None):
        if self.busy:
            return
        try:
            tasks = self.task()
            profiles = dict(self.candidates) if mode=="pair" else {self.profile.get().strip(): self.connection()}
            if not profiles:
                raise ValueError("请先填写实例 ID 与 SSH 登录信息，测试连接后加入候选")
            if mode in ("pair","direct"):
                for conn,_ in profiles.values():
                    engine.validate(dict(tasks, **conn))
                names = "、".join(profiles) if mode=="pair" else self.fields["ssh"].get()
                action = "本次校验通过 10 秒后自动关机，请确认没有其他任务。" if self.after.get() else "本次不自动关机，请注意计费。"
                if not messagebox.askyesno("确认本次训练", f"{names}\n{tasks['work']}\n\n{tasks['command'][:600]}{'… 请核对完整命令' if len(tasks['command'])>600 else ''}\n\n仅运行你信任的前台命令。{action}\n继续？"):
                    return
        except ValueError as exc:
            return messagebox.showwarning("请检查填写内容",str(exc))
        tasks["shutdown"] = self.after.get() and mode in ("pair","direct")
        tasks["minutes"] = 15 if mode=="pair" else 2
        tasks["paired_start"] = mode=="pair"
        self.after.set(False)
        self.stop.clear()
        self.busy = True
        self.folder = None
        for control in self.controls:
            control.configure(state="disabled")
        self.stop_btn.config(state="normal")
        self.log_write("\n—— 新操作 ——\n")
        def emit(kind, value):
            self.inbox.put((kind,value))
        def run():
            try:
                who = Pair(profiles).wait(emit,self.stop) if mode=="pair" else next(iter(profiles))
                conn, secret = profiles[who]
                emit("status","目标：" + (who or conn["ssh"]))
                def events(kind,value):
                    if kind=="paired":
                        emit("known",(who or conn["ssh"], dict(conn,pin=value), secret))
                    else:
                        emit(kind,value)
                instance = who if re.fullmatch("[A-Za-z0-9_-]{6,80}",who) else ""
                engine.execute(dict(tasks,**conn,instance=instance),secret,self.confirm_pin,events,self.stop,
                               probe=mode=="probe",resume=resume)
            except engine.Stopped:
                emit("status","跟踪已停止。云端任务或浏览器等卡可能仍在进行，请核对计费。")
            except Exception as exc:
                emit("error",str(exc) or type(exc).__name__)
            finally:
                emit("end",None)
        threading.Thread(target=run,daemon=True).start()

    def poll(self):
        try:
            for _ in range(250):
                kind, val = self.inbox.get_nowait()
                if kind=="confirm":
                    host, fp, reply = val
                    ok = messagebox.askyesno("首次连接 · 核对主机指纹",
                        f"{host}\n{fp}\n\n请通过可信渠道核对指纹，确认这是你的实例后继续。",default="no")
                    reply.put(ok and not self.stop.is_set())
                elif kind=="known":
                    name, conn, secret = val
                    self.known[name] = conn
                    self.secrets[conn["ssh"]] = secret
                    self.home.mkdir(parents=True,exist_ok=True)
                    write_json(self.pinfile,self.known)
                    self.profiles["values"] = list(self.known)
                elif kind=="folder":
                    self.folder = val
                    self.log_write("保存到 " + val + "\n")
                elif kind=="log":
                    if val and val != getattr(self,"tail",None):
                        self.tail = val
                        self.log_write(val[-650:] + "\n")
                elif kind=="code":
                    self.code = val
                    self.paircode.set(val or "已收到开机通知")
                    self.message.set("请在 15 分钟内开始等卡，配对后自动同步等待时长" if val else "开始连接")
                elif kind=="end":
                    self.busy = False
                    self.code = ""
                    self.paircode.set("配对码会显示在这里")
                    self.stop_btn.config(state="disabled")
                    for control in self.controls:
                        control.configure(state="normal")
                else:
                    self.message.set(val[:190])
                    if kind != "progress":
                        self.log_write(val + "\n")
                    if kind=="error":
                        messagebox.showwarning("操作未完成 · 请核对计费", val + "\n请在 AutoDL 控制台确认实例状态。")
        except queue.Empty:
            pass
        except Exception as exc:
            self.log_write(str(exc) + "\n")
        finally:
            self.root.after(120,self.poll)

    def stop_task(self):
        self.stop.set()
        self.message.set("正在停止本地跟踪…")

    def close(self):
        if not self.busy or messagebox.askyesno("退出工作台","退出会停止回传及后续关机操作。已提交的任务不会终止，实例可能继续计费。确定退出？"):
            self.stop.set()
            self.root.destroy()


if __name__ == "__main__":
    ctypes.windll.user32.SetProcessDPIAware()
    win = tk.Tk()
    win.tk.call("tk", "scaling", min(1.4, float(win.tk.call("tk", "scaling"))))
    if "--self-test" in sys.argv:
        import tempfile
        win.withdraw()
        with tempfile.TemporaryDirectory() as tmp:
            app = Window(win, Path(tmp))
            wizard = Wizard(app)
            wizard.demo()
            wizard.prepare()
            assert "train.py" in wizard.prompt.get("1.0","end")
            wizard.close()
            app.example()
            win.update()
            assert not app.after.get() and engine.RUNNER.is_file()
            assert "check.txt" in app.task()["command"]
            assert app.icon.width() == 128
            assert len(Pair(["demo"]).code) == 24
        win.destroy()
    else:
        app = Window(win)
        win.mainloop()
