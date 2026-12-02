#!/usr/bin/env python3
"""Export raw Claude Code session transcripts for submission.
Usage: python3 -I scripts/export_transcripts.py [OUT_DIR]
Copies every raw .jsonl (main + subagent) unmodified, renders a readable .md per
session, writes a sha256 manifest, and WARNS (never edits) if an access key-like
string appears. Output goes outside the repo (default ~/gm-transcripts)."""
import hashlib, json, re, shutil, sys
from pathlib import Path

SRC = Path.home() / ".claude/projects/-mnt-d-gen-machines"
OUT = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / "gm-transcripts"
KEY = re.compile(r"\b[0-9a-f]{32}\b")

def render(p):
    lines = []
    for raw in p.read_text(errors="replace").splitlines():
        try: e = json.loads(raw)
        except Exception: continue
        m = e.get("message")
        if not isinstance(m, dict): continue
        role, c = m.get("role", e.get("type", "?")), m.get("content")
        if isinstance(c, list):
            c = "\n".join(b.get("text") or json.dumps(b)[:2000] for b in c if isinstance(b, dict))
        lines.append(f"## {role}\n\n{c}\n")
    return "\n".join(lines)

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = []
    for p in sorted(SRC.rglob("*.jsonl")):
        rel = p.relative_to(SRC)
        dst = OUT / "raw" / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, dst)
        md = OUT / "readable" / rel.with_suffix(".md")
        md.parent.mkdir(parents=True, exist_ok=True)
        md.write_text(render(p))
        h = hashlib.sha256(p.read_bytes()).hexdigest()
        manifest.append(f"{h}  {rel}")
        hits = set(KEY.findall(p.read_text(errors="replace")))
        if hits: print(f"WARNING: {rel} has {len(hits)} 32-hex string(s) (possible access key). Review before sharing.")
    (OUT / "MANIFEST.sha256").write_text("\n".join(manifest) + "\n")
    print(f"Exported {len(manifest)} file(s) to {OUT}")
main()
