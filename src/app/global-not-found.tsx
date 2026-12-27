import NotFound from "./(storefront)/not-found";
import { AppDocument } from "./document";

// Preserve the storefront's 404 for URLs that match none of the root layouts.
export default function GlobalNotFound() {
  return (
    <AppDocument>
      <NotFound />
    </AppDocument>
  );
}
