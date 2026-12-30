import "server-only";
import { AuthenticationRequiredError, ForbiddenError, requirePermission } from "@/lib/auth/rbac";
import { bookRequestOrigin, privateBookHeaders } from "./http";

export function bookJson(payload: unknown, status = 200) {
  return Response.json(payload, { status, headers: privateBookHeaders });
}

export async function authorizeBook(
  request: Request,
  permission: "complaints:manage" | "complaints:export",
  handle: (actor: string) => Promise<Response>
) {
  if (!bookRequestOrigin(request))
    return bookJson({ message: "Solicitud de origen no autorizado." }, 403);
  try {
    const auth = await requirePermission(permission);
    return await handle(auth.authUserId);
  } catch (error) {
    if (error instanceof AuthenticationRequiredError)
      return bookJson({ message: "Inicia sesión." }, 401);
    if (error instanceof ForbiddenError)
      return bookJson({ message: "No tienes permiso para esta operación." }, 403);
    return bookJson(
      {
        message: "No pudimos completar la operación. Comprueba el expediente antes de reintentar.",
      },
      503
    );
  }
}
