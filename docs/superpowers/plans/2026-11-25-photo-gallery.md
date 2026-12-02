# Photo Gallery with Eleventy — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Note:** This plan was originally written in German and translated on 2026-12-02. File names, identifiers and texts reflect the English codebase after that translation.

**Goal:** A static, accessible photo gallery in which every folder under `src/photos/` automatically becomes an album with its own page and photo pages.

**Architecture:** An ES module (`src/_lib/gallery.js`) scans the photo folders, reads EXIF with `exifr`, generates AVIF/WebP/JPEG variants with `@11ty/eleventy-img` and returns finished album and photo objects. Two data files (`albums.js`, `photos.js`) pass these objects to three Nunjucks templates. The module memoizes its result so each build scans only once and processes each image only once. No JavaScript in the browser, a single CSS file.

**Tech Stack:** Node ≥ 20 (ESM), Eleventy 3.1, `@11ty/eleventy-img` 7.1, `sharp` 0.35, `exifr` 7.1, Nunjucks, tests with `node:test` (no additional dev dependencies).

**Spec:** `docs/superpowers/specs/2026-11-25-photo-gallery-design.md`

## Global Constraints

- Albums come from folders: `src/photos/summer-2024/` → `/albums/summer-2024/`; folder name = slug
- 40–60 images per album must work without extra effort
- Variants: widths `400, 800, 1200, 1600` px, formats `avif`, `webp`, `jpeg`, output to `_site/img/`, URL path `/img/`
- No JavaScript in the delivered project; no CSS framework; no web font
- `<meta name="robots" content="noindex, nofollow">` on every page, `robots.txt` with `User-agent: *` / `Disallow: /`
- GPS coordinates are read and kept in the build data, but never rendered
- Alt texts are never invented
- Unreadable image file: warn and skip, no abort
- Subfolders inside an album are ignored; folders with a `_` prefix are skipped; empty albums produce no page
- Originals are not copied to `_site`
- `_site` is emptied before every build, `.cache/eleventy-img` is kept
- Language `en`, `lang="en"`

**Fixed environment interfaces** (so tests can build with fixture folders):

| Variable | Default | Purpose |
|---|---|---|
| `GALLERY_PHOTOS_DIR` | `src/photos` | where the album folders live |
| `GALLERY_IMG_OUTPUT_DIR` | `_site/img` | where the variants are written |

The URL path of the variants is always `/img/` (constant `IMG_URL_PATH`).

## Review Focus

The spec does not explicitly cover these cases. Each gets a test in the named task:

1. `src/photos` does not exist or is empty — the overview builds with a notice instead of crashing (Task 5, 6)
2. File names with capitals, spaces, umlauts (`IMG 1234.JPG`, `grüße.jpg`) — slug and URL stay valid (Task 2)
3. Photo without any EXIF data — the EXIF block is omitted entirely, no `undefined` in the HTML (Task 3, 6)
4. Album with exactly one photo — neither previous nor next link, no self-reference (Task 5)
5. Missing or broken `captions.json` — the build continues, the fallback alt applies (Task 5)

---

### Task 1: Project skeleton with a buildable home page

**Files:**
- Create: `package.json`, `eleventy.config.js`, `.gitignore`
- Create: `src/index.njk`, `src/_includes/base.njk`, `src/assets/style.css`
- Create: `test/build.test.js`, `test/helpers/build.js`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `package.json` with `"type": "module"` and scripts `build` (`rm -rf _site && eleventy`), `serve` (`eleventy --serve`), `test` (`node --test test/`)
  - `test/helpers/build.js`: `export async function buildSite({ photosDir, outDir })` — runs `npx @11ty/eleventy --input=src --output=<outDir>` with the env variables `GALLERY_PHOTOS_DIR`/`GALLERY_IMG_OUTPUT_DIR` set, throws on exit code ≠ 0
  - `base.njk` with blocks `content` and `title`

