import { StorefrontShell } from "@/components/navigation/storefront-shell";
import { AppDocument, documentMetadata } from "../document";

export const metadata = documentMetadata;

// A separate root forces a new document before any private path becomes visible to scripts.
export default function PrivateStorefrontLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppDocument>
      <StorefrontShell>{children}</StorefrontShell>
    </AppDocument>
  );
}
