"""One foreground training command, one verified result directory. No local shell."""
import base64
import fnmatch
import hashlib
import json
import os
import re
import shlex
import socket
import stat
import time
import uuid
from pathlib import Path, PureWindowsPath

import paramiko

from runner import digest, write_json

BASE = "/root/.hello-gpu"
RUNNER = Path(__file__).with_name("runner.py")
PROBE = "command -v python3 >/dev/null && python3 -c 'import sys; assert sys.version_info >= (3,8)'"
GPU = "nvidia-smi --query-gpu=uuid --format=csv,noheader"
WAIT = 15
POLL = 8


class Stopped(Exception):
    pass


def parse_login(value):
    args = shlex.split(value)
    if args and args[0] == "ssh":
        args.pop(0)
    if len(args) == 3 and args[1] == "-p":
        args = args[1:] + args[:1]
    if len(args) != 3 or args[0] != "-p" or not args[1].isdigit() or not 0 < int(args[1]) < 65536:
        raise ValueError("请粘贴完整的 AutoDL SSH 登录指令，如 ssh -p 12345 root@region-1.seetacloud.com")
    match = re.fullmatch(r"root@([A-Za-z0-9.-]+\.(?:seetacloud|autodl|autodlcloud)\.com)", args[2])
    if not match:
        raise ValueError("请核对 AutoDL 主机地址和 root 用户，不要附加其他 SSH 选项")
    return match[1].lower(), int(args[1])


def validate(cfg):
    parse_login(cfg["ssh"])
    if not cfg["work"].startswith("/") or not cfg["command"].strip():
        raise ValueError("请填写云端项目绝对路径和训练命令")
    out = cfg["output"]
    if "\\" in out or any(part in ("", ".", "..") for part in out.split("/")):
        raise ValueError("结果目录应相对于项目，例如 runs 或 outputs/test，不可填写绝对路径或 ..")
    if not Path(cfg["local"]).is_absolute():
        raise ValueError("请选择本地保存位置")
    if len(cfg["command"]) > 32000:
        raise ValueError("命令太长，请将脚本保存在云端，填写运行脚本的命令")


class PinnedHost(paramiko.MissingHostKeyPolicy):
    def __init__(self, cfg, confirm):
        self.cfg = cfg
        self.confirm = confirm

    def missing_host_key(self, client, hostname, key):
        fp = "SHA256:" + base64.b64encode(hashlib.sha256(key.asbytes()).digest()).decode().rstrip("=")
        if self.cfg.get("pin") == fp:
            return
        if self.cfg.get("pin"):
            raise RuntimeError("SSH 主机指纹已变化。请先在 AutoDL 核实实例身份，再重新配对。")
        if not self.confirm(hostname, fp):
            raise RuntimeError("未确认 SSH 指纹，没有发送密码")
        self.cfg["pin"] = fp


