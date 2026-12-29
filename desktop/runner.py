"""Uploaded to a private job directory. Uses the Python standard library on Linux."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time


def write_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False), encoding="utf8")
    os.replace(tmp, path)


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as src:
        for block in iter(lambda: src.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def signature(path):
    st = path.stat()
    return st.st_size, st.st_mtime_ns, st.st_ctime_ns, st.st_ino


def scan(root):
    if not root.exists():
        return {}
    if not root.is_dir() or root.is_symlink():
        raise ValueError("结果路径必须是普通目录")
    def fail(exc):
        raise exc
    files = {}
    for directory, dirs, names in os.walk(str(root), onerror=fail):
        for name in dirs + names:
            p = Path(directory) / name
            if p.is_symlink():
                raise ValueError("请使用不含符号链接的独立结果目录")
        for name in names:
            p = Path(directory) / name
            if not p.is_file():
                raise ValueError("结果目录有非常规文件")
            files[p.relative_to(root).as_posix()] = signature(p)
    return files


def record(path, name):
    before = signature(path)
    sha = digest(path)
    if signature(path) != before:
        raise ValueError("生成清单期间文件发生变化")
    return {"name": name, "size": before[0], "sha256": sha}


def supervise(job, config):
    status = job / "status.json"
    log = job / "train.log"
    start = time.time()
    work = Path(config["work"]).resolve()
    output = work / config["output"]
    code = None
    entries = []
    error = ""
    log.touch()
    try:
        if not work.is_dir():
            raise ValueError("找不到云端工作目录")
        if work not in output.resolve().parents or output.resolve() != output:
            raise ValueError("结果目录须在工作目录内，不能经过软链接")
        output.mkdir(parents=True, exist_ok=True)
        before = scan(output)
        env = dict(os.environ, HELLO_GPU_OUTPUT=str(output), PYTHONUNBUFFERED="1")
        write_json(status, {"state": "training", "pid": os.getpid(), "start": start})
        with log.open("wb") as stream:
            code = subprocess.call(["bash", "-e", "-o", "pipefail", "-c", config["command"]],
                                   cwd=str(work), env=env, stdout=stream, stderr=subprocess.STDOUT,
                                   stdin=subprocess.DEVNULL)
        write_json(status, {"state": "hashing", "pid": os.getpid(), "start": start})
        if work not in output.resolve().parents or output.resolve() != output:
            raise ValueError("结果目录已变化")
        after = scan(output)
        for name, stat in sorted(after.items()):
            if before.get(name) != stat:
                entries.append(record(output / name, name))
        if scan(output) != after:
            raise ValueError("训练结束后文件仍在变化")
        if code != 0:
            error = "训练命令退出码 %s" % code
        elif not any(item["size"] for item in entries):
            error = "结果目录没有新增或更新的非空文件，请检查输出设置"
    except Exception as exc:
        error = str(exc)
    receipt = {"state": "done", "job": job.name, "code": code, "error": error,
               "start": start, "end": time.time(), "files": entries, "log": record(log, "train.log")}
    write_json(status, receipt)
    (job / "finished").touch()


def lock(job):
    import fcntl
    fp = (job.parent / "active.lock").open("a+")
    try:
        fcntl.flock(fp.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise RuntimeError("这台实例已有 Hello GPU 任务")
    return fp


def gpu_ready():
    ids = subprocess.check_output(["nvidia-smi", "--query-gpu=uuid", "--format=csv,noheader"],
                                  timeout=12).strip()
    return bool(ids)


def boot():
    return Path("/proc/sys/kernel/random/boot_id").read_text().strip()


def main():
    job = Path(__file__).resolve().parent
    status = job / "status.json"
    action = sys.argv[1]
    if action == "run":
        # The inherited file descriptor holds the instance lock until the supervisor exits.
        config = json.load(sys.stdin)
        supervise(job, config)
        return
    with lock(job) as fp:
        if action == "start":
            if not gpu_ready():
                raise RuntimeError("未检测到 GPU")
            with (job / "submitted").open("x") as marker:
                marker.write(boot())
            (job.parent / "latest").write_text(job.name)
            write_json(status, {"state": "starting"})
            config = json.loads(sys.stdin.buffer.read().decode("utf8"))
            with (job / "runner.log").open("ab") as out:
                proc = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "run"], stdin=subprocess.PIPE,
                                 stdout=out, stderr=out, start_new_session=True, pass_fds=(fp.fileno(),))
                proc.stdin.write(json.dumps(config).encode("ascii"))
                proc.stdin.close()
            print("started")
        elif action == "shutdown":
            receipt = json.loads(status.read_text(encoding="utf8"))
            if (receipt.get("state") != "done" or receipt["error"] or receipt["code"] != 0
                    or not receipt["files"] or (job.parent / "latest").read_text() != job.name
                    or (job / "submitted").read_text() != boot()
                    or hashlib.sha256(status.read_bytes()).hexdigest() != sys.argv[2]):
                raise RuntimeError("任务状态变化，取消关机")
            busy = subprocess.check_output(["nvidia-smi", "--query-compute-apps=pid",
                                            "--format=csv,noheader"], timeout=12)
            if busy.strip():
                raise RuntimeError("GPU 还有计算进程，取消关机")
            (job / "shutdown-requested").touch(exist_ok=False)
            subprocess.run(["/usr/bin/shutdown", "-h", "now"], check=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print("ERROR:", exc, file=sys.stderr)
        sys.exit(1)
