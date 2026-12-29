import datetime
import json
import re
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ElementTree
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build_site

TODAY = datetime.date(2026, 12, 29)


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids = []
        self.links = []
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids.append(attrs["id"])
        self.links.extend(attrs[name] for name in ("href", "src") if attrs.get(name))


class BuildSiteTests(unittest.TestCase):
    def build(self, today=TODAY):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        output = Path(folder.name)
        build_site.build(output, today)
        return output

    def test_listings_are_readable_without_javascript(self):
        output = self.build()
        for name, page in build_site.PAGES.items():
            html = (output / page).read_text(encoding="utf-8")
            count = len(json.loads((output / f"{name}.json").read_text(encoding="utf-8"))[name])
            self.assertEqual(html.count('<article class="event-card"'), count, page)
            self.assertNotIn("<!-- build:", html)

    def test_internal_links_and_anchors_exist(self):
        output = self.build()
        pages = {path.name: Page(path) for path in output.glob("*.html")}
        for name, page in pages.items():
            self.assertEqual(len(page.ids), len(set(page.ids)), f"duplicate ids in {name}")
            for link in page.links:
                if link.startswith("https://"):
                    continue
                target, _, anchor = link.partition("#")
                target = target.split("?")[0].removeprefix("./") or name
                self.assertTrue((output / target).is_file(), f"{name}: {link}")
                if anchor:
                    self.assertIn(anchor, pages[target].ids, f"{name}: {link}")

    def test_expired_listings_are_left_out(self):
        output = self.build(datetime.date(2030, 1, 1))
        for page in build_site.PAGES.values():
            self.assertNotIn("event-card", (output / page).read_text(encoding="utf-8"))
        self.assertNotIn("<entry>", (output / "feed.xml").read_text(encoding="utf-8"))

    def test_feed_and_sitemap_are_well_formed(self):
        output = self.build()
        atom = "{http://www.w3.org/2005/Atom}"
        entries = ElementTree.parse(output / "feed.xml").getroot().findall(f"{atom}entry")
        dates = [entry.findtext(f"{atom}updated") for entry in entries]
        self.assertTrue(dates)
        self.assertEqual(dates, sorted(dates, reverse=True))
        sitemap = ElementTree.parse(output / "sitemap.xml").getroot()
        self.assertEqual(len(sitemap), len(list(output.glob("*.html"))))

    def test_events_have_structured_data(self):
        html = (self.build() / "index.html").read_text(encoding="utf-8")
        block = re.search(r'<script type="application/ld\+json">(.*?)</script>', html).group(1)
        events = json.loads(block)["@graph"]
        self.assertTrue(events)
        for event in events:
            self.assertEqual(event["@type"], "Event")
            self.assertLessEqual(event["startDate"], event["endDate"])

    def test_listing_text_is_escaped(self):
        html = build_site.card("x", "<b>", "A & B", [], [build_site.external('https://e.org/?a="', "<i>")], "https://e.org/", [])
        self.assertIn("<h3>&lt;b&gt;</h3>", html)
        self.assertNotIn("<i>", html)
        self.assertIn("a=&quot;", html)

    def test_missing_marker_stops_the_build(self):
        with self.assertRaises(ValueError):
            build_site.fill("<p></p>", "events", "")


if __name__ == "__main__":
    unittest.main()
