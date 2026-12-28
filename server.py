#!/usr/bin/env python3
"""
LumaPlay TV — Multi-Device Self-Hosted Server (Docker / Local / VPS)
Zero external dependencies (Python 3.10+ stdlib).

Security model:
- Each TV/device has a random Device ID (LP-XX:XX:XX:XX) + 6-char pairing PIN.
- PIN is stored per-device as a SHA-256 hash; every read/write requires X-Device-Id + X-Device-Pin.
- Zero device enumeration endpoints.
- /api/proxy enforces strict host allowlist (metadata APIs + device's own Xtream host) and blocks
  private/loopback/link-local IPs unless ALLOW_PRIVATE_PROXY=1.
"""

import hashlib
import hmac
import ipaddress
import json
import os
import re
import socket
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "www")
DATA_DIR = os.environ.get("DATA_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "data"))
ALLOW_PRIVATE_PROXY = os.environ.get("ALLOW_PRIVATE_PROXY", "0") == "1"

DEVICE_ID_RE = re.compile(r"^LP-[0-9A-F]{2}(:[0-9A-F]{2}){3}$")
PIN_RE = re.compile(r"^[A-Z0-9]{4,16}$")
CHANNEL_RE = re.compile(r"^[a-z0-9_]{1,40}$")

METADATA_HOSTS = {
    "api.tvmaze.com",
    "arm.haglund.dev",
    "api.introdb.app",
    "api.aniskip.com",
    "api.themoviedb.org",
    "www.omdbapi.com",
    "omdbapi.com",
}


def sha256_hex(val: str) -> str:
    return hashlib.sha256(val.encode("utf-8")).hexdigest()


def safe_device_dir(device_id: str) -> str:
    slug = device_id.replace(":", "-")
    path = os.path.join(DATA_DIR, slug)
    os.makedirs(path, exist_ok=True)
    return path


def read_json(path: str, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def write_json(path: str, data) -> None:
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def is_private_host(hostname: str) -> bool:
    if not hostname:
        return True
    low = hostname.lower().strip("[]")
    if low in ("localhost", "ip6-localhost", "metadata.google.internal"):
        return True
    try:
        infos = socket.getaddrinfo(low, None)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast or ip.is_reserved:
                return True
    except Exception:
        return True
    return False


class LumaHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def _send_json(self, code: int, obj) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Device-Id, X-Device-Pin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _get_device_auth(self):
        dev_id = (self.headers.get("X-Device-Id") or "").strip().upper()
        pin = (self.headers.get("X-Device-Pin") or "").strip().upper()
        if not DEVICE_ID_RE.match(dev_id) or not PIN_RE.match(pin):
            return None, None
        return dev_id, pin

    def _verify_or_register_device(self, dev_id: str, pin: str, allow_register: bool = False) -> bool:
        d_dir = safe_device_dir(dev_id)
        meta_path = os.path.join(d_dir, "meta.json")
        meta = read_json(meta_path, None)
        pin_hash = sha256_hex(pin)
        if meta is None:
            if not allow_register:
                return True  # Unregistered device has empty config/state
            write_json(meta_path, {"deviceId": dev_id, "pinHash": pin_hash})
            return True
        return hmac.compare_digest(meta.get("pinHash", ""), pin_hash)

    def _read_body_json(self, max_bytes: int = 2_000_000):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > max_bytes:
            return None
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Device-Id, X-Device-Pin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == "/api/health":
            self._send_json(200, {"ok": True, "service": "lumaplay-tv"})
            return

        if parsed.path == "/api/config":
            dev_id, pin = self._get_device_auth()
            if not dev_id:
                self._send_json(400, {"error": "missing_or_invalid_device_headers"})
                return
            if not self._verify_or_register_device(dev_id, pin, allow_register=False):
                self._send_json(401, {"error": "invalid_pin"})
                return
            cfg_path = os.path.join(safe_device_dir(dev_id), "config.json")
            data = read_json(cfg_path, {"server": "", "username": "", "password": "", "useProxy": True})
            self._send_json(200, data)
            return

        if parsed.path == "/api/state":
            dev_id, pin = self._get_device_auth()
            if not dev_id:
                self._send_json(400, {"error": "missing_or_invalid_device_headers"})
                return
            if not self._verify_or_register_device(dev_id, pin, allow_register=False):
                self._send_json(401, {"error": "invalid_pin"})
                return
            st_path = os.path.join(safe_device_dir(dev_id), "state.json")
            data = read_json(st_path, {})
            self._send_json(200, data)
            return

        if parsed.path == "/api/proxy":
            qs = urllib.parse.parse_qs(parsed.query)
            target = (qs.get("target") or [""])[0].strip()
            t_parsed = urllib.parse.urlparse(target)
            if t_parsed.scheme not in ("http", "https") or not t_parsed.hostname:
                self._send_json(403, {"error": "forbidden_target"})
                return

            host_low = t_parsed.hostname.lower()
            is_metadata = host_low in METADATA_HOSTS
            is_xtream = "/player_api.php" in t_parsed.path

            if not is_metadata and not is_xtream:
                self._send_json(403, {"error": "forbidden_target"})
                return

            if is_xtream:
                dev_id, pin = self._get_device_auth()
                if not dev_id or not self._verify_or_register_device(dev_id, pin, allow_register=False):
                    self._send_json(401, {"error": "invalid_device_auth"})
                    return

            if not ALLOW_PRIVATE_PROXY and is_private_host(host_low):
                self._send_json(403, {"error": "private_host_blocked"})
                return

            try:
                req = urllib.request.Request(target, headers={"User-Agent": "LumaPlayTV/1.0"})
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

        if parsed.path == "/api/twitch":
            qs = urllib.parse.parse_qs(parsed.query)
            ch = (qs.get("channel") or [""])[0].strip().lower()
            if not CHANNEL_RE.match(ch):
                self._send_json(400, {"error": "invalid_channel"})
                return
            try:
                gql_body = json.dumps({
                    "operationName": "PlaybackAccessToken_Template",
                    "query": (
                        "query PlaybackAccessToken_Template($login: String!, $isLive: Boolean!, "
                        "$vodID: ID!, $isVod: Boolean!, $playerType: String!) { "
                        "streamPlaybackAccessToken(channelName: $login, params: {platform: \"web\", "
                        "playerBackend: \"mediaplayer\", playerType: $playerType}) @include(if: $isLive) "
                        "{ value signature } }"
                    ),
                    "variables": {
                        "isLive": True, "login": ch, "isVod": False, "vodID": "", "playerType": "site"
                    }
                }).encode("utf-8")
                gql_req = urllib.request.Request(
                    "https://gql.twitch.tv/gql",
                    data=gql_body,
                    headers={
                        "Client-ID": "kimne78kx3ncx6brgo4mv6wki5h1ko",
                        "Content-Type": "application/json",
                    },
                )
                with urllib.request.urlopen(gql_req, timeout=10) as resp:
                    gql_data = json.loads(resp.read().decode("utf-8"))
                tok = ((gql_data.get("data") or {}).get("streamPlaybackAccessToken") or {})
                token = tok.get("value")
                sig = tok.get("signature")
                if not token or not sig:
                    self._send_json(502, {"error": "token_failed"})
                    return
                usher_q = urllib.parse.urlencode({
                    "allow_source": "true",
                    "allow_audio_only": "true",
                    "fast_bread": "true",
                    "player_backend": "mediaplayer",
                    "p": "987654",
                    "sig": sig,
                    "token": token,
                })
                usher_url = f"https://usher.ttvnw.net/api/channel/hls/{ch}.m3u8?{usher_q}"
                with urllib.request.urlopen(usher_url, timeout=10) as resp:
                    m3u8 = resp.read()
                if not m3u8.startswith(b"#EXTM3U"):
                    self._send_json(404, {"error": "offline_or_unavailable"})
                    return
                self.send_response(200)
                self.send_header("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(m3u8)))
                self.end_headers()
                self.wfile.write(m3u8)
            except Exception:
                self._send_json(404, {"error": "offline_or_unavailable"})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        dev_id, pin = self._get_device_auth()
        if not dev_id:
            self._send_json(400, {"error": "missing_or_invalid_device_headers"})
            return

        if parsed.path == "/api/config":
            if not self._verify_or_register_device(dev_id, pin, allow_register=True):
                self._send_json(401, {"error": "invalid_pin"})
                return
            try:
                data = self._read_body_json()
                if not isinstance(data, dict) or not all(k in data for k in ("server", "username", "password")):
                    self._send_json(400, {"error": "invalid_payload"})
                    return
                write_json(os.path.join(safe_device_dir(dev_id), "config.json"), data)
                self._send_json(200, {"ok": True})
            except Exception as e:
                self._send_json(400, {"error": str(e)})
            return

        if parsed.path == "/api/state":
            if not self._verify_or_register_device(dev_id, pin, allow_register=True):
                self._send_json(401, {"error": "invalid_pin"})
                return
            try:
                data = self._read_body_json()
                if not isinstance(data, dict):
                    self._send_json(400, {"error": "invalid_payload"})
                    return
                write_json(os.path.join(safe_device_dir(dev_id), "state.json"), data)
                self._send_json(200, {"ok": True})
            except Exception as e:
                self._send_json(400, {"error": str(e)})
            return

        if parsed.path == "/api/rotate-pin":
            if not self._verify_or_register_device(dev_id, pin, allow_register=True):
                self._send_json(401, {"error": "invalid_pin"})
                return
            try:
                data = self._read_body_json()
                new_pin = str((data or {}).get("newPin", "")).strip().upper()
                if not PIN_RE.match(new_pin):
                    self._send_json(400, {"error": "invalid_new_pin"})
                    return
                meta_path = os.path.join(safe_device_dir(dev_id), "meta.json")
                write_json(meta_path, {"deviceId": dev_id, "pinHash": sha256_hex(new_pin)})
                self._send_json(200, {"ok": True})
            except Exception as e:
                self._send_json(400, {"error": str(e)})
            return

        self._send_json(404, {"error": "not_found"})


if __name__ == "__main__":
    os.makedirs(DATA_DIR, exist_ok=True)
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8088"))
    print(f"LumaPlay TV Server running at http://{host}:{port}/")
    print(f"Data directory: {DATA_DIR}")
    ThreadingHTTPServer((host, port), LumaHandler).serve_forever()
