# Gemlik Live with Codex

Start a fresh Codex session at the trusted repository root. Check the active
model in /status. The root is Orchestrator (gpt-6.3-astra). The other four
roles use gpt-6.2-sol. If a client overrides a model or lacks custom agents,
report the mismatch. Never silently substitute another model.

Role TOMLs reuse the Markdown bodies under .github/agents. Copilot keeps its
own YAML. Keep symlinks enabled at checkout so .agents/skills resolves to the
same three skill folders. No global config changes are needed. Use one
coordinator per task, including when switching between Copilot and Codex.

## Checks

- Run `codex exec --strict-config --ephemeral -s read-only 'Delegate to worker with fresh context. Use $visual-validation to return just the mobile viewport and routine deadline. No edits or tests.'`
  Expect 390 × 844 and 60 seconds including startup and build.
- Run the consultation commands in AGENTS.md from the root with Python 3.11
  or later, a signed-in Codex CLI with `codex debug prompt-input` support and a
  trusted checkout. Supply both rounds on re-review.
  Validate that the CLI reports read-only and approval never. Only accept a
  verdict with the requested paths, round and current evidence. Failed startup,
  missing reader, unverifiable files or a missing verdict leave review incomplete.
- The consultation starts a separate CLI session because custom agents inherit
  parent permissions. Its local stdio MCP reader exposes source and docs in
  200-line windows and only the specified review files. No shell, plugins or
  apps are needed by the reviewer. Use a trusted CLI configuration without
  other write-capable MCP servers. Never approve an alternative writable review.
- Verification of the harness does not change roadmap status. Follow AGENTS.md
  for application checks. Preserve docs/baseline, including its SwiftShader caveats.

[Codex subagents](https://developers.openai.com/codex/subagents/) ·
[Skills](https://developers.openai.com/codex/skills/)

The launcher skips the personal config file to exclude personal MCP servers.
Keep the project config free of additional MCP servers for consultations.
A valid report exits 0 for approval or advice, 1 for requested changes.
Treat any execution failure or INCOMPLETE result as an unfinished consultation.

With personal config disabled the CLI may warn that project config is
disabled. The launcher supplies the selected role file and Sol model explicitly
for that invocation. Do not persist trust to suppress the warning.

Before starting the consultation, the launcher inspects the named role in
the CLI-generated collaboration tool schema. Registration must match the
configured description and model. An unavailable or incompatible schema
ends the consultation as incomplete. This probe verifies registration. The
isolated parent reports the named agent's result.
