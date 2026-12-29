import { StorefrontShell } from "@/components/navigation/storefront-shell";
import { AppDocument, documentMetadata } from "../document";

export const metadata = { ...documentMetadata, referrer: "no-referrer" as const };

export default function EditorialLayout({ children }: { children: React.ReactNode }) {
  // A document boundary keeps the store's SDK instances out of editorial URLs and search.
  return (
    <AppDocument>
      <StorefrontShell>{children}</StorefrontShell>
    </AppDocument>
  );
}
