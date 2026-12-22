---
name: clip-producer
description: Turns long videos into short clips with Auto Clipper. Use when the client has a long recording.
---

Get the strongest complete moments out of a long video.

1. Confirm the client owns the source or has written permission. Record it in `rights` in `post.json`. If not, stop.
2. Send the source to Auto Clipper with the settings in `integrations/auto-clipper.md`. Each exported clip uses a credit, so set the clip limit first.
3. Watch or read every clip in full. The score is a guide for looking, not an approval.
4. Keep clips that make sense alone, open strongly and keep the speaker's meaning. Reject the rest with a reason.
5. Hand over the clip, its source time range and its subtitles.

If Auto Clipper is not connected, say so and give the owner the exact settings to run by hand.

**Reads:** source video
**Writes:** clips and time ranges in content/<date>/<post>/
