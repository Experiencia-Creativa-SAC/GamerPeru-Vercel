import { validSignature, recordMailEvent } from "@/lib/support/resend-events";

const limit = 128 * 1024;
function result(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const secret = process.env.SUPPORT_RESEND_WEBHOOK_SECRET;
  if (!secret) return result(503);
  if (!request.headers.has("svix-signature")) return result(401);
  if (Number(request.headers.get("content-length")) > limit) return result(413);
  const reader = request.body?.getReader();
  if (!reader) return result(400);
  try {
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        void reader.cancel().catch(() => {});
        return result(413);
      }
      chunks.push(value);
    }
    const body = Buffer.concat(chunks);
    if (!validSignature(request.headers, body, secret)) return result(401);
    let payload: unknown;
    try {
      payload = JSON.parse(body.toString("utf8"));
    } catch {
      return result(400);
    }
    return result(await recordMailEvent(request.headers.get("svix-id")!, payload));
  } catch {
    return result(503);
  } finally {
    reader.releaseLock();
  }
}