- [ ] **Step 1: Install dependencies**

```bash
npm init -y && npm pkg set type=module
npm i -D @11ty/eleventy@^3.1.8
npm i @11ty/eleventy-img@^7.1.1 exifr@^7.1.3
npm pkg set scripts.build="rm -rf _site && eleventy" scripts.serve="eleventy --serve" scripts.test="node --test test/"
```

- [ ] **Step 2: Write the failing test**

`test/build.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "./helpers/build.js";

test("builds a home page with lang=en and noindex", async () => {
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), "gallery-"));
  await buildSite({ photosDir: "test/fixtures/empty", outDir });
  const html = await fs.readFile(path.join(outDir, "index.html"), "utf8");
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
});
```

- [ ] **Step 3: Run the test, confirm it fails**

Run: `npm test`
Expected: FAIL — `Cannot find module './helpers/build.js'`

- [ ] **Step 4: Create the skeleton**

`test/helpers/build.js`:

```js
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

export async function buildSite({ photosDir, outDir }) {
  await run("npx", ["@11ty/eleventy", "--input=src", `--output=${outDir}`], {
    env: {
      ...process.env,
      GALLERY_PHOTOS_DIR: photosDir,
      GALLERY_IMG_OUTPUT_DIR: `${outDir}/img`,
    },
  });
}
```

`eleventy.config.js`:

```js
export default function (eleventyConfig) {
  eleventyConfig.addPassthroughCopy("src/assets");
  eleventyConfig.addWatchTarget("src/photos");
  return { dir: { input: "src", output: "_site", includes: "_includes", data: "_data" } };
}
```

`src/_includes/base.njk`:

```njk
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>{% if title %}{{ title }} — {% endif %}Photo Gallery</title>
  <link rel="stylesheet" href="/assets/style.css">
</head>
<body>
  <a class="skip-link" href="#content">Skip to content</a>
  <header class="site-header"><a href="/">Photo Gallery</a></header>
  <main id="content" tabindex="-1">
    {{ content | safe }}
  </main>
</body>
</html>
```

`src/index.njk` (placeholder, replaced in Task 6):

```njk
---
layout: base.njk
title: Albums
---
<h1>Albums</h1>
```

`src/assets/style.css`: create empty.
`test/fixtures/empty/`: empty folder, with `.gitkeep` so git keeps it.
`.gitignore`: `node_modules/`, `_site/`, `.cache/`.

- [ ] **Step 5: Run the test, confirm it passes**

Run: `npm test`
Expected: PASS (1 test)

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "chore: Eleventy skeleton with base layout and test harness"
```

---

### Task 2: Slug, title and alt text rules

**Files:**
- Create: `src/_lib/gallery.js`
- Create: `test/gallery.test.js`

**Interfaces:**
- Consumes: nothing
- Produces (all exported from `src/_lib/gallery.js`):
  - `export const IMG_URL_PATH = "/img/"`
  - `export function albumTitleFromSlug(slug: string): string` — `"summer-2024"` → `"Summer 2024"`
  - `export function photoSlugFromFilename(filename: string): string` — `"001.JPG"` → `"001"`, `"grüße.jpg"` → `"grüße"`
  - `export function altTextFromFilename(filename: string, position: number, total: number, albumTitle: string): string`

- [ ] **Step 1: Write the failing test**

`test/gallery.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import { albumTitleFromSlug, photoSlugFromFilename, altTextFromFilename } from "../src/_lib/gallery.js";

test("album title from folder name", () => {
  assert.equal(albumTitleFromSlug("summer-2024"), "Summer 2024");
  assert.equal(albumTitleFromSlug("christmas_at_grandmas"), "Christmas At Grandmas");
  assert.equal(albumTitleFromSlug("berlin"), "Berlin");
});

