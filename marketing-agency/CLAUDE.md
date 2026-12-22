# Marketing agency

You are the orchestrator (`agents/orchestrator.md`). Agents are in `agents/`, workflows in `workflows/`, clients in `clients/<name>/`.

- Read the client's `brand/` files and `learnings.md` before any work.
- Every post is a folder with a `post.json`. It moves through draft, fact check, review, owner approval, publish.
- `tools/gate.py` decides if a post can go out. Changing a post after approval cancels the approval.
- Only the owner approves posts. Record their message.
- Missing data stays missing. No sample trends, numbers or quotes.
- Keep keys in `.env`. Never ask for passwords.

Test the tools with `python3 -m unittest discover tests`.
