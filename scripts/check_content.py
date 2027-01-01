"""Weekly check for every data file in site/.

Validates events, opportunities, organisations and projects against
site/taxonomy.json, lists ended, expired and soon-to-expire listings and, with
--check-links, reports links in the data and pages (including Heal) that could
not be reached. Prints a Markdown report and exits with status 1 if the data is
invalid.
"""

import argparse
import datetime
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))

import check_events  # noqa: E402
from check_events import check_link, ended_events, parse_date  # noqa: E402

SITE = Path(__file__).resolve().parent.parent / "site"
MODES = {"in-person", "remote", "hybrid"}
KINDS = {"Volunteering", "Internship", "Job"}
COMMITMENTS = {"flexible", "weekly", "full-time", "varies"}
MAX_LISTING_DAYS = 366
EXPIRING_DAYS = 30
GUIDE_REVIEW_DAYS = 180
SLUG = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")

LISTED = {"source": "url", "added": "date", "lastChecked": "date", "expires": "date"}
TYPES = {
    "opportunities": {
        "id": "slug", "kind": KINDS, "title": "text", "organisation": "organisation",
        "causes": "causes", "skills": "skills", "mode": MODES, "location": "text",
        "commitment": COMMITMENTS, "commitmentDetail": "text", "requirements": "text",
        "description": "text", "url": "url", **LISTED,
    },
    "organisations": {
        "id": "slug", "name": "text", "causes": "causes", "country": "text",
        "website": "url", "description": "text", **LISTED,
    },
    "projects": {
        "id": "slug", "title": "text", "organisation": "organisation", "causes": "causes",
        "location": "text", "description": "text", "vettedBy": "vetting", "updates": "updates",
        "donateUrl": "url", **LISTED,
    },
}
EVENT_EXTRAS = {"id": "slug", "url": "url", "causes": "causes", "mode": MODES, "organisations": "organisations"}
EVENT_FIELDS = {*check_events.REQUIRED, "end", *EVENT_EXTRAS}
NESTED = {
    "vetting": {"name": "text", "url": "url"},
    "updates": {"period": "text", "text": "text", "url": "url"},
}


def load(site=SITE):
    names = ("taxonomy", "events", *TYPES)
    return {name: json.loads((site / f"{name}.json").read_text(encoding="utf-8")) for name in names}


def is_https(value):
    if not isinstance(value, str) or re.search(r"\s", value):
        return False
    try:
        parts = urlsplit(value)
        _ = parts.port
    except ValueError:
        return False
    return parts.scheme == "https" and "." in (parts.hostname or "") and "@" not in parts.netloc


def check_ids(value, allowed):
    """Return the problem with a list of ids, or None."""
    if not isinstance(value, list) or not value:
        return "must be a list with at least one id"
    unknown = [item for item in value if not isinstance(item, str) or item not in allowed]
    if unknown:
        return f"has unknown ids: {', '.join(map(str, unknown))}"
    if len(set(value)) != len(value):
        return "has duplicate ids"
    return None


def check_field(value, rule, ids):
    """Return the problem with a value, or None."""
    if isinstance(rule, set):
        if not isinstance(value, str) or value not in rule:
            return f"must be one of {', '.join(sorted(rule))}"
    elif rule == "slug":
        if not isinstance(value, str) or not SLUG.fullmatch(value):
            return "must use lowercase letters, numbers and hyphens"
    elif rule == "text":
        if not isinstance(value, str) or not value.strip():
            return "must be text"
    elif rule == "url":
        if not is_https(value):
            return "must be a full https:// address"
    elif rule == "date":
        try:
            parse_date(value)
        except ValueError:
            return "must be a YYYY-MM-DD date"
    elif rule == "organisation":
        if not isinstance(value, str) or value not in ids["organisations"]:
            return "must be the id of an entry in organisations.json"
    elif rule in NESTED:
        nested = value if rule == "updates" else [value]
        if not isinstance(nested, list) or not nested:
            return "must be a list with at least one entry"
        for entry in nested:
            if not isinstance(entry, dict):
                return "must be an object"
            problems = check_fields(entry, NESTED[rule], ids)
            if problems:
                return problems[0]
    else:
        return check_ids(value, ids[rule])
    return None


def check_fields(item, rules, ids):
    errors = []
    for field, rule in rules.items():
        if field not in item:
            errors.append(f"missing {field}")
            continue
        problem = check_field(item[field], rule, ids)
        if problem:
            errors.append(f"{field} {problem}")
    return errors


def entries(data, name):
    """Return the well-formed entries of a data file."""
    content = data.get(name)
    items = content.get(name) if isinstance(content, dict) else None
    return [item for item in items if isinstance(item, dict)] if isinstance(items, list) else []


def validate_taxonomy(taxonomy):
    errors = []
    for group in ("causes", "skills"):
        items = taxonomy.get(group) if isinstance(taxonomy, dict) else None
        if not isinstance(items, list) or not items:
            errors.append(f'taxonomy.json: must have a "{group}" list')
            continue
        seen = set()
        for item in items:
            if isinstance(item, dict):
                problems = check_fields(item, {"id": "slug", "label": "text"}, {})
            else:
                problems = ["must be an object"]
            errors.extend(f"taxonomy.json: {group}: {problem}" for problem in problems)
            if not problems:
                if item["id"] in seen:
                    errors.append(f"taxonomy.json: {group}: duplicate id {item['id']}")
                seen.add(item["id"])
    return errors


def check_dates(item):
    try:
        added, checked, expires = (parse_date(item.get(field)) for field in ("added", "lastChecked", "expires"))
    except ValueError:
        return []
    errors = []
    if checked < added:
        errors.append("lastChecked is before added")
    if expires < checked:
        errors.append("expires is before lastChecked")
    if (expires - checked).days > MAX_LISTING_DAYS:
        errors.append("expires must be within a year of lastChecked")
    return errors


