import { getEmailConfig } from "@/lib/email/config";
import {
  claimComplaintMail,
  enqueueComplaintDeadlineAlerts,
  sendClaimedComplaintMail,
} from "@/lib/complaints/mail";
import { inngest } from "../client";

export const complaintsMail = inngest.createFunction(
  {
    id: "complaints-mail",
    name: "Correo del Libro de Reclamaciones",
    concurrency: { limit: 1 },
    triggers: [{ cron: "*/5 * * * *" }],
  },
  async ({ step }) => {
    if (process.env.GP_COMPLAINTS_MAIL_ENABLED !== "true" || !getEmailConfig())
      return { enabled: false };
    const claimed = await step.run("claim-complaints-mail", claimComplaintMail);
    for (const row of claimed)
      await step.run("send-" + row.id, () => sendClaimedComplaintMail(row));
    await step.run("find-complaint-deadlines", async () => {
      await enqueueComplaintDeadlineAlerts();
    });
    return { count: claimed.length };
  }
);
