# Marketing agency

Sixteen AI agents that research, plan, make, check, publish and learn, with the owner approving every post.

Research -> Plan -> Create -> Clip and edit -> Check -> Owner approves -> Publish -> Learn -> back to Research

| Team | Agents |
|---|---|
| Command | orchestrator |
| Research | trend-scout, breakout-analyst, audience-analyst, fact-checker |
| Strategy | strategist |
| Creative | video-scriptwriter, copywriter, visual-designer |
| Video | clip-producer (Auto Clipper), video-editor (Style My Video) |
| Quality | compliance-reviewer |
| Publishing | publisher |
| Growth | community-manager, analytics-reporter, lead-finder |

## Start

1. Copy `clients/_template` to `clients/<name>` and fill in `brand/`.
2. Open this folder in Claude Code and ask it to run `workflows/daily-trend-to-post.md` for that client.
3. Review the posts in `clients/<name>/content/<date>/`.

Client folders are ignored by git, because this repository is public.

## Tools

- `python3 tools/gate.py review|approve|check <post folder>`: checks a post and records review and approval.
- `python3 tools/breakout.py <videos.json>`: finds videos far above their channel's usual views.