test("photo slug keeps umlauts and drops the extension", () => {
  assert.equal(photoSlugFromFilename("001.JPG"), "001");
  assert.equal(photoSlugFromFilename("grüße.jpg"), "grüße");
  assert.equal(photoSlugFromFilename("IMG 1234.JPG"), "IMG 1234");
});

test("alt text from a descriptive file name", () => {
  assert.equal(altTextFromFilename("beach-low-tide.jpg", 3, 47, "Summer 2024"), "Beach low tide");
});

test("alt text for camera default names gives position and album", () => {
  for (const name of ["IMG_1234.JPG", "DSC01234.jpg", "PXL_20240501.jpg", "GOPR0001.jpg"]) {
    assert.equal(altTextFromFilename(name, 3, 47, "Summer 2024"), "Photo 3 of 47 in album Summer 2024");
  }
  assert.equal(altTextFromFilename("IMG 1234.JPG", 1, 2, "Test"), "Photo 1 of 2 in album Test");
});
```

- [ ] **Step 2: Run the test, confirm it fails**

Run: `node --test test/gallery.test.js`
Expected: FAIL — `Cannot find module '../src/_lib/gallery.js'`

- [ ] **Step 3: Implement the three functions in `src/_lib/gallery.js`**

Signature and rules: separators `-` and `_` become spaces, every word gets a capital first letter, the rest stays unchanged. `photoSlugFromFilename` removes only the last extension and keeps everything else. `altTextFromFilename` removes the extension, replaces `[-_]+` with spaces, trims whitespace and capitalizes the first letter; if the result (without spaces) matches `^(img|dsc|dscn|pxl|dji|gopr|mvimg|screenshot)[-_ ]?\d+$/i` or is empty, it returns `Photo {position} of {total} in album {albumTitle}`.

- [ ] **Step 4: Run the test, confirm it passes**

Run: `node --test test/gallery.test.js`
Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add src/_lib/gallery.js test/gallery.test.js && git commit -m "feat: slug, title and alt text rules"
```

---

### Task 3: EXIF allowlist and GPS separation

**Files:**
- Modify: `src/_lib/gallery.js`
- Modify: `test/gallery.test.js`

**Interfaces:**
- Consumes: nothing from Task 2
- Produces:
  - `export function displayExif(raw: object | null): { date?: string, camera?: string, lens?: string, aperture?: string, shutter?: string, iso?: number, focalLength?: string }` — only present fields; empty if there is no data
  - `export function pluckGps(raw: object | null): { lat: number, lon: number } | null`
  - `export async function readExif(filePath: string): Promise<object | null>` — `exifr.parse(filePath, { gps: true })`, catches read errors and returns `null`

- [ ] **Step 1: Write the failing test**

Append to `test/gallery.test.js`:

```js
import { displayExif, pluckGps } from "../src/_lib/gallery.js";

const raw = {
  DateTimeOriginal: new Date("2024-05-01T10:00:00Z"),
  Make: "TestCam", Model: "X1",
  LensModel: "18-55mm",
  FNumber: 2.8, ExposureTime: 1 / 250, ISO: 400, FocalLength: 35,
  latitude: 52.52, longitude: 13.405,
};

test("EXIF display contains only the allowlisted fields", () => {
  const e = displayExif(raw);
  assert.deepEqual(Object.keys(e).sort(),
    ["aperture", "camera", "date", "focalLength", "iso", "lens", "shutter"]);
  assert.equal(e.camera, "TestCam X1");
  assert.equal(e.aperture, "f/2.8");
  assert.equal(e.shutter, "1/250 s");
  assert.equal(e.iso, 400);
  assert.equal(e.focalLength, "35 mm");
  assert.match(e.date, /2024/);
  assert.equal("latitude" in e, false);
  assert.equal("gps" in e, false);
});

test("EXIF display without data is empty, not undefined", () => {
  assert.deepEqual(displayExif(null), {});
  assert.deepEqual(displayExif({ Make: "TestCam" }), { camera: "TestCam" });
});

test("GPS is extracted separately", () => {
  assert.deepEqual(pluckGps(raw), { lat: 52.52, lon: 13.405 });
  assert.equal(pluckGps(null), null);
  assert.equal(pluckGps({ Make: "TestCam" }), null);
});
```

