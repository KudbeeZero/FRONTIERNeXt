"""Read-only, token-free Frontier MCP observations for Phase 10."""

import asyncio
import json
import os
import sys

import httpx
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


SERVER = r"C:\Users\domin\Documents\Codex\2026-12-19\new-chat\frontier_mcp.py"
SAFE_ENV_KEYS = ("PATH", "SYSTEMROOT", "WINDIR", "TEMP", "TMP")
ALLOWED = {
    "local_status": {"network", "ready", "ascendAsaId", "freePurchases", "atomicPurchase"},
    "world_briefing": {"plots", "claimed", "contested", "biomes", "last_update"},
}


def result_payload(result):
    structured = getattr(result, "structuredContent", None)
    if isinstance(structured, dict):
        return structured
    for block in getattr(result, "content", []):
        text = getattr(block, "text", None)
        if text:
            try:
                value = json.loads(text)
                if isinstance(value, dict):
                    return value
            except json.JSONDecodeError:
                pass
    return {}


async def main():
    env = {key: os.environ[key] for key in SAFE_ENV_KEYS if key in os.environ}
    env["PYTHONUTF8"] = "1"
    params = StdioServerParameters(command=sys.executable, args=[SERVER], cwd=os.path.dirname(__file__), env=env)
    async with stdio_client(params) as (read_stream, write_stream):
        async with ClientSession(read_stream, write_stream) as session:
            await asyncio.wait_for(session.initialize(), timeout=10)
            for name in ("local_status", "world_briefing"):
                try:
                    result = await asyncio.wait_for(session.call_tool(name, {}), timeout=10)
                    if getattr(result, "isError", False):
                        print(json.dumps({"tool": name, "result": "tool_error"}))
                        continue
                    payload = result_payload(result)
                    safe = {key: payload[key] for key in ALLOWED[name] if key in payload}
                    print(json.dumps({"tool": name, "result": "ok" if safe else "no_safe_fields", "data": safe}, sort_keys=True))
                except Exception as error:
                    print(json.dumps({"tool": name, "result": "unavailable", "error_type": type(error).__name__}, sort_keys=True))
            try:
                response = await asyncio.to_thread(
                    httpx.get, "http://127.0.0.1:5000/api/economics", timeout=5.0
                )
                if response.is_success:
                    payload = response.json()
                    allowed = {
                        "network", "asaId", "totalSupply", "inGameCirculating",
                        "ownedParcelCount", "currentDailyBaseEmission", "economyMode",
                    }
                    safe = {key: payload[key] for key in allowed if key in payload}
                    print(json.dumps({"tool": "api_economics", "result": "ok", "data": safe}, sort_keys=True))
                else:
                    print(json.dumps({"tool": "api_economics", "result": f"http_{response.status_code}"}))
            except Exception as error:
                print(json.dumps({"tool": "api_economics", "result": "unavailable", "error_type": type(error).__name__}, sort_keys=True))
            try:
                response = await asyncio.to_thread(
                    httpx.get, "http://127.0.0.1:5000/api/game/slim-state", timeout=8.0
                )
                if response.is_success:
                    state = response.json()
                    parcels = state.get("parcels", [])
                    players = {player.get("id"): player.get("isAI") for player in state.get("players", [])}
                    counts = {"plots": len(parcels), "player_owned": 0, "ai_owned": 0, "other_owned": 0, "unclaimed": 0}
                    for plot in parcels:
                        owner = plot.get("ownerId")
                        is_ai = players.get(owner)
                        key = "unclaimed" if not owner else ("ai_owned" if is_ai is True else "player_owned" if is_ai is False else "other_owned")
                        counts[key] += 1
                    print(json.dumps({"tool": "api_plot_owner_counts", "result": "ok", "data": counts}, sort_keys=True))
                else:
                    print(json.dumps({"tool": "api_plot_owner_counts", "result": f"http_{response.status_code}"}))
            except Exception as error:
                print(json.dumps({"tool": "api_plot_owner_counts", "result": "unavailable", "error_type": type(error).__name__}, sort_keys=True))
            try:
                response = await asyncio.to_thread(
                    httpx.get, "http://127.0.0.1:4001/genesis", timeout=5.0
                )
                if response.is_success:
                    payload = response.json()
                    safe = {key: payload[key] for key in ("id", "network", "hash") if key in payload}
                    print(json.dumps({"tool": "algod_genesis", "result": "ok", "data": safe}, sort_keys=True))
                else:
                    print(json.dumps({"tool": "algod_genesis", "result": f"http_{response.status_code}"}))
            except Exception as error:
                print(json.dumps({"tool": "algod_genesis", "result": "unavailable", "error_type": type(error).__name__}, sort_keys=True))


if __name__ == "__main__":
    asyncio.run(main())
