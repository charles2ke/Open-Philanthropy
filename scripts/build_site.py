"""Builds the published website in _site/ from site/.

Copies site/ and fills the "build:" markers in its pages with plain HTML
listings, so they can be read without JavaScript. Also adds schema.org data for
events, an Atom feed of new listings and a sitemap. Ended and expired listings
are left out, so the site is rebuilt every day. Stops if the data is invalid.
"""

import argparse
import datetime
import json
import re
import shutil
import sys
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))

from check_content import SITE, load, validate  # noqa: E402
from check_events import parse_date  # noqa: E402

BASE_URL = "https://charles2ke.github.io/Open-Philanthropy/"
FEED_LIMIT = 50
EXPIRY_ZONE = datetime.timezone(datetime.timedelta(hours=-12))
MODES = {"in-person": "In person", "remote": "Remote", "hybrid": "In person or online"}
ATTENDANCE = {
    "in-person": "OfflineEventAttendanceMode",
    "remote": "OnlineEventAttendanceMode",
    "hybrid": "MixedEventAttendanceMode",
}
GROUPS = [
    ("Volunteering", "volunteering", "Volunteering roles"),
    ("Internship", "internships", "Internships"),
    ("Job", "jobs", "Jobs"),
]
PAGES = {
    "events": "index.html",
    "opportunities": "opportunities.html",
    "organisations": "organisations.html",
    "projects": "projects.html",
}
EMPTY = '<p class="events-empty">Nothing is listed right now. Check back next week.</p>'


def format_date(value):
    date = parse_date(value)
    return f"{date.day} {date:%b %Y}"


def last_day(item):
    return item.get("expires") or item.get("end") or item["start"]


def active(items, today):
    return [item for item in items if parse_date(last_day(item)) >= today]


def expiry_today(now=None):
    """Keep static listings until their last day has ended in every timezone."""
    now = now or datetime.datetime.now(datetime.timezone.utc)
    return now.astimezone(EXPIRY_ZONE).date()


def external(url, label, context=None):
    context_html = f'<span class="visually-hidden">: {escape(context)}</span>' if context else ""
    return (
        f'<a class="text-link" href="{escape(url)}" rel="external noopener">{escape(label)}{context_html} '
        '<span class="external-note">(external site)</span></a>'
    )


def paragraph(css, content):
    return f'<p class="{css}">{content}</p>'


def fact(label, text):
    return paragraph("listing-fact", f"<strong>{escape(label)}:</strong> {escape(text)}")


def card(listing_id, title, category, body, links, source, dates):
    return "\n".join([
        f'<article class="event-card" id="{escape(listing_id)}">',
        paragraph("event-badges", f'<span class="event-category">{escape(category)}</span>'),
        f"<h3>{escape(title)}</h3>",
        *body,
        paragraph("event-actions", " ".join(links)),
        paragraph(
            "listing-provenance",
            f"Source: {external(source, urlsplit(source).hostname.removeprefix('www.'))} · {' · '.join(dates)}",
        ),
        "</article>",
    ])


def listing_dates(item):
    return [
        f"Added {format_date(item['added'])}",
        f"Last checked {format_date(item['lastChecked'])}",
        f"Listed until {format_date(item['expires'])}",
    ]


