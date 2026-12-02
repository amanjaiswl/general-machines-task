#!/usr/bin/env python3
"""Guarded client for the General Machines application MCP server.

Read-only by default. The two state-changing tools need explicit flags:

  python3 -I scripts/gm.py info                     # get_assignment, no args
  python3 -I scripts/gm.py status                   # get_assignment with email only
  python3 -I scripts/gm.py brief                    # get_assignment with email + key
  python3 -I scripts/gm.py time                     # time_left
  python3 -I scripts/gm.py check RECEIPT_ID         # check_submission
  python3 -I scripts/gm.py start --name "Full Name" --email you@x --user-said-yes
  python3 -I scripts/gm.py submit FIELDS.json --confirm-submit

State lives in ~/.gm/ (mode 700, files 600), never in the repo:
  email, access_key, and raw/<timestamp>-<tool>.json for every response.

start never retries. It writes the raw response to disk BEFORE parsing it,
so the one-time access key can't be lost to a crash or a parse error.
"""
import argparse, json, os, re, sys, time, urllib.request, urllib.error
from pathlib import Path

URL = "https://generalmachines.ai/hiring/mcp/"
HOME = Path.home() / ".gm"
WARNING = ("The 48-hour clock runs on our server and starts the moment you start. "
           "It cannot be paused, reset or restarted. Are you sure you want to start now?")
SUBMIT_REQUIRED = ["full_name", "email", "access_key", "phone", "current_city", "bangalore_hybrid",
                   "linkedin_url", "github_url", "doc_url", "live_url", "repo_url", "resume_url"]


def secure_home():
    os.umask(0o077)
    (HOME / "raw").mkdir(parents=True, exist_ok=True)
    os.chmod(HOME, 0o700)


def read(name):
    p = HOME / name
    return p.read_text().strip() if p.exists() else None


def write(name, value):
    p = HOME / name
    p.write_text(value + "\n")
    os.chmod(p, 0o600)


def call(tool, args, timeout=60):
    secure_home()
    body = json.dumps({"jsonrpc": "2.0", "id": int(time.time()), "method": "tools/call",
                       "params": {"name": tool, "arguments": args}}).encode()
    req = urllib.request.Request(URL, data=body, method="POST", headers={
        "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
        "User-Agent": "generic-mcp-client/1.0"})
    raw_path = HOME / "raw" / f"{time.strftime('%Y%m%dT%H%M%S')}-{tool}.json"
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
    except urllib.error.HTTPError as e:
        raw = e.read()
    raw_path.write_bytes(raw)          # persist first, parse second
    os.chmod(raw_path, 0o600)
    data = json.loads(raw)
    if "error" in data:
        sys.exit(f"Server error: {data['error']}  (raw saved: {raw_path})")
    text = "\n".join(c.get("text", "") for c in data["result"].get("content", []))
    return text, data["result"].get("isError", False), raw_path


def need(name):
    v = read(name)
    if not v:
        sys.exit(f"Missing ~/.gm/{name}. Run start first (or write it there by hand).")
    return v


def extract_key(text):
    m = re.search(r"(?i)access[ _-]?key[^A-Za-z0-9]{0,40}([A-Za-z0-9_-]{32})\b", text)
    return m.group(1) if m else None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("info"); sub.add_parser("status"); sub.add_parser("brief"); sub.add_parser("time")
    c = sub.add_parser("check"); c.add_argument("receipt")
    s = sub.add_parser("start")
    s.add_argument("--name", required=True); s.add_argument("--email", required=True)
    s.add_argument("--user-said-yes", action="store_true",
                   help="Only after the candidate read the warning word for word and said yes.")
    u = sub.add_parser("submit"); u.add_argument("fields_json")
    u.add_argument("--confirm-submit", action="store_true")
    a = ap.parse_args()

    if a.cmd == "info":
        print(call("get_assignment", {})[0])
    elif a.cmd == "status":
        email = read("email")
        if not email:
            sys.exit("Missing ~/.gm/email. Write the candidate's email there first.")
        print(call("get_assignment", {"email": email})[0].split("\n---\n")[-1].strip())
    elif a.cmd == "brief":
        print(call("get_assignment", {"email": need("email"), "access_key": need("access_key")})[0])
    elif a.cmd == "time":
        print(call("time_left", {"email": need("email"), "access_key": need("access_key")})[0])
    elif a.cmd == "check":
        print(call("check_submission", {"receipt_id": a.receipt, "email": need("email"),
                                        "access_key": need("access_key")})[0])
    elif a.cmd == "start":
        if not a.user_said_yes:
            sys.exit(f'Refusing to start. Show the candidate this, word for word, and get a yes:\n\n"{WARNING}"\n\n'
                     "Then re-run with --user-said-yes.")
        if read("access_key"):
            sys.exit("~/.gm/access_key already exists: a clock was already started. Not calling start again.")
        secure_home(); write("email", a.email)
        text, is_err, raw_path = call("start_assignment", {"full_name": a.name, "email": a.email,
                                                           "confirm_start": True}, timeout=180)
        key = extract_key(text)
        if key:
            write("access_key", key)
            print(f"STARTED. Access key saved to ~/.gm/access_key (keep it private). Raw: {raw_path}\n")
        else:
            print(f"No access key parsed. If the text below says it started, copy the key from the raw "
                  f"file into ~/.gm/access_key by hand: {raw_path}\n")
        print(text)
    elif a.cmd == "submit":
        if not a.confirm_submit:
            sys.exit("Refusing to submit without --confirm-submit (the candidate must approve every value).")
        fields = json.loads(Path(a.fields_json).read_text())
        fields.setdefault("email", need("email")); fields.setdefault("access_key", need("access_key"))
        missing = [k for k in SUBMIT_REQUIRED if not fields.get(k)]
        if missing:
            sys.exit(f"Missing required fields (ask the candidate, never guess): {missing}")
        text, is_err, raw_path = call("submit_application", fields, timeout=180)
        print(text)
        if is_err:
            sys.exit(1)


if __name__ == "__main__":
    main()
