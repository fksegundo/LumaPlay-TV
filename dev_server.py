#!/usr/bin/env python3
"""Local dev server for VidaaStream (emulates OpenWrt uhttpd + /cgi-bin/config & /cgi-bin/proxy)."""

import json
import os
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "www")
CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".dev-xtream-config.json")
STATE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".dev-xtream-state.json")


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def _send_json(self, code, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/cgi-bin/config":
            if os.path.exists(CONFIG_PATH):
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
            else:
                data = {"server": "", "username": "", "password": "", "useProxy": True}
            self._send_json(200, data)
            return

        if parsed.path == "/cgi-bin/state":
            if os.path.exists(STATE_PATH):
                with open(STATE_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
            else:
                data = {}
            self._send_json(200, data)
            return

        if parsed.path == "/cgi-bin/proxy":
            qs = urllib.parse.parse_qs(parsed.query)
            target = (qs.get("target") or [""])[0]
            if not (target.startswith("http://") or target.startswith("https://")) or "/player_api.php" not in target:
                self._send_json(403, {"error": "forbidden_target"})
                return
            try:
                req = urllib.request.Request(target, headers={"User-Agent": "VidaaStream/1.0"})
                with urllib.request.urlopen(req, timeout=15) as resp:
                    raw = resp.read()
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
            except Exception as e:
                self._send_json(502, {"error": "upstream_failed", "detail": str(e)})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/cgi-bin/config":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            try:
                data = json.loads(raw.decode("utf-8"))
                if not all(k in data for k in ("server", "username", "password")):
                    self._send_json(400, {"error": "invalid_payload"})
                    return
                with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2)
                self._send_json(200, {"ok": True})
            except Exception as e:
                self._send_json(400, {"error": str(e)})
            return
        if parsed.path == "/cgi-bin/state":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length)
            try:
                data = json.loads(raw.decode("utf-8"))
                with open(STATE_PATH, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2)
                self._send_json(200, {"ok": True})
            except Exception as e:
                self._send_json(400, {"error": str(e)})
            return
        self._send_json(404, {"error": "not_found"})


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8088"))
    print(f"VidaaStream Dev Server running at http://127.0.0.1:{port}/")
    print(f"Setup panel: http://127.0.0.1:{port}/setup.html")
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
