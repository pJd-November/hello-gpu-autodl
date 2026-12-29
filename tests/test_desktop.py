"""Offline checks. No AutoDL credentials or live cloud commands."""
import io
import json
import os
import shutil
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "desktop"))
import engine
import runner
from bridge import Pair


class Fake:
    def __init__(self, root):
        self.path = root
        self.starts = self.shutdowns = 0
        self.disconnect = self.corrupt = False
        self.files = {}
        self.cfg = None

    def factory(self, cfg, secret, confirm):
        cfg["pin"] = "test-pin"
        self.cfg = cfg
        return self

    def close(self):
        pass

    def ready(self):
        return True

    def submit(self, job, cfg):
        self.starts += 1
        directory = self.path / job.split("/")[-1]
        directory.mkdir()
        self.job = directory
        work = self.path / "work"
        output = work / "runs"
        output.mkdir(parents=True, exist_ok=True)
        (output / "old.pt").write_bytes(b"old")
        runner.supervise(directory, dict(cfg, work=str(work)))
        self.files[job + "/train.log"] = directory / "train.log"
        for path in output.rglob("*"):
            if path.is_file():
                self.files["/project/runs/"+path.relative_to(output).as_posix()] = path
        if self.disconnect:
            raise EOFError("ack lost")

    def read(self, path, tail=False):
        return (self.job / Path(path).name).read_bytes()

    def source(self, path, offset, size):
        data = self.files[path].read_bytes()
        return io.BytesIO((b"x"*len(data) if self.corrupt else data)[offset:])

    def poweroff(self, job, token):
        assert token == runner.digest(self.job / "status.json")
        self.shutdowns += 1


