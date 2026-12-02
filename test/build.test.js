import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { buildSite } from "./helpers/build.js";
import { makePhoto } from "./helpers/fixtures.js";

let out;
before(async () => {
  out = await fs.mkdtemp(path.join(os.tmpdir(), "gallery-"));
  await buildSite({ photosDir: "test/fixtures/site", outDir: out });
});

const read = (file) => fs.readFile(path.join(out, file), "utf8");

test("builds a home page with lang=en and noindex", async () => {
  const html = await read("index.html");
  assert.match(html, /<html lang="en"/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
});

test("home page lists albums with title, count and link", async () => {
  const html = await read("index.html");
  assert.match(html, /href="\/albums\/alpha\/"/);
  assert.match(html, /Alpha/);
  assert.match(html, /3 photos/);
  assert.match(html, /href="\/albums\/beta-2024\/"/);
  assert.match(html, /Beta 2024/);
});

test("album page shows all photos with captions and links", async () => {
  const html = await read("albums/alpha/index.html");
  assert.equal((html.match(/<figure/g) || []).length, 3);
  assert.match(html, /href="\/albums\/alpha\/001\/"/);
  assert.match(html, /href="\/albums\/alpha\/003\/"/);
  assert.match(html, /<figcaption>First morning<\/figcaption>/);
});

test("first grid image loads eagerly, the rest lazily", async () => {
  const html = await read("albums/alpha/index.html");
  const images = html.match(/<img[^>]*>/g) || [];
  assert.match(images[0], /loading="eager"/);
  assert.match(images[0], /fetchpriority="high"/);
  assert.match(images[1], /loading="lazy"/);
});

test("photo page shows image, caption and capture data", async () => {
  const html = await read("albums/alpha/001/index.html");
  assert.match(html, /<h1>Photo 1 of 3 in album Alpha<\/h1>/);
  assert.match(html, /<dl class="exif">/);
  assert.match(html, /TestCam X1/);
  assert.match(html, /2024/);
  assert.match(html, /href="\/albums\/alpha\/"/);
  const images = html.match(/<img[^>]*>/g) || [];
  assert.equal(images.length, 1);
  assert.match(images[0], /loading="eager"/);
});

test("photo page without EXIF shows no empty EXIF block", async () => {
  const html = await read("albums/alpha/002/index.html");
  assert.match(html, /<h1>First morning<\/h1>/);
  assert.doesNotMatch(html, /<dl class="exif">/);
  assert.match(html, /href="\/albums\/alpha\/001\/"/);
  assert.match(html, /href="\/albums\/alpha\/003\/"/);
});

test("neighbour links are missing at the ends", async () => {
  const first = await read("albums/alpha/001/index.html");
  assert.doesNotMatch(first, /Previous photo/);
  assert.match(first, /Next photo/);

  const last = await read("albums/alpha/003/index.html");
  assert.match(last, /Previous photo/);
  assert.doesNotMatch(last, /Next photo/);

  const solo = await read("albums/beta-2024/001/index.html");
  assert.doesNotMatch(solo, /Previous photo/);
  assert.doesNotMatch(solo, /Next photo/);
});

test("robots.txt disallows everything for all bots", async () => {
  const txt = await read("robots.txt");
  assert.match(txt, /User-agent: \*/);
  assert.match(txt, /Disallow: \//);
});

test("no page contains coordinates", async () => {
  const all = ["index.html", "albums/alpha/index.html", "albums/alpha/001/index.html", "albums/alpha/002/index.html"];
  for (const file of all) {
    const html = await read(file);
    assert.doesNotMatch(html, /latitude|longitude/i, file);
  }
});

test("an empty photos directory shows a notice instead of an error", async () => {
  const emptyOut = await fs.mkdtemp(path.join(os.tmpdir(), "gallery-empty-"));
  await buildSite({ photosDir: "test/fixtures/empty", outDir: emptyOut });
  const html = await fs.readFile(path.join(emptyOut, "index.html"), "utf8");
  assert.match(html, /No albums yet/);
});

test("CSS includes a focus ring, reduced motion and a grid", async () => {
  const css = await read("assets/style.css");
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(css, /outline:\s*(none|0)\b/);
  assert.match(css, /grid-template-columns:\s*repeat\(auto-fill/);
});

test("skip link comes before the header", async () => {
  const html = await read("index.html");
  assert.ok(html.indexOf("skip-link") < html.indexOf("<header"));
});

test("every grid image has alt text", async () => {
  const html = await read("albums/alpha/index.html");
  const images = html.match(/<img[^>]*>/g) || [];
  assert.equal(images.length, 3);
  for (const img of images) assert.match(img, /alt="[^"]+"/);
});

test("singular and plural are correct", async () => {
  const html = await read("index.html");
  assert.match(html, /<span class="album-count">3 photos<\/span>/);
  assert.match(html, /<span class="album-count">1 photo<\/span>/);
  assert.doesNotMatch(html, /1 photos/);
});

test("file names with spaces and umlauts produce reachable pages", async () => {
  const photos = await fs.mkdtemp(path.join(os.tmpdir(), "gallery-names-"));
  const album = path.join(photos, "special");
  await fs.mkdir(album, { recursive: true });
  await makePhoto(album, "IMG 1234.JPG", { width: 900, height: 600 });
  await makePhoto(album, "grüße.jpg", { width: 900, height: 600 });

  const target = await fs.mkdtemp(path.join(os.tmpdir(), "gallery-names-out-"));
  await buildSite({ photosDir: photos, outDir: target });

  const html = await fs.readFile(path.join(target, "albums", "special", "index.html"), "utf8");
  assert.match(html, /href="\/albums\/special\/grüße\/"/);
  assert.match(html, /href="\/albums\/special\/IMG 1234\/"/);
  assert.match(html, /alt="Grüße"/);
  for (const page of ["grüße", "IMG 1234"]) {
    await fs.access(path.join(target, "albums", "special", page, "index.html"));
  }
});
