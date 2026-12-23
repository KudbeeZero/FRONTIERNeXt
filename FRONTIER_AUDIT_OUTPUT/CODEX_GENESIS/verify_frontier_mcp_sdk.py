"""Verify the Frontier MCP server with the installed official Python MCP client."""

import asyncio
import os
import sys

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


SERVER = r"C:\Users\domin\Documents\Codex\2026-12-19\new-chat\frontier_mcp.py"
SAFE_ENV_KEYS = ("PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP")


async def main():
    env = {key: os.environ[key] for key in SAFE_ENV_KEYS if key in os.environ}
    env["PYTHONUTF8"] = "1"
    params = StdioServerParameters(
        command=sys.executable,
        args=[SERVER],
        cwd=os.path.dirname(__file__),
        env=env,
    )
    async with stdio_client(params) as (read_stream, write_stream):
        async with ClientSession(read_stream, write_stream) as session:
            initialized = await asyncio.wait_for(session.initialize(), timeout=10)
            result = await asyncio.wait_for(session.list_tools(), timeout=10)
            names = sorted(tool.name for tool in result.tools)
            print(
                {
                    "handshake": "pass",
                    "server": initialized.server_info.name,
                    "protocol": initialized.protocol_version,
                    "tool_count": len(names),
                    "tools": names,
                    "token_supplied": False,
                    "game_required": False,
                },
                flush=True,
            )


if __name__ == "__main__":
    asyncio.run(main())
