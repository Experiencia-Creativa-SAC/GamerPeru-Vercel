import { inngest } from "../client";
import { dispatchSupport, reconcileSupportMail } from "@/lib/support/delivery";
export const supportDispatcher = inngest.createFunction(
  { id: "support-inbox-delivery", concurrency: { limit: 1 }, triggers: [{ cron: "*/2 * * * *" }] },
  async ({ step }) => {
    await step.run("support-deliveries", dispatchSupport);
    if (
      process.env.SUPPORT_RESEND_STATUS_POLL === "true" &&
      !process.env.SUPPORT_RESEND_WEBHOOK_SECRET
    )
      await step.run("support-delivery-status", reconcileSupportMail);
  }
);
