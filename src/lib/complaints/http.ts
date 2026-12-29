import "server-only";

export const privateBookHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

export function bookRequestOrigin(request: Request) {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  const own = new URL(request.url).origin;
  const expected =
    process.env.NODE_ENV === "production" && configured ? new URL(configured).origin : own;
  const origin = request.headers.get("origin");
  const isShopWww = expected === "https://gamerperu.com" && origin === "https://www.gamerperu.com";
  return (
    (origin === expected || isShopWww) && request.headers.get("sec-fetch-site") !== "cross-site"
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
