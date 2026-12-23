"""Run a token-free MCP JSON-RPC stdio handshake against the configured server."""

import asyncio
import json
import os
import re
import sys
from pathlib import Path

from mcp.types import LATEST_PROTOCOL_VERSION


SERVER = r"C:\Users\domin\Documents\Codex\2026-12-19\new-chat\frontier_mcp.py"
SAFE_ENV_KEYS = ("PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP")


async def send(process, message):
    process.stdin.write((json.dumps(message, separators=(",", ":")) + "\n").encode())
    await process.stdin.drain()


async def response_for(process, wanted_id):
    while True:
        line = await asyncio.wait_for(process.stdout.readline(), timeout=10)
        if not line:
            raise RuntimeError("server closed stdout before the response")
        message = json.loads(line)
        if message.get("id") == wanted_id:
            if "error" in message:
                raise RuntimeError(f"server returned JSON-RPC error: {message['error'].get('message', 'unknown')}")
            return message.get("result", {})


def safe_message(value):
    value = re.sub(r"(?i)bearer\s+[^\s,;]+", "Bearer <redacted>", value)
    value = re.sub(r"(?i)(session[_ -]?token\s*[=:]\s*)\S+", r"\1<redacted>", value)
    return value[:240]


async def main():
    if not Path(SERVER).is_file():
        print({"handshake": "blocked", "message": "registered server script is missing"}, flush=True)
        raise SystemExit(1)

    child_env = {key: os.environ[key] for key in SAFE_ENV_KEYS if key in os.environ}
    child_env["PYTHONUTF8"] = "1"
    print({"phase": "launching_server", "python_version": sys.version.split()[0], "transport": "stdio"}, flush=True)
    process = await asyncio.create_subprocess_exec(
        sys.executable,
        SERVER,
        cwd=str(Path(__file__).resolve().parent),
        env=child_env,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    print({"phase": "server_process_started"}, flush=True)
    try:
        await send(
            process,
            {
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": {
                    "protocolVersion": LATEST_PROTOCOL_VERSION,
                    "capabilities": {},
                    "clientInfo": {"name": "Codex Frontier probe", "version": "1.0"},
                },
            },
        )
        initialized = await response_for(process, 1)
        await send(process, {"jsonrpc": "2.0", "method": "notifications/initialized"})
        listed = await send_and_wait_tools(process)
        names = sorted(tool["name"] for tool in listed.get("tools", []))
        print(
            {
                "handshake": "pass",
                "server": initialized.get("serverInfo", {}).get("name"),
                "negotiated_protocol": initialized.get("protocolVersion"),
                "tool_count": len(names),
                "tools": names,
                "session_token_supplied": False,
                "game_available_required": False,
            },
            flush=True,
        )
    except Exception as error:
        print(
            {"handshake": "blocked", "error_type": type(error).__name__, "message": safe_message(str(error))},
            flush=True,
        )
        raise SystemExit(1)
    finally:
        if process.returncode is None:
            process.terminate()
            try:
                await asyncio.wait_for(process.wait(), timeout=2)
            except TimeoutError:
                process.kill()
                await process.wait()


async def send_and_wait_tools(process):
    await send(process, {"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
    return await response_for(process, 2)


if __name__ == "__main__":
    asyncio.run(main())
