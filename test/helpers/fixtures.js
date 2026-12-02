import path from "node:path";
import sharp from "sharp";

export async function makePhoto(dir, name, options = {}) {
  const { width = 2000, height = 1400, exif } = options;
  const target = path.join(dir, name);
  let image = sharp({
    create: { width, height, channels: 3, background: "#88a0b8" },
  });
  if (exif) image = image.withExif(exif);
  await image.jpeg({ quality: 80 }).toFile(target);
  return target;
}
