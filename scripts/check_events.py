"""Weekly check for site/events.json.

Validates the events data, lists events that have ended (so they can be
removed or updated to their next date) and, with --check-links, reports event
links that could not be reached. Prints a Markdown report and exits with
status 1 if the data is invalid.
"""

import argparse
import datetime
import http.client
import json
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

EVENTS_FILE = Path(__file__).resolve().parent.parent / "site" / "events.json"
CATEGORIES = {"Nonprofit", "Philanthropy", "Volunteering"}
REQUIRED = ("id", "title", "category", "start", "location", "organizer", "description", "url", "added")


def parse_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError(f"expected a YYYY-MM-DD date, got {value!r}")
    return datetime.date.fromisoformat(value)


def validate(data):
    if not isinstance(data, dict) or not isinstance(data.get("events"), list):
        return ['events.json must be an object with an "events" list']

    errors = []
    try:
        parse_date(data.get("lastReviewed", ""))
    except (TypeError, ValueError):
        errors.append('"lastReviewed" must be a YYYY-MM-DD date')

    seen = set()
    for index, event in enumerate(data["events"]):
        if not isinstance(event, dict):
            errors.append(f"event #{index + 1}: must be an object")
            continue
        name = event.get("id") or f"event #{index + 1}"
        for field in REQUIRED:
            if not isinstance(event.get(field), str) or not event[field].strip():
                errors.append(f"{name}: missing {field}")
        if isinstance(event.get("id"), str):
            if event["id"] in seen:
                errors.append(f"{name}: duplicate id")
            seen.add(event["id"])
        if isinstance(event.get("category"), str) and event["category"] and event["category"] not in CATEGORIES:
            errors.append(f"{name}: category must be one of {', '.join(sorted(CATEGORIES))}")
        if isinstance(event.get("url"), str) and not event["url"].startswith("https://"):
            errors.append(f"{name}: url must start with https://")
        dates = {}
        for field in ("start", "end", "added"):
            if field in event:
                try:
                    dates[field] = parse_date(event[field])
                except (TypeError, ValueError):
                    errors.append(f"{name}: {field} must be a YYYY-MM-DD date")
        if "start" in dates and "end" in dates and dates["end"] < dates["start"]:
            errors.append(f"{name}: end is before start")
    return errors


def ended_events(data, today):
    return [
        event
        for event in data["events"]
        if parse_date(event.get("end") or event["start"]) < today
    ]


def check_link(url, timeout=15):
    try:
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Open Philanthropy events check)"})
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status < 400, str(response.status)
    except urllib.error.HTTPError as error:
        return False, str(error.code)
    except (urllib.error.URLError, OSError, UnicodeError, http.client.HTTPException) as error:
        return False, str(getattr(error, "reason", error))


def report(data, today, errors, ended, broken):
    events = data.get("events", []) if isinstance(data, dict) else []
    if not isinstance(events, list):
        events = []
    reviewed = data.get("lastReviewed", "unknown") if isinstance(data, dict) else "unknown"
    lines = [
        f"# Weekly events review — {today.isoformat()}",
        "",
        f"- Events listed: {len(events)}",
        f"- Last reviewed: {reviewed}",
        "",
    ]
    sections = [
        ("Data errors", errors),
        ("Ended events (remove or update to the next date)", [f"{e['title']} ({e['id']})" for e in ended]),
        ("Links that could not be reached", [f"{title}: {url} ({reason})" for title, url, reason in broken]),
    ]
    for heading, items in sections:
        lines.append(f"## {heading}")
        lines.extend(f"- {item}" for item in items or ["None"])
        lines.append("")
    lines.extend([
        "## To do",
        "- [ ] Add new nonprofit, philanthropy and volunteering events from around the world (set `added` to today)",
        "- [ ] Remove or update ended events and fix broken links",
        '- [ ] Set `"lastReviewed"` in `site/events.json` to today',
    ])
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", type=Path, default=EVENTS_FILE)
    parser.add_argument("--today", type=parse_date, default=datetime.date.today())
    parser.add_argument("--check-links", action="store_true")
    args = parser.parse_args(argv)

    data = json.loads(args.file.read_text(encoding="utf-8"))
    errors = validate(data)
    ended = [] if errors else ended_events(data, args.today)
    broken = []
    if args.check_links and not errors:
        for event in data["events"]:
            ok, reason = check_link(event["url"])
            if not ok:
                broken.append((event["title"], event["url"], reason))

    print(report(data, args.today, errors, ended, broken), end="")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
