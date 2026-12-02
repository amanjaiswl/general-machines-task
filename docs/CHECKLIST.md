# Checklists
## Before start_assignment
- [ ] Two clear days; session chosen for transcript export (start in a session that can be exported)
- [ ] `python3 -I scripts/gm.py status` says no clock is running
- [ ] User said yes to the warning, word for word, then `gm.py start --name ... --email ... --user-said-yes`
- [ ] Access key landed in ~/.gm/access_key (gm.py saves the raw response before parsing; if parsing fails, copy it from ~/.gm/raw/)
## Transcripts
- [ ] Run `python3 -I scripts/export_transcripts.py` (raw .jsonl + readable .md + sha256 manifest, output ~/gm-transcripts, outside repo). Re-run at the end; the session's .jsonl lives in ~/.claude/projects/-mnt-d-gen-machines*/ (it moves to a worktree-named dir after EnterWorktree, with full history; the script globs all of them)
## Submission needs (ask user, never guess)
phone, city, Bangalore hybrid answer, LinkedIn, GitHub, resume URL (public), doc URL (public, 7 parts), live URL (public), repo URL (public)
- [ ] Write-up in the candidate's own words
- [ ] Submit with margin; `gm.py time` first; `gm.py submit fields.json --confirm-submit`; `gm.py check RECEIPT` after
