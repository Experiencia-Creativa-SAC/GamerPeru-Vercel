import { StorefrontClarity } from "@/components/analytics/storefront-clarity";
import { StorefrontAnalytics } from "@/components/analytics/storefront-analytics";
import { StorefrontShell } from "@/components/navigation/storefront-shell";
import { AppDocument, documentMetadata } from "../document";

export const metadata = documentMetadata;

export default function StorefrontLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppDocument>
      <StorefrontShell>
        {children}
        <StorefrontAnalytics />
        <StorefrontClarity />
      </StorefrontShell>
    </AppDocument>
  );
}