class Remote:
    def __init__(self, cfg, secret, confirm):
        host, port = parse_login(cfg["ssh"])
        self.client = paramiko.SSHClient()
        self.client.set_missing_host_key_policy(PinnedHost(cfg, confirm))
        try:
            key = cfg.get("key")
            self.client.connect(host, port, username="root", timeout=8, banner_timeout=15,
                                auth_timeout=20, channel_timeout=20, allow_agent=False, look_for_keys=False,
                                password=None if key else secret, key_filename=key or None,
                                passphrase=secret or None if key else None)
            self.client.get_transport().set_keepalive(20)
            self.sftp = self.client.open_sftp()
            self.sftp.get_channel().settimeout(60)
        except BaseException:
            self.close()
            raise

    def close(self):
        self.client.close()

    def exec(self, command, data=b""):
        inp, out, err = self.client.exec_command(command, timeout=35)
        if data:
            inp.write(data)
            inp.flush()
        inp.channel.shutdown_write()
        value = out.read(65536).decode("utf8", "replace").strip()
        detail = err.read(8192).decode("utf8", "replace").strip()
        code = out.channel.recv_exit_status()
        if code == -1:
            raise EOFError("SSH 会话已中断")
        if code:
            raise RuntimeError(detail[-450:] or "云端命令失败，请检查 Python 3.8+、Bash 和 GPU")
        return value

    def ready(self):
        self.exec(PROBE)
        return "GPU-" in self.exec(GPU + " 2>/dev/null || true")

    def identify(self, expected):
        hostname = self.exec("hostname").strip()
        match = re.fullmatch(r"autodl-container-([a-zA-Z0-9]+-[a-zA-Z0-9]+)", hostname)
        if match and expected and match[1] != expected:
            raise RuntimeError("云端主机名中的实例 ID 与所选 ID 不符，未执行任务")

    def check_supervisor(self, job, state):
        pid = int(state["pid"])
        if pid < 1:
            raise RuntimeError("无效的云端任务进程号")
        self.exec(f"test -d /proc/{pid} || test -e {job}/finished || "
                  "{ echo '任务进程已离开，请检查 runner.log 和计费状态' >&2; exit 1; }")

    def submit(self, job, cfg):
        self.exec("umask 077; mkdir -p " + BASE + " && mkdir " + job)
        self.sftp.put(str(RUNNER), job + "/runner.py")
        payload = {key: cfg[key] for key in ("work", "output", "command")}
        self.exec("umask 077; python3 " + job + "/runner.py start", json.dumps(payload).encode())

    def read(self, path, tail=False):
        with self.sftp.open(path, "rb") as f:
            size = f.stat().st_size
            if tail:
                f.seek(max(0, size - 3000))
            elif size > 32 * 1024 * 1024:
                raise RuntimeError("结果清单过大，请检查输出目录")
            return f.read()

    def source(self, path, offset, size):
        if not stat.S_ISREG(self.sftp.lstat(path).st_mode):
            raise RuntimeError("仅允许下载普通文件")
        f = self.sftp.open(path, "rb")
        if f.stat().st_size != size:
            f.close()
            raise RuntimeError("云端结果大小已改变，请人工核对")
        f.seek(offset)
        if size - offset > 262144:
            f.prefetch(size, max_concurrent_requests=16)
        return f

    def poweroff(self, job, receipt_hash):
        self.exec("python3 " + job + "/runner.py shutdown " + receipt_hash)


def local_name(name):
    parts = name.split("/")
    if (not name or len(name) > 4096 or any(
            p in ("", ".", "..") or re.search(r'[\\:*?"<>|\x00-\x1f]', p)
            or p.endswith((" ", ".")) or PureWindowsPath(p).is_reserved() for p in parts)):
        raise ValueError("结果文件名不适合 Windows，已停止下载：" + repr(name)[:120])
    return Path(*parts)


def verify_plan(items):
    seen = set()
    for item in items:
        name = local_name(item["name"])
        if str(name).casefold() in seen or item["size"] < 0 or not re.fullmatch("[0-9a-f]{64}", item["sha256"]):
            raise ValueError("文件清单有冲突或格式错误")
        seen.add(str(name).casefold())


def safe_parent(root, dest):
    if root.is_symlink() or root.is_junction():
        raise ValueError("本地任务目录不能是链接")
    for p in [dest, *dest.parents]:
        if p == root:
            return
        if p.is_symlink() or p.is_junction():
            raise ValueError("目标路径包含链接")
    raise ValueError("本地路径越界")


