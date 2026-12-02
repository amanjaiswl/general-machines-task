# Project notes
- One agent (main) owns architecture and all edits. Subagents in .claude/agents are read-only advisors; do not let several agents edit the same files.
- Static, browser-only, no backend, no secrets. Thin deployed slice by hour 12.
- Log every unclear call in docs/DECISIONS.md with the reason.
- Talk to the application server only through `python3 -I scripts/gm.py`. Never call start or submit without the user's explicit yes in this conversation. Never guess candidate details.
- The access key lives only in ~/.gm/access_key. Never write it into the repo.
- Before calling a build done, run `node scripts/check_page.mjs` and fix console errors.
- Write-up must be the candidate's own words; draft only structure and facts.
