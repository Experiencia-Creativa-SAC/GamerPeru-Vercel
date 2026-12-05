import handler from "./.open-next/worker.js";
import { legacyImageResponse } from "./src/lib/media/legacy-image-request.ts";

export { DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js";

export default {
  fetch(request, env, ctx) {
    const response = legacyImageResponse(request) ?? handler.fetch(request, env, ctx);
    if (
      env.RELEASE_VERSION?.id &&
      request.headers.get("x-gamerperu-release-probe") === "image-delivery"
    ) {
      return identifyRelease(response, env.RELEASE_VERSION.id);
    }
    return response;
  },
};

async function identifyRelease(response, version) {
  const result = await response;
  const identified = new Response(result.body, result);
  identified.headers.set("x-gamerperu-worker-version", version);
  identified.headers.set("Cache-Control", "private, no-store");
  return identified;
}
