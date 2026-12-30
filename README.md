# Open Philanthropy

[![Sponsor](https://img.shields.io/badge/Sponsor-charles2ke-ea4aaa?logo=githubsponsors)](https://github.com/sponsors/charles2ke)

An introduction to nonprofit and NGO work, philanthropy, and volunteering
programmes around the world.

## Website

The static website is in [`site/`](site/). To preview it locally, run:

```sh
python3 -m http.server 8000 --directory site
```

Then open <http://localhost:8000>.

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
[`site/index.html`](site/index.html) and this table.

## Events

The website's **Events** section lists nonprofit, philanthropy and volunteering
events from around the world. Events are stored in
[`site/events.json`](site/events.json) and rendered by
[`site/events.js`](site/events.js), which:

- hides events that have ended,
- highlights events added in the last 7 days with a **New** badge,
- alerts visitors to events starting in the next 14 days (or happening now),
- offers an **Add reminder** calendar file (`.ics`) with a reminder one day before.

Each event needs `id`, `title`, `category` (`Nonprofit`, `Philanthropy` or
`Volunteering`), `start` (and optionally `end`), `location`, `organizer`,
`description`, an `https://` `url`, and `added` — the `YYYY-MM-DD` date the
event was added.

The [`check-events.yml`](.github/workflows/check-events.yml) workflow runs every
Monday. It validates the data, lists ended events and unreachable links, and
opens a **Weekly events review** issue. To review, add new events, remove or
update ended ones, and set `lastReviewed` to today. To run the check locally:

```sh
python3 -m unittest discover -s scripts
python3 scripts/check_events.py --check-links
```

## Publishing

The website is automatically deployed to GitHub Pages when changes are pushed
to `main`, including when a pull request is merged. The workflow is
[`deploy-pages.yml`](.github/workflows/deploy-pages.yml).

To enable deployment for a repository, set **Settings → Pages → Build and
deployment → Source** to **GitHub Actions**. The published site is available at
<https://charles2ke.github.io/Open-Philanthropy/>.
