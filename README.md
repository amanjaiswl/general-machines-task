# General Machines task

Workspace for the General Machines Generalist Engineer assignment (48-hour browser build).

- **Live:** https://amanjaiswl.github.io/general-machines-task/ (deploys `app/` on every push to `main`)
- **App:** `app/`, static files, no build step
- **Decisions:** `docs/DECISIONS.md`, every unclear call and why
- **Plan and checklists:** `docs/PLAN_TEMPLATE.md`, `docs/CHECKLIST.md`

## Tooling
- `scripts/gm.py`: guarded client for the application server. Read-only by default; `start` and `submit` need explicit flags. Keeps the email, access key and raw responses in `~/.gm/` (private, never in this repo).
- `scripts/export_transcripts.py`: copies raw Claude Code session transcripts (main + subagents + worktrees) to `~/gm-transcripts` with readable copies and a sha256 manifest.
- `scripts/check_page.mjs`: headless Chromium smoke test (console errors, load, screenshots at desktop and phone width).
- `.claude/agents/`: read-only advisor subagents (research, QA, design critique). The main agent makes all edits.
