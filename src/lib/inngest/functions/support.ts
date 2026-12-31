import { inngest } from "../client";
import { dispatchSupport, reconcileSupportMail } from "@/lib/support/delivery";
export const supportDispatcher = inngest.createFunction(
  { id: "support-inbox-delivery", concurrency: { limit: 1 }, triggers: [{ cron: "*/2 * * * *" }] },
  async ({ step }) => {
    await step.run("support-deliveries", dispatchSupport);
    await step.run("support-delivery-status", reconcileSupportMail);
  }
);
