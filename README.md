# docs

The source of [docs.vasumenon.com](https://docs.vasumenon.com): documentation for my projects, built with [Starlight](https://starlight.astro.build) and hosted on Cloudflare Workers (static assets, `wrangler.jsonc`).

The pages are not kept here. Each project keeps its docs in its own repository, next to its code, and this site collects them on every build.

## Adding a project

Add the repository to `projects.json`, with the name shown on the site. The list's order is the order on the landing page and in the sidebar. The next build (on the push here) picks it up, and the hourly rebuild keeps it current:

| In the repository | On the site |
| --- | --- |
| `docs/index.md` | `/<repo>/`, the overview, first in the sidebar |
| `README.md` | `/<repo>/getting-started/`, or `/<repo>/quick-start/` if the repository has its own `docs/getting-started.md` (or the overview, if there is no `docs/index.md`) |
| `docs/<page>.md` | `/<repo>/<page>/` |
| `docs/design/` | Not published: working documents |

- The first `# ` heading is the page title. Front matter in a page, if any, is kept and wins.
- The sidebar follows the order in which the overview first links to each page; pages it does not link to come after, alphabetically.
- Relative links between published pages become site links; links to other files go to GitHub.
- The landing page card uses the overview's front-matter `description`, else the repository description, else the overview's first sentence.
- ` ```mermaid ` code blocks render as diagrams.
- GitHub alerts (`> [!WARNING]` and the other four) render as boxes.
- Citations are Markdown footnotes (`[^name]`); they render under "References".

Only public repositories can be listed: the build fails on a private one rather than publish it.

## Local preview

```sh
npm ci
GITHUB_TOKEN=$(gh auth token) npm run collect     # or LOCAL_REPOS=whoop=../whoop-lab to use unpushed docs
npm run dev
```

## Hosting

Cloudflare Workers Builds builds and deploys this repository on every push to `main`:

| Setting | Value |
| --- | --- |
| Build command | `npm run collect && npm run build` |
| Deploy command | `npx wrangler deploy` (serves `dist/`, see `wrangler.jsonc`) |
| Environment | `NODE_VERSION=24`; optionally `GITHUB_TOKEN` (any token that can read public repositories) if builds hit GitHub's anonymous rate limit |
| Custom domain | `docs.vasumenon.com` |

The Rebuild workflow calls the Worker's deploy hook (secret `CF_DEPLOY_HOOK`) every hour, so changes in project repositories appear without a push here.
