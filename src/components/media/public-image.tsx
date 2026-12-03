"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { preload } from "react-dom";
import Image, { getImageProps } from "next/image";
import type { ImageProps } from "next/image";
import { decodeImageIndex, responsivePhotoSrcSet } from "@/lib/media/public-image-variants";

const ImageIndex = createContext<{
  origin: string;
  rows: ReturnType<typeof decodeImageIndex>;
} | null>(null);

export function PublicImageProvider({
  origin,
  encoded,
  children,
}: {
  origin: string | null;
  encoded: string;
  children: ReactNode;
}) {
  const index = useMemo(
    () => (origin && encoded ? { origin, rows: decodeImageIndex(encoded) } : null),
    [origin, encoded]
  );
  return <ImageIndex.Provider value={index}>{children}</ImageIndex.Provider>;
}

export default function PublicImage(props: ImageProps) {
  const index = useContext(ImageIndex);
  const srcSet =
    index &&
    typeof props.src === "string" &&
    !props.unoptimized &&
    !props.loader &&
    !props.onLoadingComplete &&
    (!props.placeholder || props.placeholder === "empty")
      ? responsivePhotoSrcSet(props.src, index.rows, index.origin)
      : undefined;
  if (!srcSet) return <Image {...props} unoptimized={props.loader ? props.unoptimized : true} />;
  return <ResponsiveImage key={String(props.src)} image={props} srcSet={srcSet} />;
}

function ResponsiveImage({ image, srcSet }: { image: ImageProps; srcSet: string }) {
  const [fallback, setFallback] = useState(false);
  const element = useRef<HTMLImageElement>(null);
  const { props } = getImageProps({ ...image, unoptimized: true });
  const sizes = image.sizes ?? (image.fill ? "100vw" : `${props.width}px`);
  useEffect(() => {
    // An eager candidate can fail before React attaches the error listener.
    const img = element.current;
    if (img?.currentSrc && img.complete && img.naturalWidth === 0) setFallback(true);
  }, [srcSet]);
  if (fallback) return <Image {...image} unoptimized />;
  if (image.preload || image.priority) {
    preload(props.src, {
      as: "image",
      imageSrcSet: srcSet,
      imageSizes: sizes,
      fetchPriority: image.fetchPriority,
    });
  }
  // Next supplies the visual and sizing styles; only the browser's source selection is replaced.
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img {...props} ref={element} sizes={sizes} srcSet={srcSet} onError={() => setFallback(true)} />
  );
}
