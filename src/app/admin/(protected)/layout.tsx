import React from "react";
import { redirect } from "next/navigation";
import { getVerifiedAuthContext, hasAdminShellAccess } from "@/lib/auth/rbac";
import { AdminShell } from "@/components/admin/admin-shell";
import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { AdminError } from "@/components/admin/admin-error";
import { getAdminIdentity } from "@/lib/admin/staff/identity";
import { PublicImageProvider } from "@/components/media/public-image";
import { imageIndexOrigin, readImageIndex } from "@/lib/media/read-image-index";

export const dynamic = "force-dynamic";

export default async function AdminProtectedLayout({ children }: { children: React.ReactNode }) {
  const authContext = await getVerifiedAuthContext();

  if (authContext.status === "UNAUTHENTICATED") {
    redirect("/auth/login?redirect=%2Fadmin");
  }

  if (authContext.status === "ERROR") {
    return <AdminError />;
  }

  if (!hasAdminShellAccess(authContext)) {
    return <AdminForbidden email={authContext.email} />;
  }

  const imageOrigin = imageIndexOrigin();
  const [identity, images] = await Promise.all([
    getAdminIdentity(authContext.authUserId, authContext.email),
    readImageIndex(imageOrigin),
  ]);

  return (
    <PublicImageProvider origin={imageOrigin} encoded={images}>
      <AdminShell authContext={authContext} identity={identity}>
        {children}
      </AdminShell>
    </PublicImageProvider>
  );
}
