# Open Philanthropy

[![Sponsor](https://img.shields.io/badge/Sponsor-charles2ke-ea4aaa?logo=githubsponsors)](https://github.com/sponsors/charles2ke)

An introduction to nonprofit and NGO work, philanthropy, and volunteering
programmes around the world.

## Website

The static website is in [`site/`](site/). To preview it locally, run:

```sh
python3 -m http.server 8000 --directory site
```

Then open <http://localhost:8000>. The published site is built from it, with
listings that work without JavaScript, a feed and a sitemap. To preview that:

```sh
python3 scripts/build_site.py
python3 -m http.server 8000 --directory _site
```

| Page | Content |
|---|---|
| `index.html` | Introduction, events and links to Heal |
| `opportunities.html` | Volunteering roles, internships and jobs |
| `organisations.html` | Organisation directory |
| `projects.html` | Vetted projects, linking out to donate |
| `guides.html` | Starter guides with sources |
| `safety.html` | How listings are checked, scam warnings and reporting |

The site has no accounts, tracking or donation processing.

## Heal

Open Philanthropy is connected with [Heal](https://github.com/charles2ke/Heal),
a private, offline-ready companion for small, everyday acts of good. The
website's **Heal** section links to each of Heal's feature sets:

| Feature set | Link |
|---|---|
| For you | <https://charles2ke.github.io/Heal/you.html> |
| For each other | <https://charles2ke.github.io/Heal/together.html> |
| For everyone | <https://charles2ke.github.io/Heal/world.html> |
| Your impact | <https://charles2ke.github.io/Heal/impact.html> |

If Heal's pages are renamed or moved, update the links in
[`site/index.html`](site/index.html), [`site/guides.html`](site/guides.html)
and this table. Heal keeps a visitor's impact in their browser, so this site
links to it and doesn't read or show it.

## Listings

Events, opportunities, organisations and projects are stored as JSON in
[`site/`](site/). [`site/listings.js`](site/listings.js) holds the shared
filters, bookmarks and labels, [`site/events.js`](site/events.js) shows events
and [`site/directory.js`](site/directory.js) shows the other lists. They:

- filter by words, cause, location and more, and keep the filters in the web
  address so a view can be shared,
- hide ended events and expired listings,
- mark listings added in the last 7 days with a **New** badge,
- show each listing's source, the dates it was added and last checked, and when
  it ends or expires,
- save bookmarks in the visitor's browser only.

JavaScript hides listings after their final day in the visitor's local timezone.
The daily static build waits until that day has ended everywhere (UTC−12), so
no-JavaScript listings may remain a little longer but never disappear early.

Events starting in the next 14 days (or happening now) also trigger an alert,
and each event has an **Add reminder** calendar file (`.ics`) with a reminder
one day before.

To add a listing, see [CONTRIBUTING.md](CONTRIBUTING.md).

### Weekly check

The [`check-events.yml`](.github/workflows/check-events.yml) workflow runs every
Monday and on pull requests. It validates the data, lists ended, expired and
expiring listings, guides that need a review and unreachable links (including
links to Heal), and on Mondays opens a **Weekly listings review** issue. Broken
links are reported but don't fail the check, because some websites block
automated requests. To run the checks locally:

```sh
python3 -m unittest discover -s scripts
node --test scripts/test_events.js scripts/test_listings.js
python3 scripts/check_content.py --check-links
```

### New listings by feed or email

The published site has an Atom feed at
<https://charles2ke.github.io/Open-Philanthropy/feed.xml>. The site doesn't
collect email addresses. To get new listings by email, use any feed-to-email
service.

The feed's revision timestamp is the UTC build time, so same-day additions and
expiry removals advance it independently of individual listings' added dates.

### Translations

Labels written by the shared scripts are in `STRINGS` in
[`site/listings.js`](site/listings.js) and follow the page's `<html lang>`.
No translations exist yet. Some labels in `events.js`, `directory.js` and
`build_site.py`, and the pages themselves, would also need translating.

## Publishing

The website is automatically deployed to GitHub Pages when changes are pushed
to `main`, including when a pull request is merged. It is also rebuilt every day
so ended and expired listings are removed. The workflow is
[`deploy-pages.yml`](.github/workflows/deploy-pages.yml).

To enable deployment for a repository, set **Settings → Pages → Build and
deployment → Source** to **GitHub Actions**. The published site is available at
<https://charles2ke.github.io/Open-Philanthropy/>.
