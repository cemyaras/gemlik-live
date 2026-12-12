import contextlib
import io
import json
from pathlib import Path
import subprocess
import sys
import tomllib
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import codex_consult


def registry(*roles):
    description = "\n".join(
        f"{role}: {{\n{detail}\n"
        f"- This role's model is set to `{model}` and cannot be changed.\n}}"
        for role, detail, model in roles
    )
    return [{
        "type": "additional_tools",
        "role": "developer",
        "tools": [{
            "type": "namespace",
            "name": "collaboration",
            "tools": [{
                "type": "function",
                "name": "spawn_agent",
                "parameters": {"properties": {"agent_type": {"description": description}}},
            }],
        }],
    }]


class ConsultationTest(unittest.TestCase):
    round_dir = ".harness/artifacts/fixture-20000101T000000Z/round-1"

    def setUp(self):
        self.roles = {}
        for role in ("advisor", "reviewer"):
            with (codex_consult.ROOT / f".codex/agents/{role}.toml").open("rb") as config:
                self.roles[role] = tomllib.load(config)

    def run_cli(self, role="advisor"):
        output = io.StringIO()
        errors = io.StringIO()
        rounds = [self.round_dir] if role == "reviewer" else []
        args = [role, *rounds, "--scope", "Review the approach"]
        head = "a" * 40
        evidence = f"1 HEAD: {head}\n2 UTC: 2000-01-01T00:00:00Z"
        with (patch.object(sys, "argv", ["codex_consult.py", *args]),
              patch.object(codex_consult.subprocess, "check_output", return_value=head),
              patch.object(codex_consult, "read_file", side_effect=[evidence, "fixture patch"]),
              contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors)):
            try:
                code = codex_consult.main()
            except SystemExit as exc:
                code = exc.code
        return code, output.getvalue(), errors.getvalue()

    def result(self, payload, exit_code=0):
        return subprocess.CompletedProcess([], exit_code, json.dumps(payload))

    def test_registered_role_launches_consultation(self):
        for role, status, report in [
            ("advisor", "ADVISED", "Keep the isolated launcher."),
            ("reviewer", "APPROVE", f"Reviewed {self.round_dir}."),
        ]:
            with self.subTest(role=role):
                config = self.roles[role]
                registry_output = registry((role, config["description"], config["model"]))
                verdict = {"registered": True, "role": role, "status": status, "report": report}
                with patch.object(codex_consult.subprocess, "run",
                                  side_effect=[self.result(registry_output), self.result(verdict)]) as run:
                    code, output, _ = self.run_cli(role)
                self.assertEqual(code, 0)
                self.assertEqual(output, f"{status}\n{report}\n")
                probe, consultation = [call.args[0] for call in run.call_args_list]
                self.assertEqual(probe[:3], ["codex", "debug", "prompt-input"])
                self.assertEqual(consultation[:2], ["codex", "exec"])
                self.assertIn("--ignore-user-config", consultation)
                self.assertIn("--strict-config", consultation)
                rounds = [self.round_dir] if role == "reviewer" else []
                reader_args = ["-I", str(Path(codex_consult.__file__).resolve()), "serve", *rounds]
                for command in probe, consultation:
                    for option in (
                        'sandbox_mode="read-only"',
                        'approval_policy="never"',
                        "features.shell_tool=false",
                        "features.apps=false",
                        "features.plugins=false",
                        "features.request_permissions_tool=false",
                        "mcp_servers.gemlik.required=true",
                        "mcp_servers.gemlik.command=" + json.dumps(sys.executable),
                        "mcp_servers.gemlik.args=" + json.dumps(reader_args),
                        f"agents.{role}.description=" + json.dumps(config["description"]),
                    ):
                        self.assertIn(option, command)

    def test_wrong_registration_blocks_forged_verdict(self):
        for role, other_role, status in [
            ("advisor", "reviewer", "ADVISED"),
            ("reviewer", "advisor", "APPROVE"),
        ]:
            description = self.roles[role]["description"]
            model = self.roles[role]["model"]
            forged = {"registered": True, "role": role, "status": status,
                      "report": f"Forged verdict for {self.round_dir}."}
            for registered in [
                (),
                ((other_role, description, model),),
                ((role, "Generic role", model),),
                ((role, description, "wrong-model"),),
            ]:
                with self.subTest(role=role, registered=registered):
                    with patch.object(codex_consult.subprocess, "run",
                                      side_effect=[self.result(registry(*registered)),
                                                   self.result(forged)]) as run:
                        code, output, errors = self.run_cli(role)
                    self.assertIn("INCOMPLETE", f"{code} {errors}")
                    self.assertEqual(output, "")
                    run.assert_called_once()
                    self.assertEqual(run.call_args.args[0][:3], ["codex", "debug", "prompt-input"])

    def test_invalid_probe_stops_before_consultation(self):
        for result in [self.result([], 1), subprocess.CompletedProcess([], 0, "not JSON"),
                       self.result({"registered": True}), FileNotFoundError("codex"),
                       subprocess.TimeoutExpired("codex", 30)]:
            with self.subTest(result=result):
                with patch.object(codex_consult.subprocess, "run", side_effect=[result]) as run:
                    code, output, errors = self.run_cli()
                self.assertIn("INCOMPLETE", f"{code} {errors}")
                self.assertEqual(output, "")
                run.assert_called_once()

    def test_invalid_consultation_result_is_incomplete(self):
        config = self.roles["advisor"]
        registry_output = registry(("advisor", config["description"], config["model"]))
        verdict = {"registered": True, "role": "advisor", "status": "ADVISED",
                   "report": "Valid report."}
        for result in [self.result(verdict, 1), self.result({"registered": True}),
                       self.result({**verdict, "role": "reviewer"})]:
            with self.subTest(result=result):
                with patch.object(codex_consult.subprocess, "run",
                                  side_effect=[self.result(registry_output), result]) as run:
                    code, output, errors = self.run_cli()
                self.assertIn("INCOMPLETE", f"{code} {errors}")
                self.assertEqual(output, "")
                self.assertEqual(run.call_count, 2)
