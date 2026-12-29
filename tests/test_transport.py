"""Loopback SSH/SFTP integration. No cloud credentials, no remote shell."""
import os
import socket
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"desktop"))
import paramiko
import engine
import runner


class Session(paramiko.ServerInterface):
    def check_auth_password(self, username, password):
        if username == "root" and password == "local-test":
            return paramiko.AUTH_SUCCESSFUL
        return paramiko.AUTH_FAILED

    def check_channel_request(self, kind, chanid):
        if kind == "session":
            return paramiko.OPEN_SUCCEEDED
        return paramiko.OPEN_FAILED_ADMINISTRATIVELY_PROHIBITED

    def check_channel_exec_request(self, channel, command):
        if command not in (engine.PROBE.encode(),(engine.GPU + " 2>/dev/null || true").encode()):
            return False
        def respond():
            channel.recv(256)
            channel.send(b"GPU-local\n")
            channel.send_exit_status(0)
            channel.close()
        threading.Thread(target=respond,daemon=True).start()
        return True


class Files(paramiko.SFTPServerInterface):
    def __init__(self, server, *, sample):
        super().__init__(server)
        self.sample = sample

    def stat(self, path):
        if path != "/data/sample.pt":
            return paramiko.SFTP_NO_SUCH_FILE
        return paramiko.SFTPAttributes.from_stat(self.sample.stat())

    lstat = stat

    def open(self,path,flags,attr):
        if path != "/data/sample.pt" or flags != os.O_RDONLY:
            return paramiko.SFTP_PERMISSION_DENIED
        h = paramiko.SFTPHandle(flags)
        h.readfile = self.sample.open("rb")
        h.stat = lambda: self.stat(path)
        return h


class TransportTests(unittest.TestCase):
    def test_real_sftp(self):
        with tempfile.TemporaryDirectory() as tmp, socket.socket() as listener:
            root = Path(tmp)
            sample = root/"sample"
            sample.write_bytes(os.urandom(3*1024*1024+333))
            listener.bind(("127.0.0.1",0))
            listener.listen(1)
            host,port = listener.getsockname()
            closed = threading.Event()
            def serve():
                conn,_ = listener.accept()
                with paramiko.Transport(conn) as transport:
                    transport.add_server_key(paramiko.RSAKey.generate(2048))
                    transport.set_subsystem_handler("sftp",paramiko.SFTPServer,Files,sample=sample)
                    transport.start_server(server=Session())
                    closed.wait(20)
            threading.Thread(target=serve,daemon=True).start()
            cfg = {"ssh":"test"}
            with patch.object(engine,"parse_login",return_value=(host,port)):
                remote = engine.Remote(cfg,"local-test",lambda host,fp: True)
            try:
                self.assertTrue(remote.ready())
                self.assertTrue(cfg["pin"].startswith("SHA256:"))
                info = runner.record(sample,"sample.pt")
                # Reuse an interrupted download, including the actual SFTP prefetch path.
                original = remote.source
                offsets = []
                def source(src,offset,size):
                    offsets.append(offset)
                    return original(src,offset,size)
                remote.source = source
                stop = threading.Event()
                dest = root/"results/sample.pt"
                def attempt(cb):
                    engine.fetch(remote,"/data/sample.pt",dest,info,root,stop,cb)
                with self.assertRaises(engine.Stopped):
                    attempt(lambda n: stop.set())
                self.assertFalse(dest.exists())
                stop.clear()
                attempt(lambda n: None)
                self.assertEqual(offsets,[0,512*1024])
                self.assertEqual(runner.digest(sample),runner.digest(dest))
                policy = engine.PinnedHost(cfg,lambda h,p:True)
                with self.assertRaisesRegex(RuntimeError,"指纹"):
                    policy.missing_host_key(None,"localhost",paramiko.RSAKey.generate(2048))
            finally:
                remote.close()
                closed.set()


if __name__=="__main__":
    unittest.main(verbosity=2)
