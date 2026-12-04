import type { ImageLoaderProps } from "next/image";

export function isCatalogPhotoKey(key: string): boolean {
  return /^(?:products|catalog)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:webp|png|jpe?g)$/i.test(
    key
  );
}

export default function staticImageLoader({ src }: ImageLoaderProps): string {
  return src;
}
