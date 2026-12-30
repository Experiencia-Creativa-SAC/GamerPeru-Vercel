import { mediaUploadsSweep } from "@/lib/inngest/functions/media-uploads-sweep";
import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import { inventoryReservationExpirationJob } from "@/lib/inngest/functions/inventory-expiration";
import { aiResearchJob } from "@/lib/inngest/functions/ai-research-job";
import { aiResearchDispatchReconciliation } from "@/lib/inngest/functions/ai-research-dispatch-reconciliation";
import { aiResearchLeaseRecovery } from "@/lib/inngest/functions/ai-research-lease-recovery";
import { complaintsMail } from "@/lib/inngest/functions/complaints-mail";
import { outboxEmailDispatcher } from "@/lib/inngest/functions/outbox-dispatcher";

/**
 * Gamer Perú — Inngest Serving Endpoint
 *
 * Exposes durable background functions to Inngest daemon / cloud executor.
 */
export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    mediaUploadsSweep,
    inventoryReservationExpirationJob,
    aiResearchJob,
    aiResearchDispatchReconciliation,
    aiResearchLeaseRecovery,
    outboxEmailDispatcher,
    complaintsMail,
  ],
});
