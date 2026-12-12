"""Launch a read-only Codex consultation with a narrow local file reader."""
import argparse
from datetime import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import tomllib

ROOT = Path(__file__).resolve().parents[1]
ROUND = re.compile(r"\.harness/artifacts/[\w.-]+-\d{8}T\d{6}Z/round-[1-9]\d*")
TOOL = {
    "name": "gemlik_read",
    "description": "Read a repository text file by relative path, optionally from a 1-based line.",
    "inputSchema": {"type": "object", "required": ["path"], "properties": {
        "path": {"type": "string"}, "start": {"type": "integer", "minimum": 1}}},
    "annotations": {"readOnlyHint": True},
}


def read_file(path, rounds, start=1):
    file = (ROOT / path).resolve(strict=True)
    rel = file.relative_to(ROOT)
    if rel.parts[0] == ".harness":
        if rel.parent.as_posix() not in rounds or rel.name not in ("changes.patch", "validation.md"):
            raise ValueError("Outside assigned review")
    elif (rel.parts[0] not in {"src", "pipeline", "scripts", "docs", ".github", ".codex"}
          and len(rel.parts) != 1) or file.suffix not in {
            ".ts", ".css", ".html", ".md", ".py", ".mjs", ".toml", ".yml", ".txt"}:
        raise ValueError("Outside source scope")
    if not file.is_file() or file.stat().st_size > 1_000_000 or start < 1:
        raise ValueError("Invalid file or range")
    lines = file.read_text(encoding="utf-8").splitlines()
    return "\n".join(f"{i+1} {lines[i]}" for i in range(start-1, min(start+199, len(lines))))


def serve(rounds):
    for line in sys.stdin:
        request = json.loads(line)
        if "id" not in request:
            continue
        reply = {"jsonrpc": "2.0", "id": request["id"]}
        method = request["method"]
        if method == "initialize":
            reply["result"] = {"protocolVersion": "2025-03-26", "capabilities": {"tools": {}},
                               "serverInfo": {"name": "gemlik", "version": "1"}}
        elif method == "tools/list":
            reply["result"] = {"tools": [TOOL]}
        elif method == "tools/call" and request["params"]["name"] == TOOL["name"]:
            try:
                args = request["params"]["arguments"]
                text = read_file(args["path"], rounds, args.get("start", 1))
                error = False
            except (KeyError, OSError, TypeError, ValueError):
                text, error = "File unavailable or outside scope", True
            reply["result"] = {"content": [{"type": "text", "text": text}], "isError": error}
        elif method == "ping":
            reply["result"] = {}
        else:
            reply["error"] = {"code": -32601, "message": "Unknown method"}
        print(json.dumps(reply), flush=True)


def check_evidence(evidence, head):
    hashes = re.findall(r"^\d+ HEAD: ([0-9a-f]+)$", evidence, re.M)
    stamps = re.findall(r"^\d+ UTC: (.+)$", evidence, re.M)
    if hashes != [head] or len(stamps) != 1:
        return False
    try:
        datetime.strptime(stamps[0], "%Y-%m-%dT%H:%M:%SZ")
        return True
    except ValueError:
        return False


