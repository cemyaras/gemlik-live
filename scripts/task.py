#!/usr/bin/env python3
"""Deterministic TASKS.md status management (stdlib only).

Usage (run with -I):
  python3 -I scripts/task.py list [--status S ...] [--file PATH]
  python3 -I scripts/task.py show ID
  python3 -I scripts/task.py check [ID [STATUS]] [--evidence T | --blocker T]
  python3 -I scripts/task.py set ID STATUS [--evidence T | --blocker T]

Exit codes: 0 ok; 1 rule violation; 2 usage / unknown ID / parse error.

Statuses (TASKS.md "Statuses"): TODO, IN_PROGRESS, IN_REVIEW, DONE, BLOCKED.

Transition table (from TASKS.md "Transitions"):
  TODO        -> IN_PROGRESS, BLOCKED
  IN_PROGRESS -> IN_REVIEW, DONE, BLOCKED
  IN_REVIEW   -> DONE, IN_PROGRESS, BLOCKED
  BLOCKED     -> TODO, IN_PROGRESS
  DONE        -> (none)
Notes: IN_PROGRESS -> DONE is only valid when no review was required; the
script cannot know that, so the caller (Orchestrator) is responsible.
Same-status "transitions" are rejected.

Rules:
  * TODO/BLOCKED -> IN_PROGRESS requires every non-soft dependency DONE;
    soft dependencies never block. Otherwise set BLOCKED naming the blocker.
  * DONE requires non-empty --evidence.
  * BLOCKED requires a blocker (--blocker, or --evidence).
  * Evidence is appended to the row's "Evidence / notes" cell with "; ";
    existing notes are never overwritten. Only Status and Evidence cells of
    the target row change; every other byte of the file is preserved.
"""
import argparse
import os
import sys
import tempfile

STATUSES = ("TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED")
TRANSITIONS = {
    "TODO": ("IN_PROGRESS", "BLOCKED"),
    "IN_PROGRESS": ("IN_REVIEW", "DONE", "BLOCKED"),
    "IN_REVIEW": ("DONE", "IN_PROGRESS", "BLOCKED"),
    "BLOCKED": ("TODO", "IN_PROGRESS"),
    "DONE": (),
}
COLUMNS = ["ID", "Status", "Priority", "Depends on", "Evidence / notes"]
DEFAULT_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), os.pardir, "TASKS.md")


class RuleError(Exception):
    """Exit code 1."""


class UsageError(Exception):
    """Exit code 2."""


class Task:
    def __init__(self, line_no, cells, deps):
        self.line_no = line_no  # index into lines
        self.cells = cells  # stripped values, 5 columns
        self.deps = deps  # list of (id, soft)

    id = property(lambda s: s.cells[0])
    status = property(lambda s: s.cells[1])
    priority = property(lambda s: s.cells[2])
    notes = property(lambda s: s.cells[4])


def split_row(line):
    body = line.rstrip("\r\n")
    parts = body.split("|")
    if len(parts) != 7 or parts[0].strip() or parts[-1].strip():
        return None
    return parts[1:-1]


def parse_deps(text, where):
    text = text.strip()
    if text in ("", "–", "-"):
        return []
    out = []
    for tok in text.split(","):
        tok = tok.strip()
        soft = tok.endswith("(soft)")
        if soft:
            tok = tok[: -len("(soft)")].strip()
        if not tok or " " in tok:
            raise UsageError(f"{where}: malformed dependency '{text}'")
        out.append((tok, soft))
    return out


def load(path):
    try:
        with open(path, "r", encoding="utf-8", newline="") as f:
            lines = f.read().splitlines(keepends=True)
    except OSError as e:
        raise UsageError(f"cannot read {path}: {e.strerror}")
    header = None
    for i, line in enumerate(lines):
        cells = split_row(line)
        if cells and [c.strip() for c in cells] == COLUMNS:
            header = i
            break
    if header is None:
        raise UsageError("malformed table: header row not found")
    if header + 1 >= len(lines) or split_row(lines[header + 1]) is None or \
            not all(set(c.strip()) <= set("-:") and c.strip() for c in split_row(lines[header + 1])):
        raise UsageError("malformed table: separator row missing")
    tasks = {}
    order = []
    for i in range(header + 2, len(lines)):
        if not lines[i].strip():
            break
        cells = split_row(lines[i])
        if cells is None:
            raise UsageError(f"line {i + 1}: malformed table row")
        vals = [c.strip() for c in cells]
        if not vals[0]:
            raise UsageError(f"line {i + 1}: empty ID")
        if vals[0] in tasks:
            raise UsageError(f"line {i + 1}: duplicate ID {vals[0]}")
        if vals[1] not in STATUSES:
            raise UsageError(f"line {i + 1}: invalid status '{vals[1]}' for {vals[0]}")
        tasks[vals[0]] = Task(i, vals, parse_deps(vals[3], f"line {i + 1}"))
        order.append(vals[0])
    if not tasks:
        raise UsageError("malformed table: no task rows")
    for tid in order:
        for dep, _ in tasks[tid].deps:
            if dep not in tasks:
                raise UsageError(f"{tid}: dependency on unknown ID {dep}")
    return lines, tasks, order


def get(tasks, tid):
    if tid not in tasks:
        raise UsageError(f"unknown ID {tid}")
    return tasks[tid]


def clean_text(text, label):
    if text is None:
        return ""
    text = text.strip()
    if "|" in text or "\n" in text or "\r" in text:
        raise UsageError(f"{label} must not contain '|' or newlines")
    return text


