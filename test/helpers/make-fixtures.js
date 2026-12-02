import fs from "node:fs/promises";
import path from "node:path";
import { makePhoto } from "./fixtures.js";

const target = "test/fixtures/site";

await fs.mkdir(path.join(target, "alpha"), { recursive: true });
await fs.mkdir(path.join(target, "beta-2024"), { recursive: true });

await makePhoto(path.join(target, "alpha"), "001.jpg", {
  width: 2000,
  height: 1400,
  exif: {
    IFD0: { Make: "TestCam", Model: "X1" },
    IFD2: { DateTimeOriginal: "2024:05:01 10:00:00", FNumber: "2.8", ISO: "400" },
  },
});
await makePhoto(path.join(target, "alpha"), "002.jpg", { width: 1600, height: 1200 });
await makePhoto(path.join(target, "alpha"), "003.jpg", { width: 1600, height: 1200 });
await makePhoto(path.join(target, "beta-2024"), "001.jpg", { width: 1200, height: 900 });

await fs.writeFile(
  path.join(target, "alpha", "captions.json"),
  JSON.stringify({ "002.jpg": { alt: "Beach at low tide", caption: "First morning" } }, null, 2),
);

console.log("Fixtures written to", target);
