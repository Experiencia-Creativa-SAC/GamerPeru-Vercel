import type { ImageLoaderProps } from "next/image";

export function isCatalogPhotoKey(key: string): boolean {
  return /^(?:products|catalog)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:webp|png|jpe?g)$/i.test(
    key
  );
}

export default function staticImageLoader({ src, width }: ImageLoaderProps): string {
  const base = process.env.NEXT_PUBLIC_CDN_URL?.replace(/\/+$/, "");
  if (!base || !src.startsWith(base + "/")) return src;
  const key = src.slice(base.length + 1);
  if (!isCatalogPhotoKey(key)) return src;
  const size = width <= 320 ? "320" : width <= 768 ? "768" : "full";
  if (size === "full" && key.endsWith(".webp")) return src;
  return `/fotos/${size}/${key}`;
}
