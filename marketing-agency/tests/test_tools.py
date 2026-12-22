import contextlib
import datetime
import io
import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "tools"))
import breakout
import gate


class Gate(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = pathlib.Path(temp.name)
        (self.folder / "a.png").write_bytes(b"one")
        self.post = {"id": "p", "client": "c", "goal": "g", "assets": ["a.png"],
                     "platforms": {"instagram": {"format": "carousel", "caption": "hi"}},
                     "claims": [{"text": "t", "source": "https://x", "checked": "2026-12-22"}],
                     "rights": [{"assets": ["a.png"], "basis": "made by us"}], "ai_label": False}
        self.save()

    def save(self):
        (self.folder / "post.json").write_text(json.dumps(self.post))

    def run_gate(self, *args):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            code = gate.main([args[0], str(self.folder), *args[1:]])
        return code, out.getvalue()

    def approve(self):
        self.assertEqual(self.run_gate("review", "--by", "r")[0], 0)
        self.assertEqual(self.run_gate("approve", "--by", "owner", "--message", "yes")[0], 0)

    def test_ready_only_after_review_and_approval(self):
        self.assertEqual(self.run_gate("check")[0], 1)
        self.assertEqual(self.run_gate("approve", "--by", "owner", "--message", "yes")[0], 1)
        self.approve()
        self.assertEqual(self.run_gate("check"), (0, "READY\n"))

    def test_changed_image_cancels_approval(self):
        self.approve()
        (self.folder / "a.png").write_bytes(b"two")
        self.assertIn("changed since approval", self.run_gate("check")[1])

    def test_changed_caption_cancels_approval(self):
        self.approve()
        self.post = gate.load(self.folder)
        self.post["platforms"]["instagram"]["caption"] = "new"
        self.save()
        self.assertEqual(self.run_gate("check")[0], 1)

    def test_unsourced_claim_missing_rights_and_outside_asset_block(self):
        self.post["claims"][0]["source"] = ""
        self.post["rights"] = []
        self.post["assets"].append("../secret")
        self.save()
        out = self.run_gate("review", "--by", "r")[1]
        for text in ("no checked source", "no recorded right", "outside the post folder"):
            self.assertIn(text, out)


class Breakout(unittest.TestCase):
    today = datetime.date(2026, 12, 22)

    def videos(self, count, **extra):
        rows = [{"channel": "a", "title": str(i), "url": "", "views": 100, "published": "2026-12-01"} for i in range(count)]
        rows[0].update(extra)
        return rows

    def test_compares_with_channel_median(self):
        found, _ = breakout.find(self.videos(8, views=900), self.today)
        self.assertEqual([(v["title"], v["multiple"]) for v in found], [("0", 9.0)])

    def test_small_channels_and_new_videos_are_left_out(self):
        self.assertEqual(breakout.find(self.videos(7, views=900), self.today)[1], [{"channel": "a", "videos": 7}])
        self.assertEqual(breakout.find(self.videos(9, views=900, published="2026-12-21"), self.today)[0], [])


if __name__ == "__main__":
    unittest.main()