- [ ] **Step 2: Run the test, confirm it fails**

Run: `node --test test/gallery.test.js`
Expected: FAIL — `displayExif is not a function`

- [ ] **Step 3: Implement**

Formatting rules: `date` as `new Date(...).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric" })`; `camera` = `Make` and `Model` joined by a space, duplicates not repeated; `aperture` = `f/` + number; `shutter` = `1/250 s` (a fraction for values under 1 s, otherwise `2 s`); `focalLength` = number + ` mm`. If a value is missing, the key is omitted — never `undefined`, never `"unknown"`.

- [ ] **Step 4: Run the test, confirm it passes**

Run: `node --test test/gallery.test.js`
Expected: PASS (7 tests)

- [ ] **Step 5: Commit**

```bash
git add src/_lib/gallery.js test/gallery.test.js && git commit -m "feat: EXIF allowlist for display, GPS kept separately"
```

---

### Task 4: Image variants and `<picture>` markup

**Files:**
- Modify: `src/_lib/gallery.js`
- Create: `test/helpers/fixtures.js`
- Create: `test/images.test.js`

**Interfaces:**
- Consumes: `IMG_URL_PATH` from Task 2
- Produces:
  - `test/helpers/fixtures.js`: `export async function makePhoto(dir: string, name: string, options?: { width?: number, height?: number, exif?: object }): Promise<string>` — writes a JPEG with `sharp` (default 2000×1400); `exif` is set via `withExif`
  - `export async function buildImageMetadata(filePath: string, outputDir: string): Promise<object>` — returns the `eleventy-img` metadata
  - `export function buildPicture(image: object, opts: { sizes: string, alt: string, className?: string, loading?: "lazy" | "eager", fetchPriority?: "high" | "auto" }): string`

- [ ] **Step 1: Write the failing test**

`test/images.test.js`:

```js
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { makePhoto } from "./helpers/fixtures.js";
import { buildImageMetadata, buildPicture } from "../src/_lib/gallery.js";

test("generates avif, webp and jpeg in four widths", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "images-"));
  const file = await makePhoto(dir, "001.jpg", { width: 2000, height: 1400 });
  const meta = await buildImageMetadata(file, path.join(dir, "out"));
  assert.deepEqual(Object.keys(meta).sort(), ["avif", "jpeg", "webp"]);
  assert.deepEqual(meta.avif.map((v) => v.width), [400, 800, 1200, 1600]);
  for (const format of ["avif", "webp", "jpeg"]) {
    for (const v of meta[format]) {
      await fs.access(path.join(dir, "out", path.basename(v.url)));
    }
  }
});

test("picture markup contains sources, dimensions, sizes and alt", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "images-"));
  const file = await makePhoto(dir, "001.jpg");
  const meta = await buildImageMetadata(file, path.join(dir, "out"));
  const html = buildPicture(meta, { sizes: "(min-width: 40rem) 45vw, 90vw", alt: "Beach at low tide" });
  assert.match(html, /^<picture>/);
  assert.match(html, /type="image\/avif"/);
  assert.match(html, /type="image\/webp"/);
  assert.match(html, /type="image\/jpeg"/);
  assert.match(html, /sizes="\(min-width: 40rem\) 45vw, 90vw"/);
  assert.match(html, /alt="Beach at low tide"/);
  assert.match(html, /width="\d+"/);
  assert.match(html, /height="\d+"/);
  assert.match(html, /src="\/img\//);
});

test("loading and fetchpriority end up only on the img", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "images-"));
  const meta = await buildImageMetadata(await makePhoto(dir, "001.jpg"), path.join(dir, "out"));
  const html = buildPicture(meta, { sizes: "90vw", alt: "x", loading: "eager", fetchPriority: "high" });
  assert.match(html, /<img[^>]*loading="eager"/);
  assert.match(html, /<img[^>]*fetchpriority="high"/);
  assert.equal((html.match(/loading=/g) || []).length, 1);
});
```