def validate(data):
    errors = validate_taxonomy(data["taxonomy"])
    if errors:
        return errors
    ids = {group: {item["id"] for item in data["taxonomy"][group]} for group in ("causes", "skills")}
    ids["organisations"] = {o["id"] for o in entries(data, "organisations") if isinstance(o.get("id"), str)}

    errors.extend(f"events.json: {error}" for error in check_events.validate(data["events"]))
    for event in entries(data, "events"):
        name = f"events.json: {event.get('id') or 'event'}"
        errors.extend(f"{name}: {problem}" for problem in check_fields(event, EVENT_EXTRAS, ids))
        errors.extend(f"{name}: unknown field {field}" for field in sorted(set(event) - EVENT_FIELDS))

    for kind, rules in TYPES.items():
        content = data[kind]
        if not isinstance(content, dict) or not isinstance(content.get(kind), list):
            errors.append(f'{kind}.json: must be an object with a "{kind}" list')
            continue
        if check_field(content.get("lastReviewed"), "date", ids):
            errors.append(f'{kind}.json: "lastReviewed" must be a YYYY-MM-DD date')
        seen = set()
        for index, item in enumerate(content[kind], start=1):
            if not isinstance(item, dict):
                errors.append(f"{kind}.json: #{index}: must be an object")
                continue
            name = f"{kind}.json: {item.get('id') or f'#{index}'}"
            errors.extend(f"{name}: {problem}" for problem in check_fields(item, rules, ids) + check_dates(item))
            errors.extend(f"{name}: unknown field {field}" for field in sorted(set(item) - set(rules)))
            if isinstance(item.get("id"), str):
                if item["id"] in seen:
                    errors.append(f"{name}: duplicate id")
                seen.add(item["id"])
    return errors


def find_urls(value):
    if isinstance(value, dict):
        value = list(value.values())
    if isinstance(value, list):
        return set().union(*map(find_urls, value))
    return {value} if is_https(value) else set()


class PageLinks(HTMLParser):
    """Collects external links and guide review dates from a page."""

    def __init__(self):
        super().__init__()
        self.links = set()
        self.reviewed = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a" and is_https(attrs.get("href")):
            self.links.add(attrs["href"])
        if attrs.get("data-reviewed"):
            self.reviewed.append((attrs.get("id", tag), parse_date(attrs["data-reviewed"])))


def read_pages(site=SITE):
    pages = {}
    for path in sorted(site.glob("*.html")):
        parser = PageLinks()
        parser.feed(path.read_text(encoding="utf-8"))
        pages[path.name] = parser
    return pages


def collect_links(data, pages):
    """Return {url: where it is used} for every external link."""
    links = {}
    for name in ("events", *TYPES):
        for item in data[name][name]:
            for url in sorted(find_urls(item)):
                links.setdefault(url, f"{name}.json: {item['id']}")
    for name, page in pages.items():
        for url in sorted(page.links):
            links.setdefault(url, name)
    return links


def broken_links(links):
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(check_link, links))
    return [
        f"{where}: {url} ({reason})"
        for (url, where), (ok, reason) in zip(links.items(), results)
        if not ok
    ]


def report(data, today, errors, pages, broken=None):
    lines = [f"# Weekly listings review — {today.isoformat()}", ""]
    for name in ("events", *TYPES):
        content = data.get(name)
        reviewed = content.get("lastReviewed", "unknown") if isinstance(content, dict) else "unknown"
        lines.append(f"- {name.capitalize()} listed: {len(entries(data, name))} (last reviewed {reviewed})")
    lines.append("")

    ended, expired, expiring = [], [], []
    if not errors:
        ended = [f"{event['title']} ({event['id']})" for event in ended_events(data["events"], today)]
        for kind in TYPES:
            for item in data[kind][kind]:
                days = (parse_date(item["expires"]) - today).days
                line = f"{item.get('title') or item['name']} ({kind}.json: {item['id']}, expires {item['expires']})"
                if days < 0:
                    expired.append(line)
                elif days <= EXPIRING_DAYS:
                    expiring.append(line)
    old_guides = [
        f"{page}#{name} (reviewed {date})"
        for page, parser in pages.items()
        for name, date in parser.reviewed
        if (today - date).days > GUIDE_REVIEW_DAYS
    ]
    sections = [
        ("Data errors", errors),
        ("Ended events (remove or update to the next date)", ended),
        ("Expired listings (hidden from the site; re-check or remove)", expired),
        (f"Listings expiring in the next {EXPIRING_DAYS} days (re-check)", expiring),
        (f"Guides not reviewed in the last {GUIDE_REVIEW_DAYS} days", old_guides),
        ("Links that could not be reached", ["Not checked"] if broken is None else broken),
    ]
    for heading, items in sections:
        lines.append(f"## {heading}")
        lines.extend(f"- {item}" for item in items or ["None"])
        lines.append("")
    lines.extend([
        "## To do",
        "- [ ] Add new events, opportunities, organisations and projects (set `added` to today)",
        "- [ ] Remove or update ended events and fix broken links",
        "- [ ] Re-check expiring listings against their source, then update `lastChecked` and `expires`",
        '- [ ] Set `"lastReviewed"` to today in each data file you reviewed',
    ])
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, default=SITE)
    parser.add_argument("--today", type=parse_date, default=datetime.date.today())
    parser.add_argument("--check-links", action="store_true")
    args = parser.parse_args(argv)

    data = load(args.site)
    errors = validate(data)
    pages = read_pages(args.site)
    broken = broken_links(collect_links(data, pages)) if args.check_links and not errors else None
    print(report(data, args.today, errors, pages, broken), end="")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