def fetch(remote, source, dest, item, root, stop, progress):
    safe_parent(root, dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    size, expected = item["size"], item["sha256"]
    if dest.exists() and dest.stat().st_size == size and digest(dest) == expected:
        return
    key = hashlib.sha256(str(dest.relative_to(root)).encode()).hexdigest()
    temp = root / ".partial" / key
    safe_parent(root, temp)
    temp.parent.mkdir(exist_ok=True)
    for attempt in range(2):
        offset = temp.stat().st_size if temp.exists() else 0
        if attempt or offset > size:
            offset = 0
        with remote.source(source, offset, size) as f, temp.open("ab" if offset else "wb") as out:
            while offset < size:
                if stop.is_set():
                    raise Stopped()
                data = f.read(min(512 * 1024, size - offset))
                if not data:
                    raise EOFError("传输中断")
                out.write(data)
                offset += len(data)
                progress(offset)
            out.flush()
            os.fsync(out.fileno())
        if digest(temp) == expected:
            os.replace(temp, dest)
            return
    raise RuntimeError("两次 SHA-256 校验不一致，未关机：" + item["name"])


def prepare(cfg):
    validate(cfg)
    uid = uuid.uuid4().hex
    title = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "_", cfg["name"])[:35] or "训练"
    root = Path(cfg["local"]) / (time.strftime("%Y%m%d-%H%M%S_") + title + "_" + uid[:6])
    root.mkdir(parents=True)
    ticket = {key: cfg.get(key, "") for key in ("ssh", "pin", "work", "output", "required", "name")}
    ticket["id"] = uid
    write_json(root / "job.json", ticket)
    return root, ticket


def resume_config(path, cfg):
    ticket = json.loads(path.read_text(encoding="utf8"))
    if not re.fullmatch("[0-9a-f]{32}", ticket["id"]) or not ticket.get("pin"):
        raise ValueError("任务记录无效")
    if parse_login(ticket["ssh"]) != parse_login(cfg["ssh"]) or cfg.get("pin") != ticket["pin"]:
        raise ValueError("请使用提交该任务时的 SSH 地址和已经核对的主机指纹")
    cfg = dict(cfg, work=ticket["work"], output=ticket["output"], required=ticket["required"],
               command="resume", shutdown=False)
    validate(cfg)
    return cfg, ticket


def collect(remote, raw, job, cfg, root, stop, emit):
    receipt = json.loads(raw)
    if receipt["job"] != job.split("/")[-1] or receipt["state"] != "done":
        raise RuntimeError("任务编号或状态不匹配")
    files = receipt["files"]
    for filename in ("verified.json", "manifest.json", "verified.tmp", "manifest.tmp"):
        safe_parent(root, root / filename)
    (root / "verified.json").unlink(missing_ok=True)
    verify_plan(files)
    verify_plan([receipt["log"]])
    write_json(root / "manifest.json", receipt)
    plan = [(job + "/train.log", root / "train.log", receipt["log"])]
    for item in files:
        source = cfg["work"].rstrip("/") + "/" + cfg["output"] + "/" + item["name"]
        plan.append((source, root / "results" / local_name(item["name"]), item))
    total = sum(item["size"] for _, _, item in plan)
    done = 0
    for n, (src, dest, item) in enumerate(plan, 1):
        if stop.is_set():
            raise Stopped()
        def progress(count):
            pct = int(100 * (done + count) / max(total, 1))
            emit("progress", f"下载校验 {pct}% · {n}/{len(plan)} · {dest.name}")
        progress(0)
        fetch(remote, src, dest, item, root, stop, progress)
        done += item["size"]
    if receipt["error"] or receipt["code"] != 0 or not any(f["size"] for f in files):
        raise RuntimeError((receipt["error"] or "没有有效结果") + "。日志已回传，未关机。")
    for pattern in re.split("[,，]", cfg.get("required", "")):
        pattern = pattern.strip()
        if pattern and not any(f["size"] and fnmatch.fnmatchcase(f["name"], pattern) for f in files):
            raise RuntimeError("缺少必需结果 " + pattern + "，未关机。已下载其他结果。")
    write_json(root / "verified.json", {"files": len(files), "bytes_with_log": total,
                                         "checked_at": time.time(), "job": receipt["job"]})
    emit("status", f"已回传 {len(files)} 个结果和日志，SHA-256 校验通过")
    return hashlib.sha256(raw).hexdigest()


