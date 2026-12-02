import { readFile, readdir } from "node:fs/promises";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import exifr from "exifr";
import queueImage, { generateHTML } from "@11ty/eleventy-img";

export const IMG_URL_PATH = "/img/";
export const WIDTHS = [400, 800, 1200, 1600];
export const FORMATS = ["avif", "webp", "jpeg"];

const CAMERA_NAME_PATTERN = /^(img|dsc|dscn|pxl|dji|gopr|mvimg|screenshot)[-_ ]?\d+$/i;
const DIGITS_ONLY = /^\d+$/;

function withoutExtension(filename) {
  const dot = filename.lastIndexOf(".");
  return dot === -1 ? filename : filename.slice(0, dot);
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function albumTitleFromSlug(slug) {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map(capitalize)
    .join(" ");
}

export function photoSlugFromFilename(filename) {
  return withoutExtension(filename);
}

function toNumber(value) {
  const n = typeof value === "number" ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

function formatDate(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric" });
}

function formatCamera(make, model) {
  const parts = [make, model].filter(Boolean).map((p) => String(p).trim());
  return [...new Set(parts)].join(" ") || null;
}

function formatAperture(value) {
  const n = toNumber(value);
  return n === null ? null : `f/${Math.round(n * 10) / 10}`;
}

function formatShutter(value) {
  const n = toNumber(value);
  if (n === null || n <= 0) return null;
  if (n < 1) return `1/${Math.round(1 / n)} s`;
  return `${Math.round(n * 10) / 10} s`;
}

function formatFocalLength(value) {
  const n = toNumber(value);
  return n === null ? null : `${Math.round(n)} mm`;
}

export function displayExif(raw) {
  if (!raw) return {};
  const fields = {
    date: formatDate(raw.DateTimeOriginal ?? raw.CreateDate),
    camera: formatCamera(raw.Make, raw.Model),
    lens: raw.LensModel ? String(raw.LensModel).trim() : null,
    aperture: formatAperture(raw.FNumber),
    shutter: formatShutter(raw.ExposureTime),
    iso: toNumber(raw.ISO),
    focalLength: formatFocalLength(raw.FocalLength),
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
}

export function pluckGps(raw) {
  if (!raw) return null;
  const lat = toNumber(raw.latitude);
  const lon = toNumber(raw.longitude);
  if (lat === null || lon === null) return null;
  return { lat, lon };
}

export async function readExif(filePath) {
  try {
    return await exifr.parse(filePath, { gps: true });
  } catch (error) {
    console.warn(`Cannot read EXIF for ${filePath}: ${error.message}`);
    return null;
  }
}

export function altTextFromFilename(filename, position, total, albumTitle) {
  const readable = withoutExtension(filename).replace(/[-_]+/g, " ").trim();
  const compact = readable.replace(/ /g, "");
  if (compact === "" || DIGITS_ONLY.test(compact) || CAMERA_NAME_PATTERN.test(compact)) {
    return `Photo ${position} of ${total} in album ${albumTitle}`;
  }
  return capitalize(readable);
}

export async function buildImageMetadata(filePath, outputDir) {
  return queueImage(filePath, {
    widths: WIDTHS,
    formats: FORMATS,
    outputDir,
    urlPath: IMG_URL_PATH,
    cacheOptions: { duration: "30d" },
  });
}

export function buildPicture(image, opts = {}) {
  const attributes = {};
  if (opts.alt !== undefined) attributes.alt = opts.alt;
  if (opts.sizes) attributes.sizes = opts.sizes;
  if (opts.className) attributes.class = opts.className;
  attributes.loading = opts.loading ?? "lazy";
  attributes.decoding = "async";
  if (opts.fetchPriority) attributes.fetchpriority = opts.fetchPriority;
  return generateHTML(image, attributes);
}

const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".tif", ".tiff", ".avif", ".webp"]);

const memo = new Map();

export function resetAlbumsCache() {
  memo.clear();
}

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.warn(`Cannot read ${file}, using the default: ${error.message}`);
    }
    return fallback;
  }
}

async function loadAlbum(dir, slug, imgOutputDir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (error) {
    console.warn(`Cannot read album ${slug}: ${error.message}`);
    return null;
  }

  const files = entries
    .filter((e) => e.isFile() && IMAGE_EXTENSIONS.has(path.extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  if (files.length === 0) return null;

  const info = asObject(await readJson(path.join(dir, "info.json"), {}));
  const captions = asObject(await readJson(path.join(dir, "captions.json"), {}));
  const title = typeof info.title === "string" && info.title.trim() ? info.title.trim() : albumTitleFromSlug(slug);
  const description = typeof info.description === "string" ? info.description.trim() : "";

  const photos = [];
  for (const filename of files) {
    const file = path.join(dir, filename);
    const position = photos.length + 1;
    const entry = asObject(captions[filename]);
    try {
      const raw = await readExif(file);
      const image = await buildImageMetadata(file, imgOutputDir);
      photos.push({
        albumSlug: slug,
        filename,
        slug: photoSlugFromFilename(filename),
        href: `/albums/${slug}/${photoSlugFromFilename(filename)}/`,
        alt: typeof entry.alt === "string" && entry.alt.trim()
          ? entry.alt.trim()
          : altTextFromFilename(filename, position, files.length, title),
        caption: typeof entry.caption === "string" ? entry.caption.trim() : "",
        exif: displayExif(raw),
        gps: pluckGps(raw),
        image,
      });
    } catch (error) {
      console.warn(`Skipped image ${file}: ${error.message}`);
    }
  }

  if (photos.length === 0) return null;

  photos.forEach((photo, i) => {
    const prev = photos[i - 1] ?? null;
    const next = photos[i + 1] ?? null;
    photo.prevHref = prev ? prev.href : null;
    photo.nextHref = next ? next.href : null;
    photo.prevLabel = prev ? `Previous photo: ${prev.alt}` : null;
    photo.nextLabel = next ? `Next photo: ${next.alt}` : null;
  });

  return {
    slug,
    title,
    description,
    href: `/albums/${slug}/`,
    count: photos.length,
    cover: photos[0],
    photos,
  };
}

export async function loadAlbums(options = {}) {
  const photosDir = path.resolve(options.photosDir ?? process.env.GALLERY_PHOTOS_DIR ?? "src/photos");
  const imgOutputDir = options.imgOutputDir ?? process.env.GALLERY_IMG_OUTPUT_DIR ?? "_site/img";
  const key = `${photosDir}|${imgOutputDir}`;
  if (!memo.has(key)) {
    memo.set(key, scanAlbums(photosDir, imgOutputDir));
  }
  return memo.get(key);
}

async function scanAlbums(photosDir, imgOutputDir) {
  let entries;
  try {
    entries = await readdir(photosDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const slugs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith("_"))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  const albums = [];
  for (const slug of slugs) {
    const album = await loadAlbum(path.join(photosDir, slug), slug, imgOutputDir);
    if (album) albums.push(album);
  }
  return albums;
}

export async function loadPhotos(options = {}) {
  const albums = await loadAlbums(options);
  return albums.flatMap((album) => album.photos);
}

export function assertTemplatesDoNotUseGps(templatesDir) {
  const hits = [];
  for (const file of njkFiles(templatesDir)) {
    if (/\bgps\b/.test(readFileSync(file, "utf8"))) hits.push(file);
  }
  if (hits.length > 0) {
    throw new Error(`Templates must not reference gps (GPS is never published): ${hits.join(", ")}`);
  }
}

function njkFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...njkFiles(full));
    else if (entry.name.endsWith(".njk")) found.push(full);
  }
  return found;
}
