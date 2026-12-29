import "server-only";

export const privateBookHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

export function bookRequestOrigin(request: Request, allowNativeForm = false) {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  const own = new URL(request.url).origin;
  const expected =
    process.env.NODE_ENV === "production" && configured ? new URL(configured).origin : own;
  const origin = request.headers.get("origin");
  const isShopWww = expected === "https://gamerperu.com" && origin === "https://www.gamerperu.com";
  const site = request.headers.get("sec-fetch-site");
  if ((origin === expected || isShopWww) && site !== "cross-site") return true;

  // The no-referrer policy sets Origin to null for a native form navigation.
  // Only browser-provided, same-origin document navigation may use this path.
  return (
    allowNativeForm &&
    origin === "null" &&
    site === "same-origin" &&
    request.headers.get("sec-fetch-mode") === "navigate" &&
    request.headers.get("sec-fetch-dest") === "document"
  );
}

export async function boundedText(request: Request, maxBytes = 75_000) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "",
    read = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return text + decoder.decode();
      read += chunk.value.byteLength;
      if (read > maxBytes) {
        void reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}