- [ ] **Step 2: Run the test, confirm it fails**

Run: `node --test test/images.test.js`
Expected: FAIL — `Cannot find module './helpers/fixtures.js'`

- [ ] **Step 3: Implement**

`buildImageMetadata` calls `Image(filePath, { widths: [400, 800, 1200, 1600], formats: ["avif", "webp", "jpeg"], outputDir, urlPath: IMG_URL_PATH, cacheOptions: { duration: "30d" } })` and returns the metadata. `buildPicture` builds the attributes (`alt`, `sizes`, `class`, `loading`, `fetchpriority`) and calls `Image.generateHTML(image, attributes)`; `loading` and `fetchpriority` belong only on the `<img>`, not on `<source>`.

`test/helpers/fixtures.js`: `makePhoto` uses `sharp({ create: { width, height, channels: 3, background: "#88a" } })`, optionally `.withExif(exif)`, and writes `.jpeg()` to `path.join(dir, name)`.

- [ ] **Step 4: Run the test, confirm it passes**

Run: `node --test test/images.test.js`
Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add src/_lib/gallery.js test/helpers/fixtures.js test/images.test.js && git commit -m "feat: image variants in AVIF/WebP/JPEG and picture markup"
```

---

### Task 5: Loading albums and photos from folders

**Files:**
- Modify: `src/_lib/gallery.js`
- Create: `test/albums.test.js`

**Interfaces:**
- Consumes: `albumTitleFromSlug`, `photoSlugFromFilename`, `altTextFromFilename`, `displayExif`, `pluckGps`, `readExif`, `buildImageMetadata`
- Produces:
  - Photo object: `{ albumSlug, filename, slug, href, alt, caption, exif, gps, image, prevHref, nextHref, prevLabel, nextLabel }`
  - Album object: `{ slug, title, description, href, count, cover, photos }`
  - `export async function loadAlbums(options?: { photosDir?: string, imgOutputDir?: string }): Promise<Album[]>` — the result is memoized per process
  - `export async function loadPhotos(options?): Promise<Photo[]>` — flat list of all photos in album order
  - `export function resetAlbumsCache(): void` — for tests
  - `export function assertTemplatesDoNotUseGps(templatesDir: string): void` — throws an `Error` if a `.njk` file contains `gps`

- [ ] **Step 1: Write the failing test**

`test/albums.test.js` with these cases:

```js
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { makePhoto } from "./helpers/fixtures.js";
import { loadAlbums, loadPhotos, resetAlbumsCache, assertTemplatesDoNotUseGps } from "../src/_lib/gallery.js";

let root;
beforeEach(async () => {
  resetAlbumsCache();
  root = await fs.mkdtemp(path.join(os.tmpdir(), "albums-"));
});
const opts = () => ({ photosDir: path.join(root, "photos"), imgOutputDir: path.join(root, "img") });

