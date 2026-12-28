import type { Metadata } from "next";
import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Blog | Administración",
  robots: { index: false, follow: false },
};

export default async function BlogLayout({ children }: { children: React.ReactNode }) {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("blog:edit")) return <AdminForbidden />;
  return children;
}