class Builder:
    def __init__(self, data, today, updated=None):
        self.data = data
        self.updated = updated or datetime.datetime.now(datetime.timezone.utc)
        self.items = {name: active(data[name][name], today) for name in PAGES}
        self.items["events"].sort(key=lambda event: event["start"])
        self.names = {o["id"]: o["name"] for o in data["organisations"]["organisations"]}
        self.listed = {o["id"] for o in self.items["organisations"]}
        self.labels = {
            group: {entry["id"]: entry["label"] for entry in data["taxonomy"][group]} for group in ("causes", "skills")
        }

    def label(self, group, ids):
        return ", ".join(self.labels[group][item] for item in ids)

    def organisation(self, item):
        name = escape(self.names[item])
        return f'<a href="./organisations.html#organisation-{item}">{name}</a>' if item in self.listed else name

    def event(self, item):
        end = item.get("end") or item["start"]
        when = format_date(item["start"]) + (f" – {format_date(end)}" if end != item["start"] else "")
        organisers = " · ".join(self.organisation(o) for o in item["organisations"]) or escape(item["organizer"])
        reviewed = max(self.data["events"]["lastReviewed"], item["added"])
        return card(
            f"event-{item['id']}", item["title"], item["category"],
            [
                f'<time class="event-date" datetime="{item["start"]}">{when}</time>',
                paragraph("event-meta", f"{escape(item['location'])} · {MODES[item['mode']]} · {organisers}"),
                paragraph("event-description", escape(item["description"])),
            ],
            [external(item["url"], "Learn more", item["title"])], item["url"],
            [f"Added {format_date(item['added'])}", f"Last checked {format_date(reviewed)}", f"Ends {format_date(end)}"],
        )

    def opportunity(self, item):
        place = f"{MODES[item['mode']]} · {escape(item['location'])}"
        return card(
            f"opportunity-{item['id']}", item["title"], item["kind"],
            [
                paragraph("event-meta", f"{self.organisation(item['organisation'])} · {place}"),
                paragraph("event-description", escape(item["description"])),
                fact("Skills", self.label("skills", item["skills"])),
                fact("Time", item["commitmentDetail"]),
                fact("Requirements", item["requirements"]),
            ],
            [external(item["url"], "Apply or learn more", item["title"])], item["source"], listing_dates(item),
        )

    def organisation_card(self, item):
        return card(
            f"organisation-{item['id']}", item["name"], self.label("causes", item["causes"]),
            [paragraph("event-meta", escape(item["country"])), paragraph("event-description", escape(item["description"]))],
            [external(item["website"], "Visit website", item["name"])], item["source"], listing_dates(item),
        )

    def project(self, item):
        vetting = item["vettedBy"]
        return card(
            f"project-{item['id']}", item["title"], self.label("causes", item["causes"]),
            [
                paragraph("event-meta", f"{self.organisation(item['organisation'])} · {escape(item['location'])}"),
                paragraph("event-description", escape(item["description"])),
                paragraph("listing-fact", f"Vetted by {external(vetting['url'], vetting['name'])}"),
                *(
                    paragraph(
                        "listing-fact",
                        f"<strong>Reported impact ({escape(update['period'])}):</strong> {escape(update['text'])} "
                        + external(update["url"], "Read the report", item["title"]),
                    )
                    for update in item["updates"]
                ),
            ],
            [external(item["donateUrl"], "Donate", item["title"])], item["source"], listing_dates(item),
        )

    def listings(self, name):
        items = self.items[name]
        if not items:
            return EMPTY
        if name != "opportunities":
            render = {"events": self.event, "organisations": self.organisation_card, "projects": self.project}[name]
            return "\n".join(map(render, items))
        sections = []
        for kind, group, heading in GROUPS:
            members = [self.opportunity(item) for item in items if item["kind"] == kind]
            if members:
                sections.append("\n".join([
                    f'<section class="listing-group" id="{group}" aria-labelledby="{group}-title">',
                    f'<h2 id="{group}-title">{heading}</h2>',
                    '<div class="events-grid">', *members, "</div>", "</section>",
                ]))
        return "\n".join(sections)

    def structured_data(self):
        graph = []
        for item in self.items["events"]:
            virtual = {"@type": "VirtualLocation", "url": item["url"]}
            physical = {"@type": "Place", "name": item["location"], "address": item["location"]}
            if item["mode"] == "remote":
                location = virtual
            elif item["mode"] == "hybrid":
                location = [physical, virtual]
            else:
                location = physical
            names = [self.names[organisation] for organisation in item["organisations"]] or [item["organizer"]]
            organizers = [{"@type": "Organization", "name": name} for name in names]
            graph.append({
                "@type": "Event",
                "name": item["title"],
                "startDate": item["start"],
                "endDate": item.get("end") or item["start"],
                "eventAttendanceMode": f"https://schema.org/{ATTENDANCE[item['mode']]}",
                "location": location,
                "description": item["description"],
                "organizer": organizers[0] if len(organizers) == 1 else organizers,
                "url": item["url"],
            })
        content = json.dumps({"@context": "https://schema.org", "@graph": graph}, ensure_ascii=False)
        return f'<script type="application/ld+json">{content.replace("<", chr(92) + "u003c")}</script>'

    def feed(self):
        singular = {"events": "event", "opportunities": "opportunity", "organisations": "organisation", "projects": "project"}
        entries = [
            (item["added"], f"{singular[name]}-{item['id']}", PAGES[name], item)
            for name in PAGES
            for item in self.items[name]
        ]
        entries.sort(key=lambda entry: entry[0], reverse=True)
        updated = self.updated.astimezone(datetime.timezone.utc).isoformat().replace("+00:00", "Z")
        lines = [
            '<?xml version="1.0" encoding="utf-8"?>',
            '<feed xmlns="http://www.w3.org/2005/Atom">',
            "<title>New listings on Open Philanthropy</title>",
            f"<id>{BASE_URL}</id>",
            f'<link href="{BASE_URL}"/>',
            f'<link rel="self" type="application/atom+xml" href="{BASE_URL}feed.xml"/>',
            f"<updated>{updated}</updated>",
            "<author><name>Open Philanthropy</name></author>",
        ]
        for added, listing_id, page, item in entries[:FEED_LIMIT]:
            lines.extend([
                "<entry>",
                f"<title>{escape(item.get('title') or item['name'])}</title>",
                f"<id>tag:charles2ke.github.io,2026:{listing_id}</id>",
                f'<link href="{BASE_URL}{page}#{listing_id}"/>',
                f"<updated>{added}T00:00:00Z</updated>",
                f"<summary>{escape(item['description'])}</summary>",
                "</entry>",
            ])
        return "\n".join([*lines, "</feed>"]) + "\n"


