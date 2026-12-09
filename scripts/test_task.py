import contextlib
import io
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import task  # noqa: E402

FIXTURE = """# Fixture

Prose line with | pipe that must survive.

| ID | Status | Priority | Depends on | Evidence / notes |
| --- | --- | --- | --- | --- |
| A.1 | TODO | P0 | – | |
| A.2 | TODO | P0 | A.1 | Note two |
| A.3 | TODO | P0 | A.1 (soft) | |
| A.4 | IN_PROGRESS | P0 | – | |
| A.5 | IN_REVIEW | P0 | A.1, A.3 (soft) | Existing note |
| A.6 | BLOCKED | P0 | A.1 | Blocked by O1 |
| A.7 | DONE | P0 | – | build ✓ |

Trailing prose.
"""


class TaskTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = os.path.join(self.tmp.name, "TASKS.md")
        with open(self.path, "w", encoding="utf-8", newline="") as f:
            f.write(FIXTURE)

    def read(self):
        with open(self.path, "rb") as f:
            return f.read()

    def run_cli(self, *argv, path=None):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = task.main([*argv, "--file", path or self.path])
        return code, out.getvalue(), err.getvalue()

    def test_list_and_filter(self):
        code, out, _ = self.run_cli("list")
        self.assertEqual(code, 0)
        self.assertEqual(len(out.strip().splitlines()), 7)
        code, out, _ = self.run_cli("list", "--status", "TODO", "BLOCKED")
        self.assertEqual([l.split("\t")[0] for l in out.splitlines()], ["A.1", "A.2", "A.3", "A.6"])
        self.assertEqual(self.run_cli("list", "--status", "NOPE")[0], 2)

    def test_show(self):
        code, out, _ = self.run_cli("show", "A.5")
        self.assertEqual(code, 0)
        self.assertIn("A.1: TODO", out)
        self.assertIn("A.3: TODO (soft)", out)
        self.assertIn("Existing note", out)

    def test_valid_transition_and_byte_preservation(self):
        before = self.read().decode().splitlines(keepends=True)
        code, _, _ = self.run_cli("set", "A.1", "IN_PROGRESS")
        self.assertEqual(code, 0)
        after = self.read().decode().splitlines(keepends=True)
        self.assertEqual(len(before), len(after))
        diff = [i for i, (a, b) in enumerate(zip(before, after)) if a != b]
        self.assertEqual(len(diff), 1)
        self.assertEqual(after[diff[0]], "| A.1 | IN_PROGRESS | P0 | – | |\n")

    def test_evidence_appended(self):
        code, _, _ = self.run_cli("set", "A.5", "DONE", "--evidence", "build ✓; review APPROVE")
        self.assertEqual(code, 0)
        self.assertIn("| A.5 | DONE | P0 | A.1, A.3 (soft) | Existing note; build ✓; review APPROVE |",
                      self.read().decode())

    def test_invalid_transition(self):
        before = self.read()
        code, _, err = self.run_cli("set", "A.1", "DONE", "--evidence", "x")
        self.assertEqual(code, 1)
        self.assertIn("invalid transition", err)
        self.assertEqual(self.read(), before)
        self.assertEqual(self.run_cli("set", "A.7", "IN_PROGRESS")[0], 1)

    def test_unmet_hard_dependency(self):
        before = self.read()
        code, _, err = self.run_cli("set", "A.2", "IN_PROGRESS")
        self.assertEqual(code, 1)
        self.assertIn("A.1", err)
        self.assertIn("BLOCKED", err)
        self.assertEqual(self.read(), before)
        self.assertEqual(self.run_cli("set", "A.6", "IN_PROGRESS")[0], 1)

    def test_hard_dependency_met(self):
        self.assertEqual(self.run_cli("set", "A.1", "IN_PROGRESS")[0], 0)
        self.assertEqual(self.run_cli("set", "A.1", "IN_REVIEW")[0], 0)
        self.assertEqual(self.run_cli("set", "A.1", "DONE", "--evidence", "ok")[0], 0)
        self.assertEqual(self.run_cli("set", "A.2", "IN_PROGRESS")[0], 0)

    def test_soft_dependency_allowed(self):
        self.assertEqual(self.run_cli("set", "A.3", "IN_PROGRESS")[0], 0)

    def test_done_without_evidence(self):
        before = self.read()
        for ev in ([], ["--evidence", "  "]):
            code, _, err = self.run_cli("set", "A.5", "DONE", *ev)
            self.assertEqual(code, 1)
            self.assertIn("evidence", err)
        self.assertEqual(self.read(), before)

    def test_blocked_without_blocker(self):
        before = self.read()
        code, _, err = self.run_cli("set", "A.4", "BLOCKED")
        self.assertEqual(code, 1)
        self.assertIn("blocker", err)
        self.assertEqual(self.read(), before)
        self.assertEqual(self.run_cli("set", "A.4", "BLOCKED", "--blocker", "O1")[0], 0)
        self.assertIn("| A.4 | BLOCKED | P0 | – | Blocker: O1 |", self.read().decode())

    def test_unknown_id_and_status(self):
        self.assertEqual(self.run_cli("show", "Z.9")[0], 2)
        self.assertEqual(self.run_cli("set", "Z.9", "DONE", "--evidence", "x")[0], 2)
        self.assertEqual(self.run_cli("set", "A.1", "WAT")[0], 2)
        self.assertEqual(self.run_cli("bogus")[0], 2)

    def test_check_no_write(self):
        before = self.read()
        self.assertEqual(self.run_cli("check")[0], 0)
        self.assertEqual(self.run_cli("check", "A.1", "IN_PROGRESS")[0], 0)
        self.assertEqual(self.run_cli("check", "A.2", "IN_PROGRESS")[0], 1)
        self.assertEqual(self.read(), before)

    def test_parse_errors(self):
        def write(text):
            p = os.path.join(self.tmp.name, "bad.md")
            with open(p, "w", encoding="utf-8") as f:
                f.write(text)
            return p
        head = FIXTURE.split("| A.1")[0]
        cases = {
            "no table": "nothing\n",
            "duplicate": head + "| A.1 | TODO | P0 | – | |\n| A.1 | TODO | P0 | – | |\n",
            "unknown dep": head + "| A.1 | TODO | P0 | B.9 | |\n",
            "bad status": head + "| A.1 | DOING | P0 | – | |\n",
            "bad row": head + "| A.1 | TODO |\n",
        }
        for name, text in cases.items():
            with self.subTest(name):
                self.assertEqual(self.run_cli("list", path=write(text))[0], 2)

    def test_crlf_preserved(self):
        with open(self.path, "wb") as f:
            f.write(FIXTURE.replace("\n", "\r\n").encode())
        self.assertEqual(self.run_cli("set", "A.1", "IN_PROGRESS")[0], 0)
        data = self.read()
        self.assertEqual(data.count(b"\r\n"), data.count(b"\n"))
        self.assertIn(b"| A.1 | IN_PROGRESS | P0 | \xe2\x80\x93 | |\r\n", data)


if __name__ == "__main__":
    unittest.main()