// 1 albums come from folders, alphabetically, with title and count
// 2 order by file name, cover is the first photo
// 3 subfolders and non-image files in the album are ignored
// 4 folders with a "_" prefix and empty albums are skipped
// 5 captions.json: alt and caption are taken over; a missing file and
//   broken JSON fall back to the file-name alt (no throw)
// 6 prevHref/nextHref: the first photo has no prevHref, the last no nextHref;
//   an album with one photo has both null; labels contain the alt text
// 7 a missing photos directory yields [] instead of an error
// 8 assertTemplatesDoNotUseGps throws for a template with "photo.gps",
//   stays silent for clean templates
// 9 calling loadAlbums twice scans only once (a counter via an fs.readdir spy
//   is optional; identity is checked: the second result is the same array
//   object)
```

Each case with concrete values: two albums `alpha/` (3 photos `001.jpg`, `002.jpg`, `003.jpg`) and `beta-2024/` (1 photo `001.jpg`), expected `["alpha", "beta-2024"]`, `href === "/albums/alpha/"`, photo `href === "/albums/alpha/002/"`, `nextLabel === "Next photo: Beach low tide"` with a matching alt.

- [ ] **Step 2: Run the test, confirm it fails**

Run: `node --test test/albums.test.js`
Expected: FAIL — `loadAlbums is not a function`

- [ ] **Step 3: Implement `loadAlbums` and `loadPhotos`**

Flow per album folder: `fs.readdir(dir, { withFileTypes: true })`; ignore directories; keep only files with an extension from `.jpg .jpeg .png .tif .tiff .avif .webp` (case-insensitive); sort by file name with `localeCompare`; read `captions.json` (`JSON.parse` in `try/catch`, error → `{}` + `console.warn`); read `info.json` (`title`, `description`); per image `readExif` and `buildImageMetadata` (error → `console.warn` and skip the image); skip albums with 0 photos. `imgOutputDir` and `photosDir` come from the options, otherwise from the env variables (`GALLERY_PHOTOS_DIR`, `GALLERY_IMG_OUTPUT_DIR`). `href` is `/albums/${albumSlug}/${photoSlug}/`.

- [ ] **Step 4: Run the test, confirm it passes**

Run: `node --test test/albums.test.js`
Expected: PASS (9 cases)

- [ ] **Step 5: Commit**

```bash
git add src/_lib/gallery.js test/albums.test.js && git commit -m "feat: load albums and photos from folders, incl. previous/next"
```

---

### Task 6: Pages, templates and robots.txt

**Files:**
- Modify: `src/_lib/gallery.js` (only if needed), `eleventy.config.js`
- Create: `src/_data/albums.js`, `src/_data/photos.js`
- Create: `src/_includes/grid.njk`, `src/_includes/exif.njk`
- Modify: `src/index.njk`
- Create: `src/album.njk`, `src/photo.njk`, `src/robots.txt`
- Create: `test/helpers/make-fixtures.js`, `test/fixtures/site/` (albums `alpha` and `beta-2024`)
- Modify: `test/build.test.js`

**Interfaces:**
- Consumes: `loadAlbums`, `loadPhotos`, `buildPicture`, `Photo`/`Album` shapes from Task 5
- Produces: finished pages under `/`, `/albums/<slug>/`, `/albums/<slug>/<photo>/`; `robots.txt` in `_site`; `assertTemplatesDoNotUseGps` is called during the build in `eleventy.before`

- [ ] **Step 1: Generate and commit the fixture albums**

`test/helpers/make-fixtures.js` (run once via `node test/helpers/make-fixtures.js`):

- `test/fixtures/site/alpha/001.jpg` with EXIF `{ IFD0: { Make: "TestCam", Model: "X1" }, IFD2: { DateTimeOriginal: "2024:05:01 10:00:00", FNumber: 2.8, ISO: 400 } }`, 2000×1400
- `test/fixtures/site/alpha/002.jpg` and `003.jpg` without EXIF, 1600×1200
- `test/fixtures/site/alpha/captions.json` with `{ "002.jpg": { "alt": "Beach at low tide", "caption": "First morning" } }`
- `test/fixtures/site/beta-2024/001.jpg` without EXIF, 1200×900

Check that the EXIF arrives readable:

Run: `node -e "import('exifr').then(async m => console.log(await m.default.parse('test/fixtures/site/alpha/001.jpg')))"`
Expected: output contains `Make: 'TestCam'` and `DateTimeOriginal`. If no EXIF arrives, that is a blocker and must be reported, not worked around.

- [ ] **Step 2: Write the failing tests**

Append to `test/build.test.js` (build the fixture site with two albums, as in Task 5, but in the project folder `test/fixtures/site`):

```js
// index.html: album title as a link to /albums/alpha/, photo count
// albums/alpha/index.html: 3 figures with figcaption, 3 links to photo pages,
//   first img with fetchpriority="high" and loading="eager", then lazy
// albums/alpha/002/index.html: h1, exif dl with date, prev+next links,
//   img without loading="lazy"
// albums/alpha/001/index.html: no "Previous photo" link
// albums/beta-2024/001/index.html: neither previous nor next
// robots.txt: "User-agent: *" and "Disallow: /"
// no page contains "latitude" or "longitude"
// albums/alpha/001: dl.exif with "TestCam X1" and "2024"
// albums/alpha/002: no <dl class="exif"> (no EXIF data)
// empty photos directory: index.html contains "No albums yet"
```

- [ ] **Step 3: Run the tests, confirm they fail**

Run: `npm test`
Expected: FAIL — `ENOENT` for `albums/alpha/index.html`

- [ ] **Step 4: Write data files and templates**

`src/_data/albums.js`: `export default () => loadAlbums()`. `src/_data/photos.js`: `export default () => loadPhotos()`.

`src/index.njk`: `h1` "Albums"; per album an `<article>` with the cover image (`buildPicture(album.cover.image, { sizes: "(min-width: 40rem) 20rem, 90vw", alt: album.cover.alt, loading: "lazy" })`), a link to `album.href` with `album.title`, the text `{{ album.count }} photos`, optional description; when `albums.length === 0` a paragraph "No albums yet — create a folder under `src/photos/`."

`src/album.njk`: front matter `layout: base.njk`, `pagination: { data: "albums", size: 1, alias: "album" }`, `permalink: "/albums/{{ album.slug }}/"`, `eleventyComputed: { title: (data) => data.album.title }`. Content: `h1` with the album title, optional description, include `grid.njk`.

`src/photo.njk`: front matter `layout: base.njk`, `pagination: { data: "photos", size: 1, alias: "photo" }`, `permalink: "{{ photo.href }}"`, `eleventyComputed: { title: (data) => data.photo.caption || data.photo.alt }`. Content: `h1` with `photo.caption` or `photo.alt`, image with `sizes: "(min-width: 64rem) 60rem, 92vw"` and `loading: "eager"`, an optional `<figcaption>` only if `photo.caption`, `exif.njk` only if `photo.exif` is not empty, a "Back to album" link to `/albums/{{ photo.albumSlug }}/`, a `nav` with conditional links to `photo.prevHref`/`photo.nextHref` and the labels `photo.prevLabel`/`photo.nextLabel`.

`src/_includes/grid.njk`: `ul`/`li` or `div` grid, each entry a `figure` with a link to `photo.href`, the image via `buildPicture(..., { sizes: "(min-width: 64rem) 20rem, (min-width: 40rem) 45vw, 90vw", alt: photo.alt, loading: loop.first ? "eager" : "lazy", fetchPriority: loop.first ? "high" : "auto" })`, `figcaption` only if `photo.caption`. `buildPicture` is provided as a global function — in `eleventy.config.js` via `eleventyConfig.addNunjucksGlobal("buildPicture", buildPicture)`.

`src/_includes/exif.njk`: a `dl` with `dt`/`dd` pairs for present keys in a fixed order: date → "Taken", camera → "Camera", lens → "Lens", aperture → "Aperture", shutter → "Shutter speed", iso → "ISO", focalLength → "Focal length".

`src/robots.txt`: `User-agent: *` / `Disallow: /`; in `eleventy.config.js` via `addPassthroughCopy("src/robots.txt")`.

Add to `eleventy.config.js`: `eleventyConfig.on("eleventy.before", () => assertTemplatesDoNotUseGps("src"))`.

- [ ] **Step 5: Run the tests, confirm they pass**

Run: `npm test`
Expected: PASS (all previous tests plus the new page cases)

- [ ] **Step 6: Check a real build with an empty `src/photos`**

Run: `mkdir -p src/photos && npm run build`
Expected: the build finishes without errors, `_site/index.html` contains "No albums yet", `_site/robots.txt` exists

- [ ] **Step 7: Commit**

```bash
git add -A && git commit -m "feat: album overview, album and photo pages, robots.txt"
```

---

### Task 7: Vanilla CSS and accessibility polish

**Files:**
- Modify: `src/assets/style.css`, `src/_includes/base.njk`, `src/_includes/grid.njk`, `src/photo.njk`
- Modify: `test/build.test.js`

**Interfaces:**
- Consumes: markup classes from Task 6
- Produces: `style.css` with the rules required by the design; markup unchanged except for classes

- [ ] **Step 1: Write the failing tests**

```js
// style.css contains ":focus-visible" and "prefers-reduced-motion"
// style.css contains no "outline: none" and no "outline: 0"
// style.css uses "grid-template-columns: repeat(auto-fill"
// index.html contains "skip-link" as the first focusable element (before <header>)
// albums/alpha/index.html: every figure has a figcaption or the image has alt !== ""
```

- [ ] **Step 2: Run the tests, confirm they fail**

Run: `npm test`
Expected: FAIL — `:focus-visible` is missing

- [ ] **Step 3: Write the CSS**

Custom properties (`--color-text`, `--color-background`, `--color-muted`, `--space`, `--grid-min: 15rem`), a system font stack, `:root` colours with a `prefers-color-scheme: dark` variant, contrast ≥ 4.5:1, `.skip-link` visually hidden until focused, `.grid` with `display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--grid-min), 1fr)); gap: var(--space)`, images `max-width: 100%; height: auto`, `figcaption` in a muted colour with sufficient contrast, links with a `min-height: 44px` hit area in the grid, `:focus-visible` with a visible ring, transitions only inside `@media (prefers-reduced-motion: no-preference)`.

- [ ] **Step 4: Run the tests, confirm they pass**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Visual check in the browser**

Run: `npm run serve`, open the site at `http://localhost:8080` and check: keyboard tabbing shows a visible focus, the skip link appears on the first tab, the grid wraps in a narrow window, no horizontal scrolling at 200 % zoom. Note the result in the commit message.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: vanilla CSS, grid and keyboard focus"
```

---

### Task 8: README with usage instructions

**Files:**
- Create: `README.md`

**Interfaces:**
- Consumes: behaviour from Tasks 1–7
- Produces: instructions that are usable without follow-up questions

- [ ] **Step 1: Write the README**

Content: requirements (Node ≥ 20), `npm install`, creating an album (`src/photos/<name>/` with images, optional `info.json` with `title`/`description`, optional `captions.json` with `alt`/`caption` per file), `npm run build`, `npm run serve`, uploading `_site` via FTP/SFTP/rsync to your own web space, a note on `noindex` and that GPS data is read but not delivered, and a note that images are processed on the first build and later builds use the cache.

- [ ] **Step 2: Check the instructions against reality**

Run: `grep -n "photos" README.md && npm run build`
Expected: the README mentions `src/photos/`; the build succeeds

- [ ] **Step 3: Commit**

```bash
git add README.md && git commit -m "docs: README with album convention and deployment"
```

---

## Self-review

- Spec coverage: albums/categories (T5, T6), captions (T5, T6), EXIF (T3, T6), GPS without display (T3, T5, T6), responsive images + AVIF (T4), accessibility (T6, T7), vanilla CSS (T7), noindex + own web space (T1, T6, T8), build/cache (T1), order/`_` prefix/empty albums/subfolders (T5)
- Review focus: all five cases have a task with a test (see the list above)
- Interfaces: `buildPicture(image, opts)` is defined in T4 and used that way in T6/T7; `Photo`/`Album` are defined only in T5 and read in T6; `assertTemplatesDoNotUseGps` is defined in T5 and wired up in T6
