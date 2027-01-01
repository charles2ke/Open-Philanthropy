import datetime
import json
import re
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ElementTree
from html.parser import HTMLParser
from pathlib import Path
from unittest import mock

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
    def setUp(self):
        self.data = json.loads((Path(__file__).parent / "content_fixture.json").read_text(encoding="utf-8"))

    def build(self, today=TODAY):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        output = Path(folder.name)
        with mock.patch.object(build_site, "load", return_value=self.data):
            build_site.build(output, today)
        for name in build_site.PAGES:
            (output / f"{name}.json").write_text(json.dumps(self.data[name]), encoding="utf-8")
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
        self.assertEqual(
            [event["name"] for event in events],
            [event["title"] for event in sorted(self.data["events"]["events"], key=lambda event: event["start"])],
        )
        for event in events:
            self.assertEqual(event["@type"], "Event")
            self.assertLessEqual(event["startDate"], event["endDate"])

    def test_structured_data_organizers_preserve_multiple_and_fallback_names(self):
        first = self.data["events"]["events"][0]
        first.update(title="Original multi-organizer event", organizer="Combined display name",
                     organisations=["example-organisation", "expired-organisation"])
        organisation = dict(self.data["organisations"]["organisations"][0],
                            id="expired-organisation", name="Expired Organisation", expires="2026-12-28")
        self.data["organisations"]["organisations"].append(organisation)
        single = dict(first, id="single", title="Original single-organizer event",
                      organizer="Original single name", organisations=["example-organisation"])
        fallback = dict(first, id="fallback", title="Original fallback event",
                        organizer="Original fallback name", organisations=[])
        self.data["events"]["events"].extend([single, fallback])

        block = build_site.Builder(self.data, TODAY).structured_data()
        graph = json.loads(re.search(r">(.*?)</script>", block).group(1))["@graph"]

        self.assertEqual([event["name"] for event in graph], [first["title"], single["title"], fallback["title"]])
        self.assertEqual(graph[0]["organizer"], [
            {"@type": "Organization", "name": "Example Organisation"},
            {"@type": "Organization", "name": "Expired Organisation"},
        ])
        self.assertEqual(graph[1]["organizer"], {"@type": "Organization", "name": "Example Organisation"})
        self.assertEqual(graph[2]["organizer"], {"@type": "Organization", "name": "Original fallback name"})

    def test_event_shows_inactive_organisations_as_text(self):
        event = self.data["events"]["events"][0]
        event["organisations"] = ["example-organisation", "expired-organisation"]
        event["organizer"] = "Example Organisation · Expired Organisation"
        self.data["organisations"]["organisations"].append({
            "id": "expired-organisation",
            "name": "Expired Organisation",
            "causes": ["community"],
            "country": "International",
            "website": "https://expired.example.org/",
            "description": "An expired organisation.",
            "source": "https://expired.example.org/",
            "added": "2026-01-01",
            "lastChecked": "2026-01-01",
            "expires": "2026-12-28",
        })

        html = build_site.Builder(self.data, TODAY).event(event)

        self.assertIn(
            '<a href="./organisations.html#organisation-example-organisation">Example Organisation</a> · '
            "Expired Organisation",
            html,
        )
        self.assertNotIn("#organisation-expired-organisation", html)

    def test_listing_text_is_escaped(self):
        html = build_site.card("x", "<b>", "A & B", [], [build_site.external('https://e.org/?a="', "<i>", '<script>"&')], "https://e.org/", [])
        self.assertIn("<h3>&lt;b&gt;</h3>", html)
        self.assertNotIn("<i>", html)
        self.assertIn("a=&quot;", html)
        self.assertIn('<span class="visually-hidden">: &lt;script&gt;&quot;&amp;</span>', html)

    def test_static_action_and_report_links_name_the_listing(self):
        builder = build_site.Builder(self.data, TODAY)
        for name, render in [
            ("events", builder.event), ("opportunities", builder.opportunity),
            ("organisations", builder.organisation_card), ("projects", builder.project),
        ]:
            item = self.data[name][name][0]
            context = f'<span class="visually-hidden">: {build_site.escape(item.get("title") or item["name"])}</span>'
            self.assertIn(context, render(item))
            if name == "projects":
                self.assertIn("Read the report" + context, render(item))

    def test_static_expiry_waits_for_the_last_local_day(self):
        item = {"start": "2027-01-18"}
        for instant in ("2027-01-19T00:15:00+00:00", "2027-01-19T11:59:59+00:00"):
            today = build_site.expiry_today(datetime.datetime.fromisoformat(instant))
            self.assertEqual(build_site.active([item], today), [item])
        today = build_site.expiry_today(datetime.datetime.fromisoformat("2027-01-19T12:00:00+00:00"))
        self.assertEqual(build_site.active([item], today), [])

    def test_structured_data_locations_follow_attendance_mode(self):
        event = self.data["events"]["events"][0]
        for mode, types in [
            ("hybrid", ["Place", "VirtualLocation"]),
            ("remote", ["VirtualLocation"]), ("in-person", ["Place"]),
        ]:
            event["mode"] = mode
            block = build_site.Builder(self.data, TODAY).structured_data()
            graph = json.loads(re.search(r">(.*?)</script>", block).group(1))["@graph"]
            location = graph[0]["location"]
            self.assertEqual(isinstance(location, list), mode == "hybrid")
            locations = location if isinstance(location, list) else [location]
            self.assertEqual([place["@type"] for place in locations], types)
            for place in locations:
                if place["@type"] == "VirtualLocation":
                    self.assertEqual(place["url"], event["url"])
                else:
                    self.assertEqual(place["address"], event["location"])

    def test_feed_revision_advances_for_same_day_additions_and_expiry(self):
        atom = "{http://www.w3.org/2005/Atom}"
        def revision(hour, today=TODAY):
            updated = datetime.datetime(2026, 12, 29, hour, tzinfo=datetime.timezone.utc)
            root = ElementTree.fromstring(build_site.Builder(self.data, today, updated=updated).feed())
            return root.findtext(f"{atom}updated"), len(root.findall(f"{atom}entry"))

        before, count = revision(1)
        event = dict(self.data["events"]["events"][0], id="another-event")
        self.data["events"]["events"].append(event)
        after, added_count = revision(2)
        self.assertGreater(after, before)
        self.assertEqual(added_count, count + 1)
        expired, expired_count = revision(3, datetime.date(2030, 1, 1))
        self.assertGreater(expired, after)
        self.assertEqual(expired_count, 0)

    def test_empty_lists_build_successfully(self):
        for name in build_site.PAGES:
            self.data[name][name] = []
        output = self.build()
        for page in build_site.PAGES.values():
            self.assertIn(build_site.EMPTY, (output / page).read_text(encoding="utf-8"))
        self.assertNotIn("<entry>", (output / "feed.xml").read_text(encoding="utf-8"))

    def test_missing_marker_stops_the_build(self):
        with self.assertRaises(ValueError):
            build_site.fill("<p></p>", "events", "")


if __name__ == "__main__":
    unittest.main()
