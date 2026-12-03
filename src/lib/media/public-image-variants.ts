export const PRODUCTION_MEDIA_ORIGIN = "https://cdn.gamerperu.com";
export const IMAGE_INDEX_KEY = "responsive/v1/index.bin";
export const IMAGE_INDEX_MAX_BYTES = 512 * 1024;
export const PUBLIC_PHOTO_PREFIXES = [
  "products/",
  "catalog/",
  "home/images/",
  "home/posters/",
  "reviews/photos/",
];

export function isPublicPhotoKey(key: string): boolean {
  return (
    key.length <= 500 &&
    PUBLIC_PHOTO_PREFIXES.some((prefix) => key.startsWith(prefix)) &&
    /^(?:[a-z\d_-]+\/)+[a-z\d_-]+\.(?:webp|png|jpe?g)$/i.test(key)
  );
}

export function variantKey(key: string, size: 320 | 768 | "full"): string {
  return `responsive/v1/${size}/${key}.webp`;
}

// The two hashes identify entries in the public index without transmitting image paths in every
// page. The publisher omits collisions. URLs are always constructed from the original key itself.
export function photoId(key: string): readonly [number, number] {
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) {
    const byte = key.charCodeAt(i);
    left = Math.imul(left ^ byte, 0x01000193);
    right = Math.imul(right ^ (byte + i), 0x85ebca77);
  }
  return [left >>> 0, right >>> 0];
}

export type PhotoWidths = readonly [small: number, medium: number, full: number, original: number];
export const INDEX_ROW_BYTES = 16;

export function photoLookupKey(left: number, right: number): string {
  return `${left}:${right}`;
}

export function decodeImageIndex(encoded: string): Map<string, PhotoWidths> {
  const rows = new Map<string, PhotoWidths>();
  if (!encoded || encoded.length > Math.ceil(IMAGE_INDEX_MAX_BYTES / 3) * 4) return rows;
  try {
    const binary = atob(encoded);
    if (binary.length % INDEX_ROW_BYTES) return rows;
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const data = new DataView(bytes.buffer);
    for (let i = 0; i < data.byteLength; i += INDEX_ROW_BYTES) {
      rows.set(photoLookupKey(data.getUint32(i), data.getUint32(i + 4)), [
        data.getUint16(i + 8),
        data.getUint16(i + 10),
        data.getUint16(i + 12),
        data.getUint16(i + 14),
      ]);
    }
  } catch {
    return new Map();
  }
  return rows;
}

export function responsivePhotoSrcSet(
  source: string,
  index: ReadonlyMap<string, PhotoWidths>,
  origin = PRODUCTION_MEDIA_ORIGIN
): string | undefined {
  if (!source.startsWith(`${origin}/`)) return;
  const key = source.slice(origin.length + 1);
  if (!isPublicPhotoKey(key)) return;
  const widths = index.get(photoLookupKey(...photoId(key)));
  if (!widths) return;
  const [small, medium, full, original] = widths;
  if (small > 320 || medium > 768 || (!full && !original)) return;
  const candidates = new Map<number, string>();
  // Keep the original if resizing would not make it smaller in pixels.
  if (full) candidates.set(full, `${origin}/${variantKey(key, "full")}`);
  if (medium) candidates.set(medium, `${origin}/${variantKey(key, 768)}`);
  if (small) candidates.set(small, `${origin}/${variantKey(key, 320)}`);
  if (original) candidates.set(original, source);
  if (candidates.size === 1 && candidates.get(original) === source) return;
  return [...candidates]
    .sort(([a], [b]) => a - b)
    .map(([width, url]) => `${url} ${width}w`)
    .join(", ");
}
