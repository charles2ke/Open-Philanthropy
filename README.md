# Open Philanthropy

An introduction to nonprofit and NGO work, philanthropy, and volunteering
programmes around the world.

## Website

The static website is in [`site/`](site/). To preview it locally, run:

```sh
python3 -m http.server 8000 --directory site
```

Then open <http://localhost:8000>.

## Publishing

The website is automatically deployed to GitHub Pages when changes are pushed
to `main`, including when a pull request is merged. The workflow is
[`deploy-pages.yml`](.github/workflows/deploy-pages.yml).

To enable deployment for a repository, set **Settings → Pages → Build and
deployment → Source** to **GitHub Actions**. The published site is available at
<https://charles2ke.github.io/Open-Philanthropy/>.
