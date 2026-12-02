# Photo Gallery with Eleventy — Design

Date: 2026-11-25
Status: draft for approval

## Intent

A static photo gallery generated from folders of photos. A folder under
`src/photos/` is an album; a new folder automatically becomes a new album page
on the next build. The images are displayed, not managed: no upload UI, no CMS.

Why static: photos change rarely, visitors only look. A build produces HTML and
finished image variants that are served without server logic and without a
database.

## Goals

- Folder → album, with no per-album configuration (`src/photos/summer-2024/` → `/albums/summer-2024/`)
- Album overview with cover image, album page as an image grid, one page per photo
- Captions and capture data (date, camera, lens, aperture, shutter speed, ISO, focal length), where present in the image
- Responsive images in several widths, AVIF with WebP and JPEG fallback via `<picture>`
- Accessible: alt texts, sensible focus order, keyboard operation, no content that is unreachable without a mouse
- Vanilla CSS, no framework, no build tools other than Eleventy itself
- Works without JavaScript

## Non-goals

- No uploading, deleting, renaming or tagging through the website
- No search, no keywords, no collections beyond folders
- No lightbox in version 1 (see "Builder decisions")
- No CMS, no multilingual support, no tracking
- No videos, no client-side image processing

## Anti-goals

These outcomes count as failure, even if the site technically works:

- Images are unreachable without JavaScript
- Images without alt text or with invented alt text
- Visible layout shift while loading (missing dimensions, wrong reservation)
- Every build reprocesses all photos even though nothing changed
- Dependence on an external image service or CDN
- A photo is only reachable through a mouse gesture
- Location coordinates in the delivered HTML or in delivered image files

## Constraints

- 40–60 images per album; the total grows through new folders
- Source images are JPEG/PNG/TIFF, resolution unknown, no preprocessing
- Node ≥ 20, Eleventy 3.x (ESM configuration)
- The build environment must be able to install `sharp` (local, Netlify, GitHub Actions — common everywhere)
- Captions and alt texts must not be invented automatically

## Approaches

**A — Everything in the Eleventy build (chosen).** A data file scans
`src/photos/`, reads EXIF, and `@11ty/eleventy-img` generates all variants
during the build. One command, one pipeline, no state that can drift apart.
Eleventy-img caches by image content, so new folders only cost processing of
the new photos. Cost: `sharp` in the build environment, EXIF is read on every
build (milliseconds for 60 images).

**B — Preprocessing in a separate script.** A script writes `albums.json` plus
finished variants, Eleventy only reads the JSON. Faster builds, but two steps
that can be forgotten; manifest and folders drift apart, errors show up as
missing images. No benefit at 60 images.

**C — Image CDN (Cloudinary, imgix).** No build effort, but an account, costs,
an external dependency and images at a third party. Contradicts the anti-goal
of external dependencies.

A was chosen because it has the fewest moving parts and the image collection is
small enough that build time is no argument against it.

## Structure

```
eleventy.config.js
package.json
src/
  index.njk                  album overview
  album.njk                  one page per album
  photo.njk                  one page per photo
  _data/
    albums.js                albums incl. image metadata
    photos.js                flat photo list for photo.njk
  _lib/
    gallery.js               scan, EXIF, image processing (once per build)
  _includes/
    base.njk                 skeleton: lang, head, skip link, header/footer
    grid.njk                 reusable image grid
    exif.njk                 capture data as a description list
  assets/
    style.css
  photos/
    summer-2024/
      captions.json          optional: alt texts and captions
      info.json              optional: album title and description
      001.jpg
      002.jpg
```

`src/_lib/gallery.js` contains all the logic and memoizes the result in a
module variable. `albums.js` and `photos.js` import this module, so the folder
is scanned exactly once per build and every image is processed exactly once.

## Behaviour

**Album detection.** Every subfolder of `src/photos/` is an album. The slug is
the folder name (`summer-2024`). The title comes from `info.json` (`title`),
otherwise from the folder name: hyphens to spaces, every word capitalized
(`summer-2024` → "Summer 2024"). Folders starting with `_` are skipped. The
description comes from `info.json` (`description`), otherwise none. Albums are
sorted alphabetically by slug.

**Photos in an album.** All files with an image extension, sorted by file
name. `001.jpg`, `002.jpg` … therefore gives the desired order; the first photo
is the cover. The photo slug is the file name without extension. Subfolders
inside an album are ignored (no nesting), as are files without an image
extension. An album without images produces no page and does not appear in the
overview.

*Builder decision:* If an image file cannot be read, it is skipped with a
warning on the console instead of aborting the build — one broken photo should
not block the other 59.

*Builder decision:* Original files are not offered for download, only the
generated variants. Downloads were not a goal, and originals can be very large.

**Captions and alt texts.** Both come from `captions.json` in the album
folder:

```json
{
  "001.jpg": { "alt": "Beach at low tide, two kite sails in the background", "caption": "First morning" }
}
```

