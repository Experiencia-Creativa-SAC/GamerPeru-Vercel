export const BOOK_PATH = "/libro-de-reclamaciones";
export const BOOK_ADMIN_PATH = "/admin/libro-de-reclamaciones";

export function isComplaintsPath(url: string) {
  try {
    const path = new URL(url, "https://gamerperu.com").pathname;
    return [BOOK_PATH, BOOK_ADMIN_PATH, "/api" + BOOK_PATH, "/api" + BOOK_ADMIN_PATH].some(
      (prefix) => path === prefix || path.startsWith(prefix + "/")
    );
  } catch {
    return false;
  }
}
