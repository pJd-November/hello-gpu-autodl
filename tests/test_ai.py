"""Offline wizard tests. Neither HTTP nor SSH leaves the process."""
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch, MagicMock
import tkinter as tk

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"desktop"))
import ai_config as ai
import assistant_ui as ui
import app

PLAN = {"mode":"clone","gpu":["RTX 3090"],"min_vram":24,"max_price":2,"clone_after":15,
        "command":"python -u train.py --epochs 100","output":"runs","download":["*best.pt","*.csv"],
        "auto_shutdown":True}


class TestPlan(unittest.TestCase):
    def test_limits_and_command(self):
        p = ai.parse('\x60\x60\x60json\n'+json.dumps(PLAN)+'\n\x60\x60\x60',"2")
        self.assertNotIn("command",ai.browser(p))
        self.assertNotIn("auto_shutdown",ai.browser(p))
        self.assertEqual(ai.parse(json.dumps(p)),p)
        for delta in ({"max_price":3},{"charge":True},{"output":"../bad"},{"ssh":"test"},
                      {"download":["../bad"]},{"auto_shutdown":"yes"},{"cards":True},{"wait_minutes":15},
                      {"command":"python -c 'print(1)'"},{"command":"python train.py && echo other"},
                      {"command":"python train.py\nsecond"},{"command":"python train.py > file"}):
            with self.subTest(delta=delta), self.assertRaises(ValueError):
                ai.parse(json.dumps(dict(p,**delta)),"2")
        with self.assertRaises(ValueError):
            ai.parse('{"mode":"clone","mode":"rent"}')

    def test_summary(self):
        with tempfile.TemporaryDirectory() as root:
            folder = Path(root)
            (folder/"train.py").write_text('p.add_argument("--epochs",default="PRIVATE")')
            (folder/"requirements.txt").write_text("torch==2.5\n")
            (folder/".env").write_text("PRIVATE")
            (folder/"README.md").write_text("PRIVATE python train.py --password PRIVATE")
            info = ai.local_info(folder)
            self.assertIn("--epochs",info)
            self.assertIn("torch==2.5",info)
            self.assertNotIn("PRIVATE",info)
            with self.assertRaises(ValueError):
                ai.prompt("password=PRIVATE",info,"")
        with patch("engine.Remote") as remote:
            with self.assertRaises(ValueError):
                ai.cloud_info({},"", "/root/test","")
            remote.assert_not_called()
            server = remote.return_value
            server.sftp.listdir_attr.return_value = []
            server.exec.side_effect = ["Python 3.10\n torch 2.5","RTX 3090, 24576 MiB","CUDA Version: 12.1"]
            self.assertIn("12.1",ai.cloud_info({"pin":"known"},"","/root/test",""))
            server.close.assert_called_once()

    @patch("ai_config.http.client.HTTPSConnection")
    def test_provider(self, connection):
        key = "fake-credential"
        server = connection.return_value
        response = server.getresponse.return_value
        response.status = 200
        response.read.return_value = json.dumps({"choices":[{"message":{"content":json.dumps(PLAN)}}]}).encode()
        base = "https://example.invalid/v1"
        p = ai.parse(ai.ask(base,"demo",key,"train"))
        self.assertEqual(p,PLAN)
        method, path, body, headers = server.request.call_args.args
        self.assertEqual((method,path),("POST","/v1/chat/completions"))
        self.assertEqual(headers["Authorization"],"Bearer "+key)
        self.assertNotIn(key,body.decode())
        self.assertEqual(json.loads(body)["messages"],[{"role":"user","content":"train"}])
        for status in (302,401,429):
            response.status=status
            with self.assertRaises(ValueError) as err:
                ai.ask(base,"demo",key,"train")
            self.assertNotIn(key,str(err.exception))
        self.assertEqual(server.request.call_count,4)
        for url in ("http://example.invalid","https://key@site","https://site?key=example"):
            with self.assertRaises(ValueError):
                ai.endpoint(url)

    def test_wizard(self):
        root = tk.Tk()
        root.withdraw()
        self.addCleanup(root.destroy)
        with tempfile.TemporaryDirectory() as folder:
            window = app.Window(root,Path(folder))
            window.passwd.set("DO_NOT_SHARE")
            window.after.set(True)
            w = ui.Wizard(window)
            w.win.withdraw()
            root.update()
            w.demo()
            w.prepare()
            root.update()
            w.copy = MagicMock()
            w.copy_prompt()
            root.update()
            self.assertNotIn("DO_NOT_SHARE",w.copy.call_args.args[0])
            w.tabs.select(1)
            root.update()
            w.key.insert(0,"secret-example")
            with patch("tkinter.messagebox.askyesno",return_value=True), patch("ai_config.ask",return_value=json.dumps(PLAN)) as call:
                w.generate()
                end = time.monotonic()+3
                while w.running and time.monotonic()<end:
                    root.update()
                    time.sleep(0.02)
                root.update()
                self.assertEqual(w.key.get(),"")
                self.assertEqual(w.tabs.index("current"),2)
                self.assertNotIn("DO_NOT_SHARE",call.call_args.args[3])
                self.assertEqual(json.loads(ui.text(w.answer)),PLAN)
            w.inspect()
            root.update()
            self.assertEqual(window.task()["command"],"")
            with patch("tkinter.messagebox.askyesno",return_value=True):
                w.apply()
            self.assertEqual(window.task()["command"],PLAN["command"])
            self.assertEqual(window.task()["required"],"*best.pt,*.csv")
            self.assertFalse(window.after.get())
            self.assertEqual(json.loads(w.copy.call_args.args[0]),ai.browser(PLAN))
            self.assertFalse(list(Path(folder).iterdir()))


if __name__=="__main__":
    unittest.main()