def execute(cfg, secret, confirm, emit, stop, *, resume=None, probe=False, factory=Remote):
    remote = None
    job = None
    started = False
    uncertain = False
    failures = 0
    submitted_at = 0
    if resume:
        cfg, ticket = resume_config(resume, cfg)
        root = resume.parent
        job = BASE + "/" + ticket["id"]
        started = True
        emit("folder", str(root))
    elif not probe:
        validate(cfg)
    deadline = time.monotonic() + 60 * int(cfg.get("minutes", 60))
    try:
        while not stop.is_set():
            if not started and time.monotonic() >= deadline:
                raise RuntimeError("等待到期，未提交训练。请检查平台是否已开机。")
            try:
                if not remote:
                    emit("progress", "正在连接已指定的 SSH 主机…")
                    remote = factory(cfg, secret, confirm)
                    if cfg.get("instance"):
                        remote.identify(cfg["instance"])
                    emit("paired", cfg["pin"])
                if not started:
                    if not remote.ready():
                        if cfg.get("paired_start") and time.monotonic()+WAIT < deadline:
                            emit("progress", "SSH 已连接，等待 GPU 就绪…")
                            stop.wait(WAIT)
                            continue
                        raise RuntimeError("实例未提供 GPU，请核对有卡开机状态")
                    if probe:
                        emit("status", "连接成功，Python 和 GPU 可用。未执行训练。")
                        return
                    if stop.is_set() or time.monotonic() >= deadline:
                        raise Stopped()
                    root, ticket = prepare(cfg)
                    job = BASE + "/" + ticket["id"]
                    emit("folder", str(root))
                    emit("status", "GPU 已就绪，提交一次训练命令")
                    started = True  # Never resubmit after a lost acknowledgement.
                    submitted_at = time.monotonic()
                    remote.submit(job, cfg)
                if stop.is_set():
                    raise Stopped()
                try:
                    raw = remote.read(job + "/status.json")
                except FileNotFoundError:
                    raise RuntimeError("云端未找到任务记录。为避免重复训练，未重新提交。")
                state = json.loads(raw)
                if state["state"] == "done":
                    if stop.is_set():
                        raise Stopped()
                    token = collect(remote, raw, job, cfg, root, stop, emit)
                    if cfg["shutdown"] and not stop.is_set():
                        emit("status", "10 秒后请求关机。点击停止跟踪可取消。")
                        if stop.wait(10):
                            raise Stopped()
                        uncertain = True
                        remote.poweroff(job, token)
                        emit("status", "已发送关机指令，请到控制台确认停止计费。")
                    else:
                        emit("status", "任务结束，实例仍可能计费。请到控制台核对。")
                    return
                if state["state"] not in ("training", "hashing", "starting"):
                    raise RuntimeError("未识别的云端任务状态")
                if state["state"] == "starting" and (not submitted_at or time.monotonic() - submitted_at > 90):
                    raise RuntimeError("云端启动状态未更新，请检查 runner.log")
                if state["state"] != "starting":
                    remote.check_supervisor(job, state)
                    tail = remote.read(job + "/train.log", tail=True).decode("utf8", "replace")
                    emit("log", tail)
                emit("progress", {"training":"训练中", "hashing":"生成 SHA-256 清单", "starting":"启动中"}[state["state"]])
                failures = 0
                stop.wait(POLL)
            except paramiko.AuthenticationException:
                raise RuntimeError("登录失败。请核对 SSH 地址、密码或私钥。") from None
            except (paramiko.SSHException, EOFError, socket.timeout, ConnectionError,
                    paramiko.ssh_exception.NoValidConnectionsError, socket.gaierror) as exc:
                if uncertain:
                    raise RuntimeError("关机回执不明确，请在控制台核对。不会重复发送。") from exc
                if probe or failures >= 20 and started:
                    raise RuntimeError("SSH 连接中断，请核对地址或使用恢复功能。") from exc
                if remote:
                    remote.close()
                    remote = None
                failures += 1
                emit("progress", "连接中断，15 秒后恢复跟踪" if started else "等待开机 · 15 秒后重新连接 SSH")
                stop.wait(WAIT)
        raise Stopped()
    finally:
        if remote:
            remote.close()
