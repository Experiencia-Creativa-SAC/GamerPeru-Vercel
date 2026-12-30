import { notFound } from "next/navigation";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { ComplaintsDesk } from "./complaints-desk";

export const dynamic = "force-dynamic";

export default async function ComplaintsAdmin() {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("complaints:manage")) notFound();
  return (
    <ComplaintsDesk
      canExport={auth.permissions.has("complaints:export")}
      backupKey={crypto.randomUUID()}
    />
  );
}
