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

async function createAlbum(album, names) {
  const dir = path.join(root, "photos", album);
  await fs.mkdir(dir, { recursive: true });
  for (const name of names) await makePhoto(dir, name, { width: 800, height: 600 });
  return dir;
}

test("albums come from folders, alphabetically, with title and count", async () => {
  await createAlbum("alpha", ["001.jpg", "002.jpg", "003.jpg"]);
  await createAlbum("beta-2024", ["001.jpg"]);

  const albums = await loadAlbums(opts());

  assert.deepEqual(albums.map((a) => a.slug), ["alpha", "beta-2024"]);
  assert.equal(albums[0].title, "Alpha");
  assert.equal(albums[1].title, "Beta 2024");
  assert.equal(albums[0].href, "/albums/alpha/");
  assert.equal(albums[0].count, 3);
  assert.equal(albums[1].count, 1);
});

test("photos are sorted by file name, the first one is the cover", async () => {
  await createAlbum("alpha", ["010.jpg", "002.jpg", "001b.jpg"]);

  const [album] = await loadAlbums(opts());

  assert.deepEqual(album.photos.map((p) => p.filename), ["001b.jpg", "002.jpg", "010.jpg"]);
  assert.equal(album.cover.filename, "001b.jpg");
  assert.equal(album.photos[1].href, "/albums/alpha/002/");
  assert.equal(album.photos[1].slug, "002");
});

test("subfolders and non-image files in an album are ignored", async () => {
  const dir = await createAlbum("alpha", ["001.jpg"]);
  await fs.mkdir(path.join(dir, "subfolder"), { recursive: true });
  await makePhoto(path.join(dir, "subfolder"), "002.jpg", { width: 800, height: 600 });
  await fs.writeFile(path.join(dir, "note.txt"), "not an image");

  const [album] = await loadAlbums(opts());

  assert.deepEqual(album.photos.map((p) => p.filename), ["001.jpg"]);
});

test("folders starting with an underscore and empty albums are skipped", async () => {
  await createAlbum("alpha", ["001.jpg"]);
  await createAlbum("_drafts", ["001.jpg"]);
  await fs.mkdir(path.join(root, "photos", "empty"), { recursive: true });

  const albums = await loadAlbums(opts());

  assert.deepEqual(albums.map((a) => a.slug), ["alpha"]);
});

test("captions.json provides alt and caption, the fallback applies otherwise", async (t) => {
  const dir = await createAlbum("alpha", ["001.jpg", "002.jpg"]);
  await fs.writeFile(path.join(dir, "captions.json"),
    JSON.stringify({ "002.jpg": { alt: "Beach at low tide", caption: "First morning" } }));

  const [album] = await loadAlbums(opts());

  assert.equal(album.photos[1].alt, "Beach at low tide");
  assert.equal(album.photos[1].caption, "First morning");
  assert.equal(album.photos[0].caption, "");
  assert.equal(album.photos[0].alt, "Photo 1 of 2 in album Alpha");

  const second = await createAlbum("beta", ["beach-low-tide.jpg", "IMG_9999.jpg"]);
  await fs.writeFile(path.join(second, "captions.json"), "{ broken");

  const warn = t.mock.method(console, "warn", () => {});
  resetAlbumsCache();
  const [beta] = (await loadAlbums(opts())).filter((a) => a.slug === "beta");
  assert.equal(beta.photos[0].alt, "Beach low tide");
  assert.equal(beta.photos[1].alt, "Photo 2 of 2 in album Beta");
  assert.ok(warn.mock.callCount() >= 1);
});

test("previous and next links are missing at the ends", async () => {
  await createAlbum("alpha", ["001.jpg", "002.jpg", "003.jpg"]);
  await createAlbum("solo", ["001.jpg"]);

  const albums = await loadAlbums(opts());
  const [alpha, solo] = albums;

  assert.equal(alpha.photos[0].prevHref, null);
  assert.equal(alpha.photos[0].nextHref, "/albums/alpha/002/");
  assert.equal(alpha.photos[1].prevHref, "/albums/alpha/001/");
  assert.equal(alpha.photos[2].nextHref, null);
  assert.equal(alpha.photos[0].nextLabel, "Next photo: Photo 2 of 3 in album Alpha");
  assert.equal(alpha.photos[1].prevLabel, "Previous photo: Photo 1 of 3 in album Alpha");

  assert.equal(solo.photos[0].prevHref, null);
  assert.equal(solo.photos[0].nextHref, null);
});

test("a missing photos directory yields an empty list", async () => {
  const albums = await loadAlbums(opts());
  assert.deepEqual(albums, []);
});

test("loadPhotos returns all photos in album order", async () => {
  await createAlbum("alpha", ["001.jpg", "002.jpg"]);
  await createAlbum("beta", ["001.jpg"]);

  const photos = await loadPhotos(opts());

  assert.deepEqual(photos.map((p) => `${p.albumSlug}/${p.filename}`),
    ["alpha/001.jpg", "alpha/002.jpg", "beta/001.jpg"]);
});

test("loadAlbums scans each directory only once", async () => {
  await createAlbum("alpha", ["001.jpg"]);

  const first = await loadAlbums(opts());
  const second = await loadAlbums(opts());

  assert.equal(first, second);
});

test("templates must not reference gps", async () => {
  const templates = path.join(root, "templates");
  await fs.mkdir(templates, { recursive: true });
  await fs.writeFile(path.join(templates, "clean.njk"), "<img alt=\"{{ photo.alt }}\">");
  assert.doesNotThrow(() => assertTemplatesDoNotUseGps(templates));

  await fs.writeFile(path.join(templates, "leak.njk"), "<dd>{{ photo.gps.lat }}</dd>");
  assert.throws(() => assertTemplatesDoNotUseGps(templates), /gps/);
});

test("unexpected JSON content in info.json and captions.json does not abort", async (t) => {
  const dir = await createAlbum("alpha", ["001.jpg"]);
  await fs.writeFile(path.join(dir, "info.json"), "null");
  await fs.writeFile(path.join(dir, "captions.json"), "null");
  t.mock.method(console, "warn", () => {});

  const [album] = await loadAlbums(opts());

  assert.equal(album.title, "Alpha");
  assert.equal(album.description, "");
  assert.equal(album.photos[0].alt, "Photo 1 of 1 in album Alpha");
  assert.equal(album.photos[0].caption, "");
});
