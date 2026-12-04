import handler from "./.open-next/worker.js";
import { legacyImageResponse } from "./src/lib/media/legacy-image-request.ts";

export { DOQueueHandler, DOShardedTagCache } from "./.open-next/worker.js";

export default {
  fetch(request, env, ctx) {
    return legacyImageResponse(request) ?? handler.fetch(request, env, ctx);
  },
};
