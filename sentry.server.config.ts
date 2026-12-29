import { isComplaintsPath } from "@/lib/complaints/paths";
import * as Sentry from "@sentry/nextjs";
import { sentryBeforeSend } from "@/lib/observability/sentry-sanitize";

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN ?? process.env.SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: false,
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    environment: process.env.NODE_ENV ?? "development",
    beforeSend: sentryBeforeSend,
    beforeSendTransaction: (event) =>
      isComplaintsPath(event.request?.url ?? event.transaction ?? "") ? null : event,
  });
}