class Tests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.local = Path(tmp.name)
        self.cfg = dict(name="测试",work="/project",output="runs",local=str(self.local),
                        ssh="ssh -p 12345 root@region-1.seetacloud.com",required="*.pt,*.csv",
                        command="echo start; mkdir -p runs/sub; echo weight > runs/sub/best.pt; echo 42 > runs/metrics.csv",
                        shutdown=False)
        self.srv = Fake(self.local)
        self.events = []
        self.stop = threading.Event()

    def perform(self, **kw):
        with patch.object(engine, "WAIT", 0):
            engine.execute(self.cfg, "private", None, lambda k,v:self.events.append((k,v)),
                           self.stop, factory=self.srv.factory, **kw)

    def folder(self):
        return Path(dict(self.events)["folder"])

    def test_success_lost_ack_and_resume(self):
        self.srv.disconnect = True
        self.perform()
        out = self.folder()
        self.assertTrue((out/"verified.json").exists())
        self.assertFalse((out/"results/old.pt").exists())
        self.assertEqual((out/"results/sub/best.pt").read_bytes().strip(), b"weight")
        self.assertEqual((out/"train.log").read_text().strip(),"start")
        self.assertNotIn("private",(out/"job.json").read_text())
        self.assertNotIn("echo",(out/"job.json").read_text())
        (out/"results/sub/best.pt").write_bytes(b"broken")
        self.cfg["shutdown"] = True
        self.perform(resume=out/"job.json")
        self.assertEqual((out/"results/sub/best.pt").read_bytes().strip(), b"weight")
        self.assertEqual((self.srv.starts,self.srv.shutdowns),(1,0))

    def test_shutdown_only_after_verification(self):
        self.cfg["shutdown"] = True
        def check_wait(delay):
            self.assertEqual(delay,10)
            self.assertTrue((self.folder()/"verified.json").exists())
            return False
        with patch.object(self.stop, "wait", side_effect=check_wait):
            self.perform()
        self.assertEqual(self.srv.shutdowns, 1)

    def test_stop_cancels_shutdown(self):
        self.cfg["shutdown"] = True
        with patch.object(self.stop, "wait",return_value=True),self.assertRaises(engine.Stopped):
            self.perform()
        self.assertFalse(self.srv.shutdowns)

    def test_corrupt_transfer(self):
        self.srv.corrupt = self.cfg["shutdown"] = True
        with self.assertRaisesRegex(RuntimeError,"SHA-256"):
            self.perform()
        self.assertFalse(self.srv.shutdowns)
        self.assertFalse((self.folder()/"verified.json").exists())

    def test_missing_weight(self):
        self.cfg.update(shutdown=True, required="*.ckpt")
        with self.assertRaisesRegex(RuntimeError,"缺少"):
            self.perform()
        self.assertFalse(self.srv.shutdowns)

    def test_exit_failure(self):
        self.cfg.update(shutdown=True, command="echo problem; exit 3")
        with self.assertRaisesRegex(RuntimeError,"退出码 3"):
            self.perform()
        self.assertTrue((self.folder()/"train.log").exists())
        self.assertFalse(self.srv.shutdowns)

    def test_stale_files_do_not_count(self):
        self.cfg.update(shutdown=True,command="echo nothing")
        with self.assertRaisesRegex(RuntimeError,"非空"):
            self.perform()
        self.assertFalse(self.srv.shutdowns)

    def test_path_checks(self):
        for path in ["../x", "/x", "a:b", "CON.txt", "x\\y", "a/./b","bad."]:
            with self.assertRaises(ValueError):
                engine.local_name(path)
        for ssh in ["ssh root@other.com -p 1", self.cfg["ssh"]+"; echo nope", "ssh -p 1 root@autodl.com.other.net"]:
            with self.assertRaises(ValueError):
                engine.parse_login(ssh)

    def test_pair(self):
        pair = Pair(["a","b"])
        self.assertFalse(pair.accept(dict(event="check",code="bad",ids=["a"])))
        self.assertFalse(pair.accept(dict(event="ready",code=pair.code,ids=["a"])))
        self.assertFalse(pair.accept(dict(event="check",code=pair.code,ids=["a"],remaining=86401)))
        with patch("bridge.time.monotonic", return_value=10):
            self.assertTrue(pair.accept(dict(event="check",code=pair.code,ids=["a"],remaining=86400)))
            self.assertEqual(pair.deadline,86530)
        self.assertTrue(pair.accept(dict(event="check",code=pair.code,ids=["a"])))
        self.assertEqual(pair.deadline,86530)
        self.assertFalse(pair.accept(dict(event="ready",code=pair.code,ids=["b"])))
        self.assertTrue(pair.accept(dict(event="ready",code=pair.code,ids=["a"])))
        self.assertFalse(pair.accept(dict(event="ready",code=pair.code,ids=["a"])))

    def test_shutdown_guard(self):
        job = self.local / "test"
        job.mkdir()
        (job/"submitted").write_text("boot")
        (self.local/"latest").write_text(job.name)
        runner.write_json(job/"status.json",dict(state="done",code=0,error="",files=[{}]))
        args = ["runner.py","shutdown",runner.digest(job/"status.json")]
        with patch.object(runner,"__file__",str(job/"runner.py")), patch.object(sys,"argv",args), \
                patch.object(runner,"lock",side_effect=lambda _:io.BytesIO()), patch.object(runner,"boot",return_value="boot"), \
                patch.object(runner.subprocess,"check_output",return_value=b"999") as query, \
                patch.object(runner.subprocess,"run") as mock_shutdown:
            with self.assertRaisesRegex(RuntimeError,"GPU"):
                runner.main()
            mock_shutdown.assert_not_called()
            query.return_value = b""
            runner.main()
            mock_shutdown.assert_called_once_with(["/usr/bin/shutdown","-h","now"],check=True)
            with self.assertRaises(FileExistsError):
                runner.main()


if __name__=="__main__":
    if os.name == "nt" and shutil.which("git"):
        git_bin = Path(shutil.which("git")).parents[1] / "bin"
        os.environ["PATH"] = str(git_bin) + os.pathsep + os.environ["PATH"]
    unittest.main(verbosity=2)
