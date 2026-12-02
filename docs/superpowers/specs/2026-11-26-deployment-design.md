# Deployment and README — Design

Date: 2026-11-26
Status: implemented (2026-11-26)

## Intent

The gallery should be publishable in three ways: manually from your own
machine, automatically after a push via GitHub Actions, and via Netlify. On top
of that, a README that carries the onboarding: what the project is, how an
album is created, how to preview it and how it gets onto the web space — with
examples that live in the repo and work.

Why three options: the web space is the permanent home for the photos. The
manual option is the simplest entry and works without any service; the Actions
option publishes without a local machine; Netlify is the most convenient
option, but puts the gallery at a third party.

The repo is public and serves as a template: anyone who wants their own
gallery finds code, docs and working deploy examples here. Because deploy
options 2 and 3 build from the repo, the photos live there — visible to
everyone in a public repo. The README says so clearly and names the path for
everyone who wants to keep their photos private: a private repo and the manual
option 1.

## Goals

- One command publishes `_site` to the web space via SFTP or FTP
- Credentials never live in the repo, but in an ignored `deploy.env`, in repo
  secrets or in the Netlify project
- Deleting removed files on the server is possible, but not the default
- A dry run shows what would be uploaded without changing anything
- A push to `main` builds, tests and publishes automatically; the image cache
  survives between runs
- The README explains all three options and names requirements and pitfalls
- The README explains the difference between a public template repo and a
  private repo with private photos, including the consequences for the deploy
  options
- `noindex` stays unchanged in the code (meta tag and `robots.txt`) and is
  explained in the README: it keeps search engines away, not visitors and not
  GitHub

## Non-goals

- No third-party deploy action or deploy CLI in the path to the web space
- No preview deploy per pull request in version 1
- No access protection (password, basic auth) — `noindex` stays what it is
- No rollback mechanism, no versioning of the published site
- No change to `noindex`, `robots.txt` or the related tests

## Constraints

- The web space offers **FTP/SFTP with password**, no SSH shell → `rsync` is
  not an option (rsync needs shell access)
- `lftp` is not installed (macOS: `brew install lftp`, Debian/Ubuntu:
  `apt-get install lftp`); it is the only additional tool
- Node ≥ 20, the build needs `sharp`; Actions and Netlify can do that
- The repo is public (`joxx/11ty-gallery`) and currently contains no photos
  (only `src/photos/.gitkeep`); there is no image anywhere in the history
- Anyone who wants to keep photos private needs a private repo — then options
  2 and 3 drop out, because both build from the repo

## Approaches

**A — One protocol-independent shell script with `deploy.env` (chosen).**
`scripts/deploy.sh` reads configuration from the environment, builds an `lftp`
call with `mirror -R` from it and transfers `_site`. `lftp` speaks SFTP and FTP
with the same code, passwords come in via `LFTP_PASSWORD` and do not appear in
the process list. One script, one set of configuration, npm scripts as the
entry point. Downside: shell doesn't run on Windows (irrelevant) and a
third-party tool (`lftp`) is required.

**B — Two scripts, `rsync` and `sftp` (rejected).** `rsync` is more robust and
faster, but is ruled out here because the web space offers no shell. An
`rsync` script would sit in the repo as dead code, and `sftp` in batch mode can
neither mirror nor delete nor skip unchanged files.

**C — Ready-made tools (`netlify-cli`, third-party deploy actions, `gh-pages`)
(rejected).** The least own code, but third-party code in the deploy path to
private photos and extra dependencies in a project that deliberately does
without a framework. Netlify stays as an option, but through Netlify's Git
integration, not through a CLI in the repo.

## The manual option (option 1)

```
deploy.env.example     template with all variables, in the repo
deploy.env             real credentials, excluded via .gitignore
scripts/deploy.sh      mirror script with dry-run support
```

Variables (all explained in `deploy.env.example`):

| Variable | Meaning |
|---|---|
| `DEPLOY_PROTOCOL` | `sftp`, `ftp` or `ftps` |
| `DEPLOY_HOST`, `DEPLOY_PORT` | server; port optional (22 for sftp, 21 for ftp) |
| `DEPLOY_USER`, `DEPLOY_PASSWORD` | credentials |
| `DEPLOY_PATH` | target folder, e.g. `/htdocs/gallery` |
| `DEPLOY_SOURCE` | what gets uploaded, default `_site` |
| `DEPLOY_DELETE` | `1` deletes on the server whatever is missing locally; default `0` |
| `DEPLOY_SSH_KEY` | optional: path to a key for SFTP instead of a password |

Behaviour: missing variables abort with a clear message, `lftp` is checked
for presence, the password is never printed. Invoked via `npm run deploy` and
`npm run deploy:dry`; the script can also be called directly so Actions uses
the same code as a human.

## The automatic option (option 2)

```
.github/workflows/deploy.yml
```

Trigger: push to `main`, plus `workflow_dispatch`. Steps: check out, set up
Node, `npm ci`, **`npm test`** (if the tests fail, nothing is published),
`npm run build`, save/restore `.cache/eleventy-img` via `actions/cache`,
install `lftp`, run `scripts/deploy.sh`. Credentials as repo secrets
(`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PASSWORD`, `DEPLOY_PATH`,
`DEPLOY_PROTOCOL`, optionally `DEPLOY_PORT`, `DEPLOY_SSH_KEY`,
`DEPLOY_DELETE`). No third-party actions besides `checkout`, `setup-node` and
`cache`.

## The Netlify option (option 3)

```
netlify.toml    build command, publish folder, Node version
```

Netlify builds on every push by itself; the connection is made in the Netlify
UI, not in the repo. Stated honestly: Netlify re-encodes images on a cold
build (`.cache/eleventy-img` is not kept between builds), so a large
collection takes noticeably longer there the first time.

## README

Restructured, with examples instead of hints:

1. What this is, one paragraph, plus a note on the public template repo
2. Quick start (clone, `npm install`, `npm run serve`)
3. Creating an album (existing content, stays)
4. Building and previewing locally
5. **Public or private** — what this repo is (a public template), what that
   means for photos (public on GitHub, including in the history), and when to
   use a private repo instead; consequences for the three options
6. **Publishing** — decision table "which option when", then per option:
   requirements, commands to copy, where the credentials live, what can go
   wrong
7. Image metadata and GPS (existing content, stays)
8. **What `noindex` does and doesn't do** — keeps search engines away, not
   visitors with the URL, not GitHub and not Netlify
9. Tests, project structure, design documents

## Tests

New tests following the pattern of the existing `node --test` suite:

- `deploy.env.example` lists every variable that `scripts/deploy.sh` reads —
  otherwise template and script drift apart
- `deploy.env` is excluded in `.gitignore`, `deploy.env.example` is not
- `scripts/deploy.sh` is syntactically valid (`bash -n`) and executable
- `netlify.toml` publishes `_site` and builds with `npm run build`
- `deploy.yml` runs `npm test` before publishing and takes its credentials
  from `secrets`

## Left to the builder

- Exact wording and length of the README sections
- `--parallel` value, `mirror` details, handling of `.htaccess` on the server
- Whether a `Makefile` or more npm scripts make sense (no)
- Order of the commits
- How strongly the README warns about public photos (recommendation: in one
  place, clearly, without drama)
