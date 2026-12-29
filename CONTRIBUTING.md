# Contributing

## Suggest a listing

The easiest way is to [open an issue](https://github.com/charles2ke/Open-Philanthropy/issues/new/choose)
and fill in the form. You don't need to know how the data files work.

To add it yourself, edit the right file, run the checks below and open a pull
request.

## Data files

| File | Lists |
|---|---|
| [`site/events.json`](site/events.json) | Dated events |
| [`site/opportunities.json`](site/opportunities.json) | Volunteering roles, internships and jobs |
| [`site/organisations.json`](site/organisations.json) | Organisations named by the other files |
| [`site/projects.json`](site/projects.json) | Projects vetted by an independent evaluator |
| [`site/taxonomy.json`](site/taxonomy.json) | The causes and skills listings can use |

Copy a listing that is already there and change it. All dates are
`YYYY-MM-DD`, all links start with `https://`, and every `id` uses lowercase
letters, numbers and hyphens.

Opportunities, organisations and projects all need:

- `source`: the official page that confirms the details
- `added`: the day it was first listed. It drives the **New** badge and the feed
- `lastChecked`: the day someone last compared it with its source
- `expires`: when it is hidden, at most a year after `lastChecked`. Use the
  closing date if there is one, and about six months for open-ended roles

| Listing | Other fields |
|---|---|
| Event | `title`, `category` (`Nonprofit`, `Philanthropy` or `Volunteering`), `start`, optional `end`, `location`, `mode`, `organizer`, `organisations`, `causes`, `description`, `url`, `added` |
| Opportunity | `kind` (`Volunteering`, `Internship` or `Job`), `title`, `organisation`, `causes`, `skills`, `mode`, `location`, `commitment` (`flexible`, `weekly`, `full-time` or `varies`), `commitmentDetail`, `requirements`, `description`, `url` |
| Organisation | `name`, `causes`, `country` (where it is based, or `International`), `website`, `description` |
| Project | `title`, `organisation`, `causes`, `location`, `description`, `vettedBy` (`name`, `url`), `updates` (`period`, `text`, `url`), `donateUrl` |

`mode` is `in-person`, `remote` or `hybrid`. `organisation` and
`organisations` use ids from `organisations.json`. If you add a cause or skill
to `taxonomy.json`, add it to the forms in `.github/ISSUE_TEMPLATE/` too.

## Check your change

```sh
python3 -m unittest discover -s scripts
node --test scripts/test_events.js scripts/test_listings.js
python3 scripts/check_content.py --check-links
```

## Moderation checklist

Before a maintainer accepts a listing:

- [ ] The details match the organisation's own website, not only the suggestion
- [ ] The web address belongs to the organisation and isn't a lookalike
- [ ] The organisation is in its country's charity register, or there is a good reason it isn't
- [ ] Applying is free, and any costs or lack of pay are stated
- [ ] Work with children mentions background checks. Orphanage volunteering isn't listed
- [ ] Projects have an independent evaluation, and impact figures link to a report
- [ ] The text is factual, short and free of personal information

If someone reports a listing as a scam or unsafe, remove it first and
investigate afterwards.

## Guides

Every claim in [`site/guides.html`](site/guides.html) needs a source. When you
review a guide, update both its `data-reviewed` date and the date shown to
readers. The weekly check flags guides that haven't been reviewed for 180 days.