If the entry is missing: `caption` stays empty, `alt` is derived from the file
name if it is descriptive (`beach-low-tide.jpg` → "Beach low tide"). If the
file name is a camera default (`IMG_1234`, `DSC_…`, `PXL_…`), the alt text is
"Photo {n} of {m} in album {title}" — factually correct, not invented, and
useful for screen reader users. Alt text is never guessed from EXIF data or
image content.

**Capture data.** Read with `exifr`. Only present fields are shown, in a fixed
order: date, camera (make + model), lens, aperture, shutter speed, ISO, focal
length. If everything is missing, the block is omitted entirely — no empty
frame, no "unknown" rows.

**Location data (GPS).** Coordinates are read too and stored in the build data
under `photo.gps` (`lat`, `lon`), so they are available later for a map or
sorting by location. They are not shown in version 1. Safeguards so they don't
become public by accident:

- No template reads `photo.gps`; templates only receive the display fields
  from `photo.exif` (date, camera, lens, aperture, shutter speed, ISO, focal
  length)
- All variants are re-encoded by `sharp` and therefore carry no EXIF data —
  for AVIF, WebP and JPEG
- Original files are not copied to `_site`, so no delivered file with embedded
  coordinates exists
- The build checks `src/**/*.njk` for `gps` and aborts with an error if a
  template references it

**Image variants.** One set of variants per photo via `@11ty/eleventy-img`:
widths 400, 800, 1200, 1600 px, formats AVIF, WebP, JPEG, output to
`_site/img/` with content-based file names (and therefore cacheable
indefinitely). The grid and the photo page use the same variant set with a
different `sizes` attribute, so each photo is processed only once.
`width`/`height` are in the markup so nothing shifts.

**Pages.**

- `/` — album overview: per album cover image, title, photo count, optional description
- `/albums/{slug}/` — the album's image grid, each image links to its photo page, caption as `figcaption` below the image
- `/albums/{slug}/{photo}/` — large image, caption, capture data, "Back to album", "previous photo", "next photo"

**Loading.** All images except the cover and the first grid image use
`loading="lazy"` and `decoding="async"`. The cover gets `fetchpriority="high"`.

**Without JavaScript.** All pages are complete; the photo page replaces a
lightbox. There is no JavaScript in the project in version 1.

**New albums during development.** `src/photos` is registered as a watch
target so a new folder triggers a rebuild with `--serve`.

## Accessibility

- `lang` set, a unique `h1` per page, "Skip to content" link as the first focusable element
- Header, main and footer as landmarks
- Images in `<figure>`/`<figcaption>`, caption not misused as an `alt` replacement
- Visible focus ring via `:focus-visible`, never `outline: none` without a replacement
- Descriptive link texts ("Previous photo: First morning"), not "next"
- Text contrast at least 4.5:1 against the background, including captions and EXIF rows
- Generous targets (grid links at least 44×44 px hit area)
- `prefers-reduced-motion` is respected if transitions are used
- The grid scales via `grid-template-columns: repeat(auto-fill, minmax(…))` and stays usable at 200 % zoom without horizontal scrolling

## CSS

One file, `src/assets/style.css`, copied via passthrough. Custom properties for
colours, spacing, grid width. System fonts, no web font. No breakpoint is
needed; the grid follows from `auto-fill` with `minmax`.

## Build and operation

```
npm run build   # rm -rf _site && eleventy
npm run serve   # eleventy --serve
```

`_site` is emptied before every build so deleted photos leave no orphan files;
already processed variants live in the cache `.cache/eleventy-img` and are only
copied, not recomputed.

## Builder decisions made (for review)

- Unreadable image file: warn and skip, no abort
- No nesting, no original downloads, albums with a `_` prefix skipped
- Empty album: no page, not in the overview
- No JavaScript in version 1; the photo page replaces a lightbox
- `_site` is emptied before every build, the cache is kept
- GPS is read and kept in the build data, but never output
- `robots.txt` plus a `noindex` meta tag on every page

## Open points the builder does not decide

- Credentials and target path for the web space (not stored in the repo)
- Whether the gallery should additionally be protected from prying eyes —
  `noindex` keeps search engines away, not visitors who have the URL

## Delivery

The contents of `_site` are delivered on your own web space (static hosting,
upload via FTP/SFTP or rsync). The gallery should not be indexed: a
`robots.txt` with `User-agent: *` / `Disallow: /` is copied to `_site`, and
`<meta name="robots" content="noindex, nofollow">` is in the `<head>` of every
page.

## Left to the builder

- Concrete width steps and `sizes` values, as long as they fit the grid
- Exact styling: spacing, colours, typography, hover states
- Whether a lightbox is added later as a progressive enhancement (a separate decision, not part of this design)
- Whether the album overview sorts by date instead of alphabetically
- Whether a `sitemap.xml` is generated as well (of little use with `noindex` — my recommendation: no)