def registration_options(role, role_file, options):
    try:
        with role_file.open("rb") as stream:
            config = tomllib.load(stream)
        description = config["description"]
        model = config["model"]
        features = config["features"]
        if (config["name"] != role or not isinstance(description, str) or not description.strip()
                or model != "gpt-6.2-sol"
                or any(features[key] is not False for key in
                       ("shell_tool", "apps", "plugins", "request_permissions_tool"))):
            return None
        options = [
            *options,
            "-c", f"agents.{role}.config_file=" + json.dumps(str(role_file)),
            "-c", f"agents.{role}.description=" + json.dumps(description),
        ]
        # The diagnostic lacks exec's --ignore-user-config flag.
        with tempfile.TemporaryDirectory(prefix="gemlik-codex-probe-") as probe_home:
            probe = subprocess.run(
                ["codex", "debug", "prompt-input", *options, "Check role registration."],
                cwd=ROOT, env={**os.environ, "CODEX_HOME": probe_home},
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True, timeout=30,
            )
        if probe.returncode:
            return None
        expected = (f"{role}: {{\n{description}\n"
                    f"- This role's model is set to `{model}` and cannot be changed.\n}}")
        registries = [
            tool["parameters"]["properties"]["agent_type"]["description"]
            for item in json.loads(probe.stdout)
            if item["type"] == "additional_tools" and item.get("role") == "developer"
            for namespace in item["tools"]
            if namespace.get("type") == "namespace" and namespace.get("name") == "collaboration"
            for tool in namespace["tools"]
            if tool.get("type") == "function" and tool.get("name") == "spawn_agent"
        ]
        if len(registries) == 1 and re.search(r"^" + re.escape(expected) + r"$", registries[0], re.M):
            return options
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError, AttributeError):
        return None
    return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("role", choices=["reviewer", "advisor", "serve"])
    parser.add_argument("rounds", nargs="*")
    parser.add_argument("--scope")
    args = parser.parse_args()
    rounds = [r.rstrip("/") for r in args.rounds]
    if any(not ROUND.fullmatch(r) for r in rounds):
        parser.error("Expected a repository-relative round directory")
    if args.role == "serve":
        return serve(rounds)
    if not args.scope or bool(rounds) != (args.role == "reviewer"):
        parser.error("Provide --scope and, for reviewer only, round directory paths")
    if rounds:
        head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        for directory in rounds:
            evidence = read_file(directory + "/validation.md", rounds)
            if (not check_evidence(evidence, head)
                    or not read_file(directory + "/changes.patch", rounds).strip()):
                parser.error("INCOMPLETE: stale HEAD, missing UTC or empty patch")
    server = ["-I", str(Path(__file__).resolve()), "serve", *rounds]
    prompt = (f"Isolated read-only consultation. Before dispatch verify that the custom "
              f"{args.role} is listed. If absent or uncertain return INCOMPLETE. Never substitute. "
              f"Delegate once with fresh context to the custom "
              f"{args.role} agent. Pass only the following paths and scope. Tell it to use "
              f"gemlik_read exclusively. Wait for the named agent. Return only a JSON object "
              f"with registered (boolean confirming registration before dispatch), role (agent name), status (APPROVE, CHANGES_REQUESTED, ADVISED or INCOMPLETE), "
              f"and report (verbatim reply including paths). On failure use INCOMPLETE. No other tools. "
              f"Paths: {rounds}. Scope: {args.scope}")
    role_file = ROOT / ".codex" / "agents" / (args.role + ".toml")
    options = registration_options(args.role, role_file, [
        "-c", 'sandbox_mode="read-only"',
        "-c", 'model="gpt-6.3-astra"',
        "-c", 'agents.default_subagent_model="gpt-6.2-sol"',
        "-c", 'approval_policy="never"', "-c", "features.shell_tool=false",
        "-c", "features.request_permissions_tool=false",
        "-c", "features.apps=false", "-c", "features.plugins=false",
        "-c", "mcp_servers.gemlik.command=" + json.dumps(sys.executable),
        "-c", "mcp_servers.gemlik.args=" + json.dumps(server),
        "-c", "mcp_servers.gemlik.required=true",
    ])
    if options is None:
        sys.exit(f"INCOMPLETE: custom {args.role} registration could not be verified")
    try:
        result = subprocess.run(
            ["codex", "exec", "--strict-config", "--ignore-user-config", "--ephemeral", *options, prompt],
            cwd=ROOT, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True,
        )
        reply = json.loads(result.stdout)
        status = reply["status"]
        report = reply["report"]
        allowed = ("APPROVE", "CHANGES_REQUESTED") if rounds else ("ADVISED",)
        if (result.returncode or reply["registered"] is not True or reply["role"] != args.role or status not in allowed
                or not isinstance(report, str) or not report.strip() or report.lstrip().startswith("INCOMPLETE")
                or not all(directory in report for directory in rounds)):
            raise ValueError
    except (OSError, subprocess.SubprocessError, ValueError, TypeError, KeyError):
        sys.exit("INCOMPLETE: missing or invalid consultation result")
    print(status, report, sep="\n")
    return 1 if status == "CHANGES_REQUESTED" else 0


if __name__ == "__main__":
    sys.exit(main())
