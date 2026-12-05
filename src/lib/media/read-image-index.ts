import "server-only";
import { cache } from "react";
import { publicEnv } from "@/config/public-env";
import {
  IMAGE_INDEX_KEY,
  IMAGE_INDEX_MAX_BYTES,
  INDEX_ROW_BYTES,
  PRODUCTION_MEDIA_ORIGIN,
} from "./public-image-variants";

export function imageIndexOrigin(): string | null {
  const cdn = publicEnv.NEXT_PUBLIC_CDN_URL.replace(/\/+$/, "");
  if (cdn === PRODUCTION_MEDIA_ORIGIN) return cdn;
  // Production only reads the configured public bucket. Allow a local fixture CDN for Playwright.
  if (process.env.PLAYWRIGHT_TEST === "1" && /^http:\/\/127\.0\.0\.1:\d+$/.test(cdn)) return cdn;
  return null;
}

export const readImageIndex = cache(async (origin: string | null): Promise<string> => {
  if (!origin) return "";
  try {
    const response = await fetch(`${origin}/${IMAGE_INDEX_KEY}`, {
      next: { revalidate: 300 },
      // Older Workers compatibility dates reject `error` before sending the request.
      // A manual redirect also fails closed because only an OK response is accepted.
      redirect: "manual",
      signal: AbortSignal.timeout(1500),
    });
    const length = Number(response.headers.get("content-length"));
    if (
      !response.ok ||
      !Number.isInteger(length) ||
      length <= 0 ||
      length > IMAGE_INDEX_MAX_BYTES ||
      length % INDEX_ROW_BYTES
    ) {
      await response.body?.cancel();
      return "";
    }
    const bytes = await response.arrayBuffer();
    return bytes.byteLength === length ? Buffer.from(bytes).toString("base64") : "";
  } catch {
    return "";
  }
});
