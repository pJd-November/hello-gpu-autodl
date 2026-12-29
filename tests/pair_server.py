"""Test counterpart for the Edge integration test. Never connects to SSH."""
import sys
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "desktop"))
from bridge import Pair

pair = Pair(["123456-abcd"])
stop = threading.Event()
timeout = threading.Timer(80, stop.set)
timeout.daemon = True
timeout.start()
selected = pair.wait(lambda event, code: print(code,flush=True) if event == "code" and code else None,stop)
assert selected == "123456-abcd"
print("paired", flush=True)
