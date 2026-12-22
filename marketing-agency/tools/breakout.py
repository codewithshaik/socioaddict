#!/usr/bin/env python3
"""Find videos far above their own channel's usual views.

breakout.py videos.json [--min-multiple 3] [--min-videos 8]

Input: a list of {"channel", "title", "url", "views", "published"} (published is YYYY-MM-DD).
Videos under 3 days old are left out, because their views are still climbing.
"""
import argparse
import collections
import datetime
import json
import statistics
import sys


def find(videos, today, min_multiple=3.0, min_videos=8):
    channels = collections.defaultdict(list)
    for video in videos:
        if (today - datetime.date.fromisoformat(video["published"])).days >= 3:
            channels[video["channel"]].append(video)
    found, skipped = [], []
    for name, items in channels.items():
        median = statistics.median(v["views"] for v in items)
        if len(items) < min_videos or not median:
            skipped.append({"channel": name, "videos": len(items)})
            continue
        for video in items:
            multiple = video["views"] / median
            if multiple >= min_multiple:
                found.append({**video, "channel_median": median, "multiple": round(multiple, 1)})
    return sorted(found, key=lambda v: -v["multiple"]), skipped


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("file")
    parser.add_argument("--min-multiple", type=float, default=3.0)
    parser.add_argument("--min-videos", type=int, default=8)
    args = parser.parse_args()
    with open(args.file, encoding="utf-8") as handle:
        videos = json.load(handle)
    found, skipped = find(videos, datetime.date.today(), args.min_multiple, args.min_videos)
    json.dump({"breakouts": found, "skipped_too_few_videos": skipped}, sys.stdout, indent=2, ensure_ascii=False)
    print()


if __name__ == "__main__":
    main()
