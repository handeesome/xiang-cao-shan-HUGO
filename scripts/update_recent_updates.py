"""Propose homepage updates from published changes to books."""

import argparse
import csv
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
import re
import shlex
import subprocess
import tempfile
import time
from urllib.error import URLError
from urllib.parse import parse_qs, quote, unquote, urlsplit
from urllib.request import Request, urlopen

import yaml


ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "data/recent_updates.yaml"
SHELF = "content/books/_index.md"
PUBLIC_SITE = "https://xiangcaoshan.netlify.app"
BEIJING = timezone(timedelta(hours=8))
CHAPTER = "新章节"
AUDIO = "新增语音"


def output(*command):
    return subprocess.check_output(command, cwd=ROOT).decode("utf-8-sig")


def shortcodes(text, name):
    pattern = r"\{\{[<%]\s+" + name + r"\s+(.*?)[>%]\}\}"
    for arguments in re.findall(pattern, text, re.DOTALL):
        yield dict(argument.split("=", 1) for argument in shlex.split(arguments) if "=" in argument)


def audio_sources(text):
    return {
        unquote(options["src"]).lstrip("/")
        for options in shortcodes(text, "audio")
        if options.get("src")
    }


def site_path(value):
    return unquote(urlsplit(value).path).rstrip("/")


def book_audio_at(revision, book):
    # Book audio shortcodes are written on individual lines.
    result = subprocess.run(
        ["git", "grep", "-h", "-E", r"\{\{[<%][[:space:]]+audio[[:space:]]",
         revision, "--", f"content/books/{book}"],
        cwd=ROOT, capture_output=True, check=False,
    )
    if result.returncode not in (0, 1):
        raise RuntimeError(result.stderr.decode("utf-8", errors="replace"))
    return audio_sources(result.stdout.decode("utf-8-sig"))


def public_pages():
    rows = csv.DictReader(output("hugo", "list", "published").splitlines())
    return {
        row["path"].replace("\\", "/"): (site_path(row["permalink"]), row["title"])
        for row in rows
        if row.get("path") and row.get("permalink")
    }


def discover(base, head, pages):
    metadata = {
        options["url"].strip("/"): options
        for options in shortcodes(output("git", "show", f"{head}:{SHELF}"), "bookcover")
        if options.get("url")
    }
    changed = iter(output(
        "git", "diff", "--name-status", "-z", "--find-renames", "--diff-filter=AMR",
        base, head, "--", "content/books",
    ).rstrip("\0").split("\0"))
    groups, known_audio = {}, {}
    for change in changed:
        if not change:
            continue
        previous = next(changed)
        path = next(changed) if change.startswith("R") else previous
        if path not in pages or not path.endswith(".md") or path == SHELF:
            continue
        parts = path.split("/")
        if len(parts) < 4:
            continue
        book = parts[2]
        info = metadata.get(book)
        if not info:
            print(f"书架缺少元数据，跳过 {path}")
            continue
        if book not in groups:
            book_page = pages.get(f"content/books/{book}/_index.md") or pages.get(f"content/books/{book}/index.md")
            if not book_page:
                print(f"找不到书籍入口，跳过 {path}")
                continue
            groups[book] = {
                "book": info["title"], "author": info["author"],
                "cover": info["image"], "page": book_page[0], "items": defaultdict(list),
            }
        group = groups[book]
        page, title = pages[path]
        after = output("git", "show", f"{head}:{path}")
        before = "" if change == "A" else output("git", "show", f"{base}:{previous}")
        if re.search(r"(?im)^bookHref\s*[:=]", after):
            continue
        if change == "A" and not path.endswith("/_index.md"):
            body = re.sub(r"\A---\s*\n.*?\n---\s*\n", "", after, count=1, flags=re.DOTALL)
            if body.strip():
                group["items"][CHAPTER].append({"page": page, "title": title})
        old, new = audio_sources(before), audio_sources(after)
        added = new - old
        if added and old - new:
            print(f"录音有增有减，需确认是否替换：{page}")
            continue
        if not added:
            continue
        if book not in known_audio:
            known_audio[book] = book_audio_at(base, book)
        new_recordings = added - known_audio[book]
        known_audio[book].update(new_recordings)
        group["items"][AUDIO].extend(
            {"page": page, "title": title, "src": source} for source in sorted(new_recordings)
        )
    return groups


def item_key(item):
    return site_path(item["page"]), item.get("src")


