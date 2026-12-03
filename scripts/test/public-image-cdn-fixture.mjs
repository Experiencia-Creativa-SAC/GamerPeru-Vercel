import { createServer } from "node:http";
import sharp from "sharp";
import { packIndex } from "../catalog/prepare-responsive-images.mjs";
import {
  IMAGE_INDEX_KEY,
  photoId,
  photoLookupKey,
  variantKey,
} from "../../src/lib/media/public-image-variants.ts";

const photos = [
  "products/mouse-pro-mod-01/variant-black.png",
  "products/mouse-pro-mod-02/variant-black.png",
];
const pixels = Buffer.alloc(1200 * 900 * 3);
for (let i = 0, noise = 1234; i < pixels.length; i++) {
  noise = (Math.imul(noise, 1664525) + 1013904223) | 0;
  pixels[i] = noise >>> 24;
}
const input = () => sharp(pixels, { raw: { width: 1200, height: 900, channels: 3 } });
const original = await input().png().toBuffer();
const small = await input().resize({ width: 320 }).webp().toBuffer();
const medium = await input().resize({ width: 768 }).webp().toBuffer();
const full = await input().webp().toBuffer();
const index = packIndex(
  Object.fromEntries(
    photos.map((photo) => [photoLookupKey(...photoId(photo)), { widths: [320, 768, 1200, 0] }])
  )
);

createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname.slice(1);
  let body;
  let type = "image/webp";
  if (path === IMAGE_INDEX_KEY) {
    body = index;
    type = "application/octet-stream";
  } else if (path.startsWith("products/") && path.endsWith(".png")) {
    body = original;
    type = "image/png";
  } else if (path === variantKey(photos[0], 320)) body = small;
  else if (path === variantKey(photos[0], 768)) body = medium;
  else if (path === variantKey(photos[0], "full")) body = full;
  if (!body) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "Content-Type": type, "Content-Length": body.length });
  response.end(request.method === "HEAD" ? undefined : body);
}).listen(3091, "127.0.0.1");
