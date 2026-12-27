import { StorefrontAnalytics } from "@/components/analytics/storefront-analytics";
import { StorefrontShell } from "@/components/navigation/storefront-shell";
import { AppDocument, documentMetadata } from "../document";

export const metadata = documentMetadata;

// Keep GA4 on search and checkout. A new document keeps the recording SDK out of both.
export default function RecordingExcludedLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppDocument>
      <StorefrontShell>
        {children}
        <StorefrontAnalytics />
      </StorefrontShell>
    </AppDocument>
  );
}