def upsert(manifest, groups, published_date):
    """Merge groups into generated rows and preserve manual rows as entered."""
    new_rows = []
    for group in groups.values():
        for kind, items in group["items"].items():
            if not items:
                continue
            matching = [
                row for row in manifest
                if str(row["date"]) == published_date
                and row["kind"] == kind and row["book"] == group["book"]
            ]
            manual_pages = {site_path(row["page"]) for row in matching if "items" not in row}
            if group["page"] in manual_pages:
                continue
            row = next((row for row in matching if "items" in row), None)
            old_items = row["items"] if row else []
            keys = {
                item_key(item)
                for known in manifest
                if known["kind"] == kind and known["book"] == group["book"]
                for item in known.get("items", [])
            }
            additions = [
                item for item in items if item_key(item) not in keys and item["page"] not in manual_pages
            ]
            if not additions:
                continue
            items = sorted(old_items + additions, key=lambda item: (item["page"], item.get("src", "")))
            first = items[0]
            title = (
                f"新增 {len(items)} 段语音" if kind == AUDIO
                else f"《{first['title']}》等 {len(items)} 篇" if len(items) > 1
                else first["title"]
            )
            entry = {
                "date": published_date, "page": group["page"] if len({i["page"] for i in items}) > 1 else first["page"],
                "book": group["book"], "author": group["author"], "title": title,
                "cover": group["cover"], "kind": kind, "items": items,
            }
            if row is not None:
                row.update(entry)
            else:
                new_rows.append(entry)
            print(f"《{group['book']}》{kind} {len(additions)} 项")
    return new_rows + manifest


class PublishedChapter(HTMLParser):
    def __init__(self):
        super().__init__()
        self.path = None
        self.audio = {}

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "body":
            self.path = site_path(attrs.get("data-reading-path") or "")
        if tag == "source":
            source = urlsplit(attrs.get("src") or "")
            if not source.netloc and source.path == "/.netlify/functions/audio":
                src = parse_qs(source.query).get("src", [""])[0]
                self.audio[unquote(src).lstrip("/")] = source.geturl()


def open_public(path, **headers):
    return urlopen(Request(PUBLIC_SITE + path, headers=headers), timeout=15)


def availability(item, chapters, recordings):
    page = item["page"]
    try:
        if page not in chapters:
            chapter = PublishedChapter()
            with open_public(quote(page, safe="/") + "/") as response:
                chapter.feed(response.read().decode("utf-8"))
            chapters[page] = chapter
        chapter = chapters[page]
        if chapter.path != page:
            return False
        if "src" not in item:
            return True
        audio = chapter.audio.get(item["src"])
        if not audio:
            return False
        if audio not in recordings:
            with open_public(audio, Range="bytes=0-1023") as response:
                recordings[audio] = response.status in (200, 206) and (
                    response.headers.get_content_type().startswith("audio/")
                    or response.read(3) == b"ID3"
                )
        return recordings[audio]
    except (OSError, URLError, UnicodeError):
        return False


def verify(groups, wait_seconds):
    pending = [item for group in groups.values() for items in group["items"].values() for item in items]
    deadline = time.monotonic() + wait_seconds
    while pending:
        chapters, recordings = {}, {}
        pending = [item for item in pending if not availability(item, chapters, recordings)]
        delay = min(20, deadline - time.monotonic())
        if not pending or delay <= 0:
            break
        time.sleep(delay)
    for item in pending:
        print(f"尚未核实线上开放：{item['page']} {item.get('src', '')}".rstrip())
    return not pending


def write_manifest(path, text):
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", newline="\n", dir=path.parent, delete=False,
    ) as handle:
        temporary = Path(handle.name)
        handle.write(text)
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="Baseline Git revision")
    parser.add_argument("--head", default="HEAD", help="Published revision, checked out locally")
    parser.add_argument("--date", type=date.fromisoformat, help="Known publication date in Beijing")
    parser.add_argument("--verify", action="store_true", help="Check the live chapter and recording")
    parser.add_argument("--wait", type=int, default=0, help="Seconds to wait for the live deployment")
    parser.add_argument("--write", action="store_true", help="Write verified entries into the manifest")
    parser.add_argument("--output", type=Path, default=MANIFEST, help="Manifest path")
    args = parser.parse_args()
    if args.write and not args.verify:
        parser.error("--write requires --verify")
    base = output("git", "rev-parse", "--verify", "--end-of-options", f"{args.base}^{{commit}}").strip()
    head = output("git", "rev-parse", "--verify", "--end-of-options", f"{args.head}^{{commit}}").strip()
    if head != output("git", "rev-parse", "HEAD").strip():
        parser.error("--head must match the checked-out revision so Hugo can resolve page paths")
    groups = discover(base, head, public_pages())
    if args.verify and not verify(groups, args.wait):
        return 1
    published_date = (args.date or datetime.now(BEIJING).date()).isoformat()
    source = args.output.read_text(encoding="utf-8") if args.output.exists() else ""
    current = yaml.safe_load(source) or []
    baseline = yaml.safe_dump(current, allow_unicode=True, sort_keys=False)
    proposed = upsert(current, groups, published_date)
    rendered = yaml.safe_dump(proposed, allow_unicode=True, sort_keys=False)
    if rendered == baseline:
        print("最近更新清单已涵盖本批次。")
    elif args.write:
        comments = re.match(r"(?:[ \t]*#[^\n]*\n)*", source).group()
        write_manifest(args.output, comments + rendered)
    else:
        print(rendered)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
