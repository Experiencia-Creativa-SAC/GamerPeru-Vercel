import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { mediaListSchema } from "@/lib/admin/media/library-contract";
import { readMediaLibrary } from "@/lib/admin/media/library-reader";
import { MediaLibrary } from "./media-library";

export const dynamic = "force-dynamic";

export default async function AdminMediaPage() {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("catalog:manage"))
    return <AdminForbidden email={auth.status === "READY" ? auth.email : undefined} />;
  return <MediaLibrary initial={await readMediaLibrary(mediaListSchema.parse({}), undefined)} />;
}
