import * as Sentry from "@sentry/nextjs";
import { sentryBeforeSend } from "@/lib/observability/sentry-sanitize";

const SENTRY_DSN = process.env.NEXT_PUBLIC_SENTRY_DSN ?? process.env.SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    sendDefaultPii: false,
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    environment: process.env.NODE_ENV ?? "development",
    beforeBreadcrumb(breadcrumb) {
      return JSON.stringify(breadcrumb).includes("api.telegram.org/bot") ? null : breadcrumb;
    },
    beforeSendTransaction(event) {
      const route = (event.transaction ?? "") + " " + (event.request?.url ?? "");
      if (
        /\/(soporte\/|admin\/consultas|api\/inngest)/.test(route) ||
        JSON.stringify(event).includes("api.telegram.org/bot")
      )
        return null;
      return event;
    },
    beforeSend: sentryBeforeSend,
  });
}