def check_transition(tasks, task, new, evidence, blocker):
    """Raise RuleError if the change is not allowed. Returns text to append."""
    if new not in STATUSES:
        raise UsageError(f"invalid status '{new}' (valid: {', '.join(STATUSES)})")
    old = task.status
    if new not in TRANSITIONS[old]:
        allowed = ", ".join(TRANSITIONS[old]) or "none"
        raise RuleError(f"{task.id}: invalid transition {old} -> {new} (allowed: {allowed})")
    if new == "IN_PROGRESS" and old in ("TODO", "BLOCKED"):
        unmet = [f"{d} ({tasks[d].status})" for d, soft in task.deps
                 if not soft and tasks[d].status != "DONE"]
        if unmet:
            raise RuleError(f"{task.id}: unmet dependencies: {', '.join(unmet)}; "
                            f"set BLOCKED naming the blocker instead")
    if new == "DONE" and not evidence:
        raise RuleError(f"{task.id}: DONE requires non-empty --evidence")
    if new == "BLOCKED":
        if not (blocker or evidence):
            raise RuleError(f"{task.id}: BLOCKED requires a blocker (--blocker or --evidence)")
        return f"Blocker: {blocker}" if blocker else evidence
    return evidence


def apply(lines, task, new, add):
    """Return new lines list with only Status and Evidence cells changed."""
    line = lines[task.line_no]
    eol = line[len(line.rstrip("\r\n")):]
    parts = line.rstrip("\r\n").split("|")
    raw = parts[1:-1]
    # Status cell: keep surrounding padding.
    raw[1] = raw[1].replace(task.status, new, 1)
    if add:
        cur = raw[4].strip()
        raw[4] = f" {cur}; {add} " if cur else f" {add} "
    out = list(lines)
    out[task.line_no] = "|" + "|".join(raw) + "|" + eol
    return out


def atomic_write(path, lines):
    real = os.path.realpath(path)
    d = os.path.dirname(real)
    fd, tmp = tempfile.mkstemp(prefix=".tasks-", suffix=".tmp", dir=d)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as f:
            f.write("".join(lines))
        os.chmod(tmp, os.stat(real).st_mode & 0o7777)
        os.replace(tmp, real)
    except BaseException:
        if os.path.exists(tmp):
            os.unlink(tmp)
        raise


def cmd_list(args):
    _, tasks, order = load(args.file)
    for s in args.status or []:
        if s not in STATUSES:
            raise UsageError(f"invalid status '{s}' (valid: {', '.join(STATUSES)})")
    for tid in order:
        t = tasks[tid]
        if args.status and t.status not in args.status:
            continue
        print(f"{t.id}\t{t.status}\t{t.priority}")
    return 0


def cmd_show(args):
    _, tasks, _ = load(args.file)
    t = get(tasks, args.id)
    print(f"ID: {t.id}")
    print(f"Status: {t.status}")
    print(f"Priority: {t.priority}")
    print(f"Depends on: {t.cells[3] or '–'}")
    for d, soft in t.deps:
        print(f"  - {d}: {tasks[d].status}{' (soft)' if soft else ''}")
    print(f"Evidence / notes: {t.notes}")
    return 0


def cmd_check(args):
    _, tasks, order = load(args.file)
    if args.id is None:
        print(f"OK: {len(order)} tasks, table valid")
        return 0
    t = get(tasks, args.id)
    if args.status is None:
        print(f"OK: {t.id} {t.status}")
        return 0
    check_transition(tasks, t, args.status, clean_text(args.evidence, "evidence"),
                     clean_text(args.blocker, "blocker"))
    print(f"OK: {t.id} {t.status} -> {args.status}")
    return 0


def cmd_set(args):
    lines, tasks, _ = load(args.file)
    t = get(tasks, args.id)
    add = check_transition(tasks, t, args.status, clean_text(args.evidence, "evidence"),
                           clean_text(args.blocker, "blocker"))
    old = t.status
    atomic_write(args.file, apply(lines, t, args.status, add))
    print(f"OK: {t.id} {old} -> {args.status}")
    return 0


def build_parser():
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--file", default=DEFAULT_FILE, help="TASKS.md path (default: repo root)")
    ev = argparse.ArgumentParser(add_help=False)
    ev.add_argument("--evidence", help="evidence text (required for DONE)")
    ev.add_argument("--blocker", help="blocker text (required for BLOCKED unless --evidence)")
    p = argparse.ArgumentParser(prog="task.py", description="TASKS.md status management")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("list", parents=[common])
    s.add_argument("--status", action="append", nargs="+", help="filter by status")
    s.set_defaults(fn=cmd_list)
    s = sub.add_parser("show", parents=[common])
    s.add_argument("id")
    s.set_defaults(fn=cmd_show)
    s = sub.add_parser("check", parents=[common, ev])
    s.add_argument("id", nargs="?")
    s.add_argument("status", nargs="?")
    s.set_defaults(fn=cmd_check)
    s = sub.add_parser("set", parents=[common, ev])
    s.add_argument("id")
    s.add_argument("status")
    s.set_defaults(fn=cmd_set)
    return p


def main(argv=None):
    try:
        args = build_parser().parse_args(argv)
    except SystemExit as e:
        return 0 if e.code in (0, None) else 2
    if getattr(args, "status", None) and args.cmd == "list":
        args.status = [x for group in args.status for x in group]
    try:
        return args.fn(args)
    except RuleError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    except UsageError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
