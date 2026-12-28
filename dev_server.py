#!/usr/bin/env python3
"""Local dev entrypoint for LumaPlay TV (delegates to server.py on 127.0.0.1:8088)."""
import os
import runpy

os.environ.setdefault("HOST", "127.0.0.1")
os.environ.setdefault("PORT", "8088")
os.environ.setdefault("ALLOW_PRIVATE_PROXY", "1")
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "server.py"), run_name="__main__")
