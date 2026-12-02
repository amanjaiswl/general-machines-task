# Project notes
- One agent (main) owns architecture and all edits. Subagents in .claude/agents are read-only advisors; do not let several agents edit the same files.
- Static, browser-only, no backend, no secrets. Thin deployed slice by hour 12.
- Log every unclear call in docs/DECISIONS.md with the reason.
- Never call start_assignment without the user's explicit yes to the warning. Never guess candidate details.
- Write-up must be the candidate's own words; draft only structure and facts.
