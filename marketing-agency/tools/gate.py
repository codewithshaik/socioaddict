#!/usr/bin/env python3
"""Decide whether a post can be published.

gate.py review  <post folder> --by NAME
gate.py approve <post folder> --by NAME --message "the owner's words"
gate.py check   <post folder>

Review and approval store a digest of the content, so any later change cancels them.
"""
import argparse
import datetime
import hashlib
import json
import pathlib
import sys

STATE_KEYS = ("review", "approval", "published")


def load(folder):
    return json.loads((folder / "post.json").read_text(encoding="utf-8"))


def asset_path(folder, name):
    path = (folder / name).resolve()
    if not path.is_relative_to(folder.resolve()):
        raise ValueError(f"asset is outside the post folder: {name}")
    return path


def digest(folder, post):
    content = {k: v for k, v in post.items() if k not in STATE_KEYS}
    h = hashlib.sha256(json.dumps(content, sort_keys=True, ensure_ascii=False).encode())
    for name in sorted(post.get("assets", [])):
        h.update(name.encode() + b"\0" + hashlib.sha256(asset_path(folder, name).read_bytes()).digest())
    return h.hexdigest()


def problems(folder, post):
    found = []
    for key in ("id", "client", "goal"):
        if not post.get(key):
            found.append(f"{key} is empty")
    if not post.get("platforms"):
        found.append("no platform")
    for name, item in post.get("platforms", {}).items():
        for key in ("format", "caption"):
            if not item.get(key):
                found.append(f"{name}: {key} is empty")
    for name in post.get("assets", []):
        try:
            if not asset_path(folder, name).is_file():
                found.append(f"asset missing: {name}")
        except ValueError as error:
            found.append(str(error))
    # The array must exist even when empty: it shows the fact check happened.
    if not isinstance(post.get("claims"), list):
        found.append("claims list is missing")
    for claim in post.get("claims") or []:
        if not (claim.get("text") and claim.get("source") and claim.get("checked")):
            found.append(f"claim has no checked source: {claim.get('text', '?')}")
    covered = {name for right in post.get("rights", []) if right.get("basis") for name in right.get("assets", [])}
    for name in post.get("assets", []):
        if name not in covered:
            found.append(f"no recorded right to use: {name}")
    if not isinstance(post.get("ai_label"), bool):
        found.append("ai_label must be true or false")
    return found


def blockers(folder, post):
    found = problems(folder, post)
    if found:
        return found
    now = digest(folder, post)
    for key in ("review", "approval"):
        record = post.get(key)
        if not record:
            found.append(f"no {key}")
        elif record.get("digest") != now:
            found.append(f"changed since {key}")
    return found


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("action", choices=("review", "approve", "check"))
    parser.add_argument("folder", type=pathlib.Path)
    parser.add_argument("--by")
    parser.add_argument("--message")
    args = parser.parse_args(argv)
    post = load(args.folder)

    if args.action == "check":
        found = blockers(args.folder, post)
    else:
        if not args.by or (args.action == "approve" and not args.message):
            parser.error("review needs --by; approve needs --by and --message")
        found = problems(args.folder, post)
        if args.action == "approve" and not found:
            review = post.get("review")
            if not review or review.get("digest") != digest(args.folder, post):
                found = ["needs a current review first"]
    if found:
        print("BLOCKED")
        for item in found:
            print("-", item)
        return 1
    if args.action == "check":
        print("READY")
        return 0
    record = {"by": args.by, "at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
              "digest": digest(args.folder, post)}
    if args.message:
        record["message"] = args.message
    post["review" if args.action == "review" else "approval"] = record
    (args.folder / "post.json").write_text(json.dumps(post, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("RECORDED", args.action)
    return 0


if __name__ == "__main__":
    sys.exit(main())
