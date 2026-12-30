# Contributing

Open Philanthropy is a static website. The published files are in `site/`;
there is no build step or package installation.

## Validate changes

Run the existing checks before opening a pull request:

```sh
python3 -m json.tool site/events.json > /dev/null
python3 -m unittest discover -s scripts
node --test scripts/test_events.js
node --check site/events.js
```

Continuous integration runs these checks for every pull request and for pushes
to `main`. CodeQL analyzes the Python and JavaScript code. Keep event dates in
`YYYY-MM-DD` format and run `python3 scripts/check_events.py` when changing the
event list.

## Pull requests

Keep changes focused, describe their effect on the published site, and include
the results of any additional manual checks. Do not commit credentials,
personal data, generated artifacts, or dependencies that the site does not use.
