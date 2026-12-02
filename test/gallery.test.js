import { test } from "node:test";
import assert from "node:assert/strict";
import { albumTitleFromSlug, photoSlugFromFilename, altTextFromFilename, displayExif, pluckGps } from "../src/_lib/gallery.js";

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
  assert.equal(e.date, "1 May 2024");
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

test("alt text for purely numeric file names gives position and album", () => {
  assert.equal(altTextFromFilename("001.jpg", 1, 2, "Alpha"), "Photo 1 of 2 in album Alpha");
  assert.equal(altTextFromFilename("00012.JPG", 4, 9, "Beta"), "Photo 4 of 9 in album Beta");
});
