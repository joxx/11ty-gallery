# Photo Gallery

A static photo gallery built with Eleventy. Every folder under `src/photos/` is
an album; a new folder automatically becomes a new album page on the next
build. The photos are displayed, not managed: no CMS, no uploads through the
site, no database.

This repository is public and meant as a template: code, documentation and
working examples of three ways to publish the finished site. If you turn it
into your own gallery, read [Public or private](#public-or-private) first — it
explains what a public repository means for your photos.

## Requirements

- Node.js ≥ 20
- `npm install` once (installs Eleventy, `sharp` and `exifr`)
- for publishing only: `lftp` (`brew install lftp`, `apt-get install lftp`)

## Quick start

```bash
git clone https://github.com/joxx/11ty-gallery.git
cd 11ty-gallery
npm install
npm run serve      # http://localhost:8080
```

## Creating an album

```
src/photos/summer-2024/
  001.jpg
  002.jpg
  info.json        optional
  captions.json    optional
```

- The folder name becomes the title: `summer-2024` → "Summer 2024". Folders
  starting with `_` are ignored.
- Photos are sorted by file name; the first one is the cover image. Numbering
  such as `001`, `002` … is therefore a good idea.
- Subfolders inside an album are not processed.

### `info.json` (optional)

```json
{ "title": "Holiday on the Baltic Sea", "description": "Two weeks of beach and wind." }
```

### `captions.json` (optional)

```json
{
  "001.jpg": { "alt": "Beach at low tide, two kite sails in the background", "caption": "First morning" }
}
```

`alt` is the alternative text for screen readers, `caption` the visible
caption. If an entry is missing, the alt text is derived from a descriptive
file name (`beach-low-tide.jpg` → "Beach low tide"). For camera names like
`IMG_1234` or plain numbers it reads "Photo 3 of 47 in album Summer 2024" — it
never guesses.

## Building and previewing locally

```bash
npm run build   # creates _site/
npm run serve   # development server with live reload
```

On the first build the images are converted to AVIF, WebP and JPEG in four
widths; for a new album this takes a few seconds. Everything already processed
is kept in `.cache/eleventy-img` and only copied on later builds — a new album
only costs its new photos.

## Public or private

Anything you commit to a public repository is visible to everyone —
permanently, including in the history. Removing a photo afterwards means
rewriting history; that is no small thing.

Because options 2 and 3 build from the repository, the photos have to live
there. So a public repository means public photos.

| Should the photos be public? | Repository | Available options |
| --- | --- | --- |
| yes | public, like this one | options 1, 2 and 3 |
| no | private repo (`gh repo create --private`) | option 1 only |

For private photos: create your own private repository, commit there and use
only the manual option. GitHub Actions in a private repository counts the
minutes used against your account's quota — a build here takes one to two
minutes.

## Publishing

Three options, same result: the contents of `_site` end up on a web server.
Pick the one that suits you; they are not mutually exclusive, but you only
need one at a time.

| Option | Fits if … | Requires |
| --- | --- | --- |
| 1. manual | you already have web space and want full control | `lftp`, credentials |
| 2. GitHub Actions | you want to publish without your machine | web space, repo secrets |
| 3. Netlify | you have no web space and like static hosting | Netlify account |

### Option 1 — manually via SFTP or FTP

```bash
cp deploy.env.example deploy.env    # once; deploy.env is excluded via .gitignore
$EDITOR deploy.env                  # enter host, user, password, target path
npm run build
npm run deploy:dry                  # shows config, command line and what would be transferred
npm run deploy
```

`scripts/deploy.sh` reads `deploy.env` and mirrors `_site` to the server via
`lftp`. Environment variables take precedence over the file — so the same code
can run in GitHub Actions. The password is never printed and does not appear
in the process list.

| Setting | Meaning |
| --- | --- |
| `DEPLOY_PROTOCOL` | `sftp`, `ftp` or `ftps` |
| `DEPLOY_HOST`, `DEPLOY_PORT` | server; empty port = 22 for `sftp`, 21 otherwise |
| `DEPLOY_USER`, `DEPLOY_PASSWORD` | credentials |
| `DEPLOY_PATH` | target folder on the server, e.g. `/htdocs/gallery` |
| `DEPLOY_SOURCE` | what gets uploaded, default `_site` |
| `DEPLOY_DELETE` | `1` deletes on the server whatever is missing locally — default `0` |
| `DEPLOY_SSH_KEY` | optional: path to an SSH key instead of a password |
| `DEPLOY_ENV_FILE` | optional: a config file other than `./deploy.env` |
| `DEPLOY_TIMEOUT` | abort after this many seconds, default `600` |

The default is upload without deleting. `DEPLOY_DELETE=1` is destructive:
double-check `DEPLOY_PATH` before enabling it — otherwise a typo in the path
wipes the wrong folder.

Useful while setting up:

```bash
scripts/deploy.sh --print-config    # config and planned lftp command, without connecting
scripts/deploy.sh --dry-run         # connects, but changes nothing
scripts/deploy.sh --help
```

### Option 2 — automatically with GitHub Actions

`.github/workflows/deploy.yml` runs only when started manually: Actions →
Deploy → "Run workflow", or `gh workflow run deploy.yml`. To publish on every
push to `main` instead, add a `push` trigger (the workflow file shows how).
The run tests first, aborts on failing tests, then
builds, caches `.cache/eleventy-img` between runs and uploads with the same
`scripts/deploy.sh` as option 1.

Credentials come from repository secrets (Settings → Secrets and variables →
Actions, or via `gh`):

```bash
gh secret set DEPLOY_PROTOCOL --body "sftp"
gh secret set DEPLOY_HOST     --body "ftp.example.org"
gh secret set DEPLOY_USER     --body "username"
gh secret set DEPLOY_PASSWORD --body "your-password"
gh secret set DEPLOY_PATH     --body "/htdocs/gallery"
```

Required are `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PASSWORD` (or
`DEPLOY_SSH_KEY`) and `DEPLOY_PATH`. Optional: `DEPLOY_PROTOCOL` (default
`sftp`), `DEPLOY_PORT`, `DEPLOY_DELETE`, `DEPLOY_TIMEOUT`.

As long as no secrets are set, a run fails at the upload step — that is
intentional, because publishing without credentials cannot work.

### Option 3 — Netlify

`netlify.toml` defines how to build (`npm run build`) and what to publish
(`_site`). The connection to the repository is made in the Netlify UI:
"Add new site" → "Import an existing project" → choose the repository. No
further settings are needed; Netlify reads `netlify.toml`.

Two things worth knowing beforehand: Netlify re-encodes the images on a cold
build because `.cache/eleventy-img` is not kept between builds there — the
first build of a large collection takes noticeably longer. And afterwards the
photos live at Netlify, not only on your own web space.

## What `noindex` does and doesn't do

The gallery is set to `noindex`: `robots.txt` disallows everything for all
bots, and every page carries `<meta name="robots" content="noindex, nofollow">`.
This applies unchanged to all three options.

- It keeps search engines away: the site does not show up in search results.
- It does **not** protect against visitors who know the URL — `noindex` is not
  a password.
- It does **not** hide the photos in a public repository: they are readable by
  anyone there, independent of the website.
- Real access control only comes from the server: password protection via
  `.htaccess` or the access rules of your host or Netlify.

## What happens to image metadata

- Date, camera, lens, aperture, shutter speed, ISO and focal length are shown,
  where present in the image.
- GPS coordinates are read and available during the build, but never output.
  The build aborts if a template references `gps`. The delivered image
  variants are re-encoded and contain no EXIF data; originals are never
  published.

## Tests

```bash
npm test
```

The suite also checks the publishing configuration: that the template and the
script know the same settings, that `deploy.env` is ignored, that the workflow
tests before uploading, that `netlify.toml` publishes the right folder and
that the README names all three options.

## Structure

```
eleventy.config.js            configuration, template globals, GPS check
src/_lib/gallery.js           scan folders, read EXIF, generate image variants
src/_data/                    albums and photos as template data
src/index.njk                 album overview
src/album.njk                 one page per album
src/photo.njk                 one page per photo
src/assets/style.css          all the CSS
scripts/deploy.sh             publishing via SFTP, FTP or FTPS
deploy.env.example            template for the credentials
.github/workflows/deploy.yml  publishing after a push
netlify.toml                  build and publish for Netlify
```

Design documents and implementation plans live under `docs/superpowers/`.

## License

ISC, see `LICENSE`. The gallery may be copied, modified and redistributed;
keep the copyright notice.
