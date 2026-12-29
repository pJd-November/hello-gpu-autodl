"""One-shot loopback pairing. Requests can only select an already approved local profile."""
import hmac
import json
import re
import secrets
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

from engine import Stopped


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(2)

    def do_POST(self):
        ok = False
        try:
            n = int(self.headers.get("Content-Length", "0"))
            if (self.path == "/task" and self.headers.get("Host") == "127.0.0.1:47198"
                    and re.fullmatch(r"chrome-extension://[a-p]{32}", self.headers.get("Origin", ""))
                    and self.headers.get("Content-Type") == "application/json" and 0 < n <= 8192):
                msg = json.loads(self.rfile.read(n))
                ok = self.server.pair.accept(msg)
        except (KeyError, TypeError, ValueError, OSError):
            pass
        self.send_response(204 if ok else 403)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()


class Pair:
    def __init__(self, ids):
        self.ids = frozenset(ids)
        self.code = secrets.token_hex(12)
        self.selected = None
        self.allowed = None

    def accept(self, msg):
        if self.selected or not isinstance(msg, dict) or not hmac.compare_digest(self.code, msg["code"]):
            return False
        ids = msg["ids"]
        if not isinstance(ids, list) or not ids or not set(ids).issubset(self.ids):
            return False
        if msg["event"] == "check":
            if self.allowed is None:
                self.allowed = set(ids)
            return self.allowed == set(ids)
        if msg["event"] == "ready" and len(ids) == 1 and self.allowed and ids[0] in self.allowed:
            self.selected = ids[0]
            return True
        return False

    def wait(self, emit, stop):
        with HTTPServer(("127.0.0.1", 47198), Handler) as server:
            server.pair = self
            server.timeout = 0.4
            emit("code", self.code)
            deadline = time.monotonic() + 130 * 60
            while not stop.is_set() and time.monotonic() < deadline:
                server.handle_request()
                if self.selected and not stop.is_set():
                    emit("code", "")
                    return self.selected
            raise Stopped()