def fill(page, name, content):
    """Replace what is between a page's build markers."""
    pattern = re.compile(rf"<!-- build:{name} -->.*?<!-- /build:{name} -->", re.DOTALL)
    filled, count = pattern.subn(lambda _: content, page)
    if count != 1:
        raise ValueError(f"expected one build:{name} marker, found {count}")
    return filled


def sitemap(pages):
    urls = [BASE_URL + ("" if page == "index.html" else page) for page in pages]
    return "\n".join([
        '<?xml version="1.0" encoding="utf-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        *(f"<url><loc>{url}</loc></url>" for url in urls),
        "</urlset>",
    ]) + "\n"


def build(output, today, site=SITE):
    data = load(site)
    errors = validate(data)
    if errors:
        raise ValueError("\n".join(errors))
    builder = Builder(data, today)
    shutil.copytree(site, output, dirs_exist_ok=True)
    for name, page in PAGES.items():
        path = output / page
        content = fill(path.read_text(encoding="utf-8"), name, builder.listings(name))
        if name == "events":
            content = content.replace("</head>", f"{builder.structured_data()}\n  </head>", 1)
        path.write_text(content, encoding="utf-8")
    (output / "feed.xml").write_text(builder.feed(), encoding="utf-8")
    pages = sorted(path.name for path in site.glob("*.html"))
    (output / "sitemap.xml").write_text(sitemap(pages), encoding="utf-8")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=SITE.parent / "_site")
    parser.add_argument("--today", type=parse_date, default=expiry_today())
    args = parser.parse_args(argv)
    try:
        build(args.output, args.today)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    print(f"Built {args.output}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
