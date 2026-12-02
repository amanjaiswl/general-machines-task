#!/usr/bin/env python3
"""Export raw Claude Code session transcripts for submission.
Usage: python3 -I scripts/export_transcripts.py [OUT_DIR]
Copies every raw .jsonl (main + subagent) unmodified, renders a readable .md per
session, writes a sha256 manifest, and WARNS (never edits) where the real access key
(~/.gm/access_key) appears, plus any other standalone 32-character code. Covers the
main checkout's project dir and any worktree project dirs. Output goes outside the
repo (default ~/gm-transcripts)."""
import hashlib, json, re, shutil, sys
from pathlib import Path

PROJECTS = Path.home() / ".claude/projects"
SRCS = sorted(PROJECTS.glob("-mnt-d-gen-machines*"))
OUT = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / "gm-transcripts"
KEY = re.compile(r"(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32}(?![A-Za-z0-9_-])")
_k = Path.home() / ".gm/access_key"
REAL_KEY = _k.read_text().strip() if _k.exists() else None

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
    files = [(src, p) for src in SRCS for p in sorted(src.rglob("*.jsonl"))]
    for src, p in files:
        rel = p.relative_to(PROJECTS)
        dst = OUT / "raw" / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(p, dst)
        md = OUT / "readable" / rel.with_suffix(".md")
        md.parent.mkdir(parents=True, exist_ok=True)
        md.write_text(render(p))
        h = hashlib.sha256(p.read_bytes()).hexdigest()
        manifest.append(f"{h}  {rel}")
        text = p.read_text(errors="replace")
        if REAL_KEY and REAL_KEY in text:
            print(f"KEY: {rel} contains your real access key {text.count(REAL_KEY)} time(s). Expected if you started here; it is shared with General Machines only.")
        other = set(KEY.findall(text)) - {REAL_KEY}
        if other: print(f"note: {rel} has {len(other)} other standalone 32-char code(s). Probably IDs or hashes; skim if unsure.")
    (OUT / "MANIFEST.sha256").write_text("\n".join(manifest) + "\n")
    print(f"Exported {len(manifest)} file(s) to {OUT}")
main()
