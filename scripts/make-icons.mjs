// Draws the personalOS mark (a weight plate seen from the front) and writes the
// PNG sizes an installable app needs. Run with: npm run icons
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const INK = "#15171b";
const PLATE = "#ffffff";
const HUB = "#c8102e";

// `pad` shrinks the drawing inside the tile. Maskable icons get cropped to a circle or
// rounded square by the phone, so their artwork must stay in the middle 80%.
function mark(size, pad) {
  const c = size / 2;
  const r = (size * (1 - pad * 2)) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <rect width="${size}" height="${size}" fill="${INK}"/>
  <circle cx="${c}" cy="${c}" r="${r * 0.9}" fill="none" stroke="${PLATE}" stroke-width="${r * 0.2}"/>
  <circle cx="${c}" cy="${c}" r="${r * 0.52}" fill="none" stroke="${PLATE}" stroke-width="${r * 0.07}" opacity="0.55"/>
  <circle cx="${c}" cy="${c}" r="${r * 0.2}" fill="${HUB}"/>
</svg>`;
}

async function png(path, size, pad) {
  await sharp(Buffer.from(mark(size, pad))).png().toFile(path);
  console.log("wrote", path);
}

await mkdir("public/icons", { recursive: true });
await png("public/icons/icon-192.png", 192, 0.1);
await png("public/icons/icon-512.png", 512, 0.1);
await png("public/icons/icon-maskable-512.png", 512, 0.22);
await png("public/icons/apple-touch-icon.png", 180, 0.1);
await writeFile("public/favicon.svg", mark(64, 0.06));
console.log("wrote public/favicon.svg");
