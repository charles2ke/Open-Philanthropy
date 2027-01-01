import copy
import datetime
import http.client
import json
import re
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_content

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = Path(__file__).resolve().parent / "content_fixture.json"
FORMS = ROOT / ".github" / "ISSUE_TEMPLATE"
TODAY = datetime.date(2026, 12, 29)


class CheckContentTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(FIXTURE.read_text(encoding="utf-8"))

    def assert_error(self, text):
        errors = check_content.validate(self.data)
        self.assertTrue(any(text in error for error in errors), errors)

    def test_published_data_is_valid(self):
        self.assertEqual(check_content.validate(check_content.load()), [])

    def test_fixture_is_valid_with_empty_listings(self):
        self.assertEqual(check_content.validate(self.data), [])
        for kind in ("events", *check_content.TYPES):
            self.data[kind][kind] = []
        self.assertEqual(check_content.validate(self.data), [])

    def test_required_and_unknown_fields(self):
        item = self.data["opportunities"]["opportunities"][0]
        del item["source"]
        item["sauce"] = "x"
        self.assert_error("missing source")
        self.assert_error("unknown field sauce")

    def test_urls_must_be_https(self):
        project = self.data["projects"]["projects"][0]
        for url in (
            "http://example.org", "javascript:alert(1)", "https://user@example.org",
            "https://a b.org", "https://example.org:invalid", "https://example.org:65536", 5,
        ):
            project["donateUrl"] = url
            self.assert_error("donateUrl must be a full https:// address")

    def test_https_accepts_uppercase_scheme_and_valid_port(self):
        project = self.data["projects"]["projects"][0]
        for url in ("HTTPS://example.org", "https://example.org:8443/path"):
            project["donateUrl"] = url
            self.assertEqual(check_content.validate(self.data), [])

    def test_nested_urls_are_checked(self):
        self.data["projects"]["projects"][0]["updates"][0]["url"] = "http://example.org"
        self.assert_error("updates url must be")

    def test_references_must_exist(self):
        self.data["opportunities"]["opportunities"][0]["organisation"] = "nobody"
        self.data["events"]["events"][0]["organisations"] = ["nobody"]
        self.data["projects"]["projects"][0]["causes"] = ["nothing"]
        self.assert_error("organisation must be the id")
        self.assert_error("organisations has unknown ids: nobody")
        self.assert_error("causes has unknown ids: nothing")

    def test_expiry_dates(self):
        item = self.data["organisations"]["organisations"][0]
        item["expires"] = "2026-01-01"
        self.assert_error("expires is before lastChecked")
        item["expires"] = "2029-01-01"
        self.assert_error("expires must be within a year")
        item["expires"] = "soon"
        self.assert_error("expires must be a YYYY-MM-DD date")

    def test_duplicate_ids(self):
        items = self.data["organisations"]["organisations"]
        items.append(copy.deepcopy(items[0]))
        self.assert_error("duplicate id")

    def test_report_lists_expired_and_expiring_listings(self):
        items = self.data["opportunities"]["opportunities"]
        expires = check_content.parse_date(items[0]["expires"])
        soon = check_content.report(self.data, expires, [], {})
        self.assertIn(items[0]["id"], soon.split("## Listings expiring")[1])
        late = check_content.report(self.data, expires + datetime.timedelta(days=1), [], {})
        self.assertIn(items[0]["id"], late.split("## Expired listings")[1].split("## Listings expiring")[0])

    def test_link_check_covers_listings_and_heal(self):
        links = check_content.collect_links(self.data, check_content.read_pages())
        self.assertIn(self.data["projects"]["projects"][0]["donateUrl"], links)
        for page in ("", "you.html", "together.html", "world.html", "impact.html"):
            self.assertIn(f"https://charles2ke.github.io/Heal/{page}", links)

    def test_broken_links_are_reported(self):
        with mock.patch.object(check_content, "check_link", return_value=(False, "HTTP 404")):
            self.assertEqual(
                check_content.broken_links({"https://example.org/": "guides.html"}),
                ["guides.html: https://example.org/ (HTTP 404)"],
            )

    def test_unicode_url_does_not_abort_multi_link_report(self):
        class Response:
            status = 200

            def __enter__(self):
                return self

            def __exit__(self, *_):
                pass

        def open_url(request, timeout):
            if "café" in request.full_url:
                raise UnicodeEncodeError("ascii", "é", 0, 1, "ordinal not in range")
            return Response()

        links = {
            "https://example.org/café": "opportunities.json: example",
            "https://example.net/": "organisations.json: example",
        }
        self.data["projects"]["projects"][0]["donateUrl"] = "https://example.org/café"
        self.assertEqual(check_content.validate(self.data), [])
        with mock.patch.object(check_content.check_events.urllib.request, "urlopen", side_effect=open_url):
            broken = check_content.broken_links(links)

        self.assertEqual(len(broken), 1)
        self.assertIn("opportunities.json: example: https://example.org/café", broken[0])
        self.assertIn("ordinal not in range", broken[0])
        report = check_content.report(self.data, TODAY, [], {}, broken)
        self.assertIn("Links that could not be reached", report)
        self.assertIn("https://example.org/café", report)
        self.assertIn("ordinal not in range", report)
        self.assertNotIn("https://example.net/", report)

    def test_http_exception_does_not_abort_multi_link_report(self):
        class Response:
            status = 200

            def __enter__(self):
                return self

            def __exit__(self, *_):
                pass

        def open_url(request, timeout):
            if request.full_url == "https://bad.example.org/":
                raise http.client.BadStatusLine("invalid response")
            return Response()

        links = {
            "https://bad.example.org/": "events.json: original-event",
            "https://good.example.org/": "organisations.json: example",
        }
        with mock.patch.object(check_content.check_events.urllib.request, "urlopen", side_effect=open_url) as urlopen:
            broken = check_content.broken_links(links)

        self.assertEqual({call.args[0].full_url for call in urlopen.call_args_list}, set(links))
        self.assertEqual(broken, ["events.json: original-event: https://bad.example.org/ (invalid response)"])
        report = check_content.report(self.data, TODAY, [], {}, broken)
        self.assertIn(broken[0], report)
        self.assertNotIn("https://good.example.org/", report)

    def test_pages_use_known_taxonomy_skills(self):
        taxonomy = check_content.load()["taxonomy"]
        known = {skill["id"] for skill in taxonomy["skills"]}
        html = "".join(path.read_text(encoding="utf-8") for path in check_content.SITE.glob("*.html"))
        prompts = set(re.findall(r"\?skill=([\w-]+)", html))
        self.assertTrue(prompts)
        self.assertLessEqual(prompts, known)

    def test_forms_offer_every_cause_and_skill(self):
        taxonomy = check_content.load()["taxonomy"]
        causes = [entry["label"] for entry in taxonomy["causes"]]
        skills = [entry["label"] for entry in taxonomy["skills"]]
        for name, labels in {
            "event.yml": causes, "organisation.yml": causes, "project.yml": causes, "opportunity.yml": causes + skills,
        }.items():
            form = (FORMS / name).read_text(encoding="utf-8")
            for label in labels:
                self.assertIn(f"- {label}\n", form, name)


if __name__ == "__main__":
    unittest.main()
