import contextlib
import io
import unittest
from unittest.mock import patch

import update_recent_updates as updates


class RecentUpdatesTests(unittest.TestCase):
    def test_discovery_distinguishes_new_content_sync_replacement_and_moved_audio(self):
        root = "content/books/书/"
        files = ["sync.md", "replace.md", "move.md", "new.mp3.md", "chapter.md", "empty.md"]
        snapshots = {
            "base:sync.md": '{{< audio src="1.mp3" >}}',
            "head:sync.md": '{{< audio src="1.mp3" sync="/sync.json" >}}',
            "base:replace.md": '{{< audio src="2.mp3" >}}',
            "head:replace.md": '{{< audio src="2-new.mp3" >}}',
            "base:move.md": "",
            "head:move.md": '{{< audio src="3.mp3" >}}',
            "base:new.mp3.md": '{{< audio src="4.mp3" >}}',
            "head:new.mp3.md": '{{< audio src="4.mp3" >}}\n{{< audio src="5.mp3" >}}',
            "head:chapter.md": "---\ntitle: 正文\n---\n\n新章节",
            "head:empty.md": "---\ntitle: 空页\n---\n",
        }
        pages = {root + file: ("/books/书/" + file[:-3], file[:-3]) for file in files}
        pages[root + "_index.md"] = ("/books/书", "说明")

        def git(*args):
            if args[1] == "diff":
                return "".join(f"{'M' if index < 4 else 'A'}\0{root}{file}\0" for index, file in enumerate(files))
            revision, path = args[2].split(":", 1)
            if path == updates.SHELF:
                return '{{< bookcover url="书/" author="作者" image="books/书.jpg" title="书名" >}}'
            return snapshots[revision + ":" + path.removeprefix(root)]

        with patch.object(updates, "output", side_effect=git), patch.object(
            updates, "book_audio_at", return_value={"1.mp3", "2.mp3", "3.mp3", "4.mp3"}
        ), contextlib.redirect_stdout(io.StringIO()):
            found = updates.discover("base", "head", pages)["书"]["items"]
        self.assertEqual([item["src"] for item in found[updates.AUDIO]], ["5.mp3"])
        self.assertEqual([item["title"] for item in found[updates.CHAPTER]], ["chapter"])

    def test_upsert_merges_same_day_and_deduplicates_after_a_date_change(self):
        group = {"book": "书", "author": "作者", "cover": "book.jpg", "page": "/books/书"}
        item = {"page": "/books/书/first", "src": "1.mp3", "title": "第一篇"}
        same_chapter = dict(item, src="1-2.mp3")
        next_item = {"page": "/books/书/second", "src": "2.mp3", "title": "第二篇"}
        group["items"] = {updates.AUDIO: [item]}
        with contextlib.redirect_stdout(io.StringIO()):
            rows = updates.upsert([], {"书": group}, "2026-11-28")
            self.assertEqual(updates.upsert(rows, {"书": group}, "2026-11-29"), rows)
            group["items"][updates.AUDIO].append(same_chapter)
            rows = updates.upsert(rows, {"书": group}, "2026-11-28")
            self.assertEqual(rows[0]["title"], "第一篇")
            self.assertEqual(rows[0]["page"], "/books/书/first")
            group["items"][updates.AUDIO].append(next_item)
            result = updates.upsert(rows, {"书": group}, "2026-11-28")
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["items"], [same_chapter, item, next_item])
        self.assertEqual(result[0]["title"], "《第一篇》等 2 篇")
        self.assertEqual(result[0]["page"], "/books/书")

    def test_live_page_checks_the_actual_chapter_and_same_origin_audio_endpoint(self):
        page = updates.PublishedChapter()
        page.feed(
            '<body data-reading-path="/books/%E4%B9%A6/first/">'
            '<source src="/.netlify/functions/audio?book=test&amp;src=5.mp3">'
            '<source src="https://other.test/.netlify/functions/audio?src=6.mp3">'
        )
        self.assertEqual(page.path, "/books/书/first")
        self.assertEqual(list(page.audio), ["5.mp3"])
        chapter_cache = {page.path: page}
        self.assertTrue(updates.availability({"page": page.path}, chapter_cache, {}))
        self.assertFalse(updates.availability({"page": page.path, "src": "6.mp3"}, chapter_cache, {}))


if __name__ == "__main__":
    unittest.main()
