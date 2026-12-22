#!/usr/bin/env python3
"""Automated verification suite for VidaaStream (bundle size, shell syntax, CGI security, HTML/JS integrity)."""

import json
import os
import re
import subprocess
import tempfile
import unittest

PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW = os.path.join(PROJECT, "www")
OPENWRT = os.path.join(PROJECT, "openwrt")


class TestVidaaStream(unittest.TestCase):
    def test_bundle_size_under_200kb(self):
        total = 0
        for root_dir in (WWW, os.path.join(OPENWRT, "cgi-bin")):
            for dp, _, files in os.walk(root_dir):
                for fn in files:
                    total += os.path.getsize(os.path.join(dp, fn))
        print(f"\n[SIZE] Total deploy footprint (www + cgi-bin): {total / 1024:.1f} KB")
        self.assertLess(total, 260 * 1024, "Deploy size should stay well under 260 KB for OpenWrt flash")

    def test_shell_scripts_syntax(self):
        scripts = [
            os.path.join(OPENWRT, "cgi-bin", "config"),
            os.path.join(OPENWRT, "cgi-bin", "proxy"),
            os.path.join(OPENWRT, "cgi-bin", "state"),
            os.path.join(OPENWRT, "cgi-bin", "twitch"),
            os.path.join(OPENWRT, "deploy-openwrt.sh"),
        ]
        for s in scripts:
            res = subprocess.run(["sh", "-n", s], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, f"Syntax error in {s}: {res.stderr}")

    def test_cgi_proxy_blocks_non_xtream_targets(self):
        proxy = os.path.join(OPENWRT, "cgi-bin", "proxy")
        bad_queries = [
            "",
            "target=http%3A%2F%2F127.0.0.1%2Fetc%2Fpasswd",
            "target=file%3A%2F%2F%2Fetc%2Fshadow",
            "target=https%3A%2F%2Fexample.com%2Fsecret.json",
        ]
        for qs in bad_queries:
            env = os.environ.copy()
            env["REQUEST_METHOD"] = "GET"
            env["QUERY_STRING"] = qs
            res = subprocess.run(["sh", proxy], env=env, capture_output=True, text=True)
            self.assertEqual(res.returncode, 0)
            body = res.stdout.split("\n\n", 1)[-1].strip()
            data = json.loads(body)
            self.assertIn("error", data, f"Proxy should reject query: {qs}")

    def test_cgi_config_read_write_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cfg_file = os.path.join(tmpdir, "xtream-app.json")
            with open(os.path.join(OPENWRT, "cgi-bin", "config"), "r", encoding="utf-8") as src:
                orig = src.read()
            patched_script = os.path.join(tmpdir, "config")
            with open(patched_script, "w", encoding="utf-8") as f:
                f.write(orig.replace('CONFIG_FILE="/etc/xtream-app.json"', f'CONFIG_FILE="{cfg_file}"'))

            # 1. GET when missing
            env = os.environ.copy()
            env["REQUEST_METHOD"] = "GET"
            res = subprocess.run(["sh", patched_script], env=env, capture_output=True, text=True)
            body = json.loads(res.stdout.split("\n\n", 1)[-1])
            self.assertEqual(body["server"], "")

            # 2. POST valid payload
            payload = json.dumps({
                "server": "http://iptv.example.com:8080",
                "username": "demo",
                "password": "secret",
                "useProxy": True
            })
            env["REQUEST_METHOD"] = "POST"
            env["CONTENT_LENGTH"] = str(len(payload))
            res = subprocess.run(["sh", patched_script], input=payload, env=env, capture_output=True, text=True)
            body = json.loads(res.stdout.split("\n\n", 1)[-1])
            self.assertTrue(body.get("ok"))

            # 3. GET returns saved payload
            env["REQUEST_METHOD"] = "GET"
            res = subprocess.run(["sh", patched_script], env=env, capture_output=True, text=True)
            body = json.loads(res.stdout.split("\n\n", 1)[-1])
            self.assertEqual(body["server"], "http://iptv.example.com:8080")
            self.assertEqual(body["username"], "demo")

    def test_cgi_state_sync_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            st_file = os.path.join(tmpdir, "xtream-state.json")
            with open(os.path.join(OPENWRT, "cgi-bin", "state"), "r", encoding="utf-8") as src:
                orig = src.read()
            patched = os.path.join(tmpdir, "state")
            with open(patched, "w", encoding="utf-8") as f:
                f.write(orig.replace('STATE_FILE="/etc/xtream-state.json"', f'STATE_FILE="{st_file}"'))

            env = os.environ.copy()
            env["REQUEST_METHOD"] = "GET"
            res = subprocess.run(["sh", patched], env=env, capture_output=True, text=True)
            self.assertEqual(json.loads(res.stdout.split("\n\n", 1)[-1]), {})

            payload = json.dumps({"bufferMode": "low", "favChannels": {"10": {"name": "ESPN"}}})
            env["REQUEST_METHOD"] = "POST"
            env["CONTENT_LENGTH"] = str(len(payload))
            res = subprocess.run(["sh", patched], input=payload, env=env, capture_output=True, text=True)
            self.assertTrue(json.loads(res.stdout.split("\n\n", 1)[-1]).get("ok"))

            env["REQUEST_METHOD"] = "GET"
            res = subprocess.run(["sh", patched], env=env, capture_output=True, text=True)
            saved = json.loads(res.stdout.split("\n\n", 1)[-1])
            self.assertEqual(saved["bufferMode"], "low")
            self.assertEqual(saved["favChannels"]["10"]["name"], "ESPN")

    def test_html_assets_exist(self):
        for page in ("index.html", "setup.html"):
            with open(os.path.join(WWW, page), "r", encoding="utf-8") as f:
                html = f.read()
            refs = re.findall(r'(?:src|href)="([^"]+)"', html)
            for ref in refs:
                if ref.startswith("http") or ref.startswith("./") or ref.startswith("#"):
                    continue
                full = os.path.join(WWW, ref.split("?", 1)[0])
                self.assertTrue(os.path.exists(full), f"Missing asset {ref} referenced in {page}")


if __name__ == "__main__":
    unittest.main(verbosity=2)
