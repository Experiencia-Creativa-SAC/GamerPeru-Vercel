import type { NextRequest } from "next/server";
import { serve } from "inngest/next";
import { supportDispatcher, supportInngest } from "@/lib/inngest/functions/support";

const handler = serve({
  client: supportInngest,
  functions: [supportDispatcher],
  serveOrigin: "https://gamerperu.com",
  servePath: "/api/inngest/support",
});

async function handle(request: NextRequest) {
  if (process.env.SUPPORT_INNGEST_ENABLED !== "true" || !process.env.INNGEST_SIGNING_KEY) {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  // In-band sync authenticates the caller in the SDK before returning the function manifest.
  if (
    request.method === "PUT" &&
    (request.headers.get("x-inngest-sync-kind") !== "in_band" ||
      (process.env.INNGEST_ALLOW_IN_BAND_SYNC ?? "true") !== "true")
  ) {
    return new Response(null, { status: 403 });
  }
  return handler(request, undefined);
}

export { handle as GET, handle as POST, handle as PUT };
