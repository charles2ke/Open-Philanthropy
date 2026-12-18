import datetime
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_events  # noqa: E402


def make_event(**overrides):
    event = {
        "id": "example-2027",
        "title": "Example Day",
        "category": "Volunteering",
        "start": "2027-01-10",
        "location": "Worldwide",
        "organizer": "Example",
        "description": "An example event.",
        "url": "https://example.org/",
        "added": "2026-12-18",
    }
    event.update(overrides)
    return event


class ValidateTests(unittest.TestCase):
    def test_site_events_file_is_valid(self):
        data = json.loads(check_events.EVENTS_FILE.read_text(encoding="utf-8"))
        self.assertEqual(check_events.validate(data), [])

    def test_valid_data(self):
        data = {"lastReviewed": "2026-12-18", "events": [make_event()]}
        self.assertEqual(check_events.validate(data), [])

    def test_reports_problems(self):
        data = {
            "lastReviewed": "soon",
            "events": [
                make_event(),
                make_event(category="Sports", url="http://example.org/"),
                make_event(id="range", start="2027-02-10", end="2027-02-01"),
                make_event(id="no-title", title=""),
            ],
        }
        errors = check_events.validate(data)
        self.assertIn('"lastReviewed" must be a YYYY-MM-DD date', errors)
        self.assertIn("example-2027: duplicate id", errors)
        self.assertIn("example-2027: url must start with https://", errors)
        self.assertTrue(any("category must be one of" in error for error in errors))
        self.assertIn("range: end is before start", errors)
        self.assertIn("no-title: missing title", errors)

    def test_rejects_dates_the_site_cannot_read(self):
        data = {
            "lastReviewed": "20261218",
            "events": [make_event(start="20270110", end="2027-W02-1", added="2026-12-18T00:00")],
        }
        errors = check_events.validate(data)
        self.assertIn('"lastReviewed" must be a YYYY-MM-DD date', errors)
        self.assertIn("example-2027: start must be a YYYY-MM-DD date", errors)
        self.assertIn("example-2027: end must be a YYYY-MM-DD date", errors)
        self.assertIn("example-2027: added must be a YYYY-MM-DD date", errors)

    def test_rejects_non_string_ids_and_categories(self):
        for value in ([], ["Volunteering"], {}, None, 42):
            with self.subTest(value=value):
                data = {"lastReviewed": "2026-12-18", "events": [make_event(id=value, category=value)]}
                errors = check_events.validate(data)
                self.assertTrue(any("missing id" in error for error in errors))
                self.assertTrue(any("missing category" in error for error in errors))

    def test_report_handles_non_list_events(self):
        for value in (None, {}, "not a list", 42):
            with self.subTest(value=value):
                data = {"events": value}
                errors = check_events.validate(data)
                result = check_events.report(data, datetime.date(2026, 12, 18), errors, [], [])
                self.assertIn("- Events listed: 0", result)
                self.assertIn('events.json must be an object with an "events" list', result)

    def test_ended_events_uses_end_date(self):
        data = {
            "events": [
                make_event(id="past", start="2026-12-01"),
                make_event(id="ongoing", start="2026-12-01", end="2026-12-31"),
                make_event(id="future", start="2027-01-10"),
            ]
        }
        ended = check_events.ended_events(data, datetime.date(2026, 12, 18))
        self.assertEqual([event["id"] for event in ended], ["past"])


if __name__ == "__main__":
    unittest.main()
