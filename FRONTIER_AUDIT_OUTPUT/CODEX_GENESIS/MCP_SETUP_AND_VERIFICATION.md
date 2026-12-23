# Frontier MCP setup and verification

## Registration found

Claude's project registration names the server `frontier`, uses stdio, and launches the existing script at `C:\Users\domin\Documents\Codex\2026-12-19\new-chat\frontier_mcp.py` with Python. It has no explicit per-server environment map. Source inspection found seven tools, each annotated read-only:

1. `local_status`
2. `world_briefing`
3. `scan_plot`
4. `nearby_plots`
5. `standings`
6. `commander_briefing`
7. `commander_answer`

The server reads `FRONTIER_SESSION_TOKEN` from its process environment for authenticated local-game requests. I did not read, copy, log, or print its value.

## Codex configuration

Added a `[mcp_servers.frontier]` entry to the existing user Codex config at `C:\Users\domin\.codex\config.toml`. It uses the absolute existing script path, a seven-tool allowlist, `default_tools_approval_mode = "writes"`, and `env_vars = ["FRONTIER_SESSION_TOKEN"]`. `env_vars` forwards the value from Codex's local process environment without storing it in TOML. The existing `node_repl` and `upstash` entries remained present after the append. No credential value was written.

This follows Codex's documented stdio `command`, `args`, `env_vars`, and `enabled_tools` settings: [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) and [configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference).

## Verification results

- Interpreter: the registered `python` resolves to `C:\Users\domin\AppData\Local\Programs\Python\Python314\python.exe`, Python `3.14.11`; installed MCP Python SDK `2.3.0`.
- Transport/config: the config entry uses stdio with the existing script and references only `FRONTIER_SESSION_TOKEN` by environment variable name. `CODEX_HOME` and the session-token variable were absent in this process. No token value was read, printed, copied, or passed to the probe.
- Real MCP SDK handshake: **PASS** using `ClientSession` and `stdio_client` with the configured script, an isolated working directory, a minimal environment, and no token. Negotiated protocol `2025-11-25`; server name `Frontier`; `tools/list` returned all seven configured tools: `commander_answer`, `commander_briefing`, `local_status`, `nearby_plots`, `scan_plot`, `standings`, and `world_briefing`.
- Sandbox diagnosis: the non-elevated child process produced no stdio response. With the user-authorized elevated local process, the same read-only SDK handshake succeeded. No Frontier tool was invoked and no game was required.
- Codex CLI: an earlier `codex.exe mcp list` attempt still reported **`failed to resolve CODEX_HOME` / `Could not find home directory`**. The Python MCP handshake is verified; loading the registration inside the Codex CLI process remains unverified. Do not set `HOME` or `CODEX_HOME` as a workaround.
- Game and authenticated tool calls: not tested in this unit. The handshake does not claim that the local game is running or that token-authenticated tool calls work.

## Next verification

Resolve the Codex CLI home-directory startup separately, then confirm `codex mcp list` sees the existing entry. When the local game and the already-configured token are available to the intended Codex process, test read-only tools on LocalNet and report summaries without exposing player-private text or credentials. Do not start/restart the game, retrieve the token, write secrets, or alter the MCP server registration as part of this setup.

## 2026-12-22 Codex session recheck

- The current Codex tool registry exposed GitHub and other app MCP tools but no Frontier tools. The local server configuration entry and registered script path were present; the process environment did not contain `FRONTIER_SESSION_TOKEN` (value was not read).
- A fresh official Python MCP SDK stdio-client attempt did not produce a handshake response or output within about 20 seconds and was stopped. No Frontier tool was invoked. The earlier elevated handshake result above is historical and does not verify this current session.
- `codex.cmd --version` and `codex.cmd --help` run but warn that the home directory could not be found. With a **one-command** `CODEX_HOME=C:\Users\domin\.codex` override, `codex.cmd mcp list` and `codex.cmd mcp get frontier` read the existing config successfully. The server is enabled with stdio transport and all seven tool names; the CLI masks configured environment values. This override was process-local and was not persisted.
- Even with the config loaded, the CLI reports access denied while cleaning/creating `C:\Users\domin\.codex\tmp\arg0-windows` aliases. No configuration or credential was changed. The current Codex tool registry still exposes no Frontier tools, and no MCP tool call was made through the CLI in this recheck.
- `codex mcp list` through the PowerShell shim was blocked because script execution is disabled. The installed `codex.cmd mcp list` without `CODEX_HOME` returned `Error: failed to resolve CODEX_HOME` / `Could not find home directory`.
- Current-session status: **Frontier registration loads in the CLI with the supported one-shot home override, but actual tool handshake/calls are still unverified here.** Game/network observations in earlier reports are not refreshed by this recheck.
