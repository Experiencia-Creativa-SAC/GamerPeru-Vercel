import { ChevronLeft, ChevronRight, FileText, Plus } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import Link from "@/components/app-link";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { listBlogArticles } from "@/lib/blog/admin-reader";
import { BLOG_CATEGORIES, blogCategoryLabels, blogStatusLabels } from "@/lib/blog/categories";
import styles from "./blog.module.css";

const time = new Intl.DateTimeFormat("es-PE", { dateStyle: "medium", timeZone: "America/Lima" });

export default async function BlogIndex({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const auth = await getVerifiedAuthContext();
  if (auth.status === "UNAUTHENTICATED") redirect("/auth/login?redirect=%2Fadmin%2Fblog");
  if (auth.status !== "READY" || !auth.permissions.has("blog:edit")) notFound();
  const { filters, rows, hasNext } = await listBlogArticles(await searchParams);
  const filtered = Boolean(filters.category ?? filters.status);
  const hrefFor = (page: number) => {
    const params = new URLSearchParams();
    if (filters.category) params.set("category", filters.category);
    if (filters.status) params.set("status", filters.status);
    if (page > 1) params.set("page", String(page));
    return "/admin/blog" + (params.size ? "?" + params.toString() : "");
  };
  return (
    <div className={styles.workspace}>
      <header className={styles.pageHead}>
        <div>
          <h1>Blog</h1>
          <p>Gestiona los artículos y las revisiones editoriales de GamerPerú.</p>
        </div>
        <Link href="/admin/blog/new" className={styles.primary}>
          <Plus size={17} aria-hidden="true" /> Nuevo artículo
        </Link>
      </header>
      {(filtered || rows.length > 0) && (
        <form action="/admin/blog" className={styles.filters}>
          <label>
            Categoría
            <select name="category" defaultValue={filters.category ?? ""}>
              <option value="">Todas las categorías</option>
              {BLOG_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {blogCategoryLabels[category]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Estado
            <select name="status" defaultValue={filters.status ?? ""}>
              <option value="">Todos los estados</option>
              {Object.entries(blogStatusLabels).map(([status, label]) => (
                <option key={status} value={status}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={styles.secondary}>
            Filtrar
          </button>
          {filtered && (
            <Link href="/admin/blog" className={styles.textButton}>
              Limpiar
            </Link>
          )}
        </form>
      )}
      {rows.length ? (
        <ul className={styles.articleList} aria-label="Artículos">
          {rows.map(({ id, slug, status, title, author, category, hasDraft, touchedAt }) => (
            <li key={id}>
              <Link href={"/admin/blog/" + id} className={styles.articleRow}>
                <span className={styles.articleIcon}>
                  <FileText size={20} aria-hidden="true" />
                </span>
                <span className={styles.articleName}>
                  <strong>{title}</strong>
                  <small>{slug}</small>
                </span>
                <span className={styles.articleMeta}>
                  {blogCategoryLabels[category]}
                  {author ? " · " + author : ""}
                </span>
                <span className={styles.articleMeta}>{time.format(touchedAt)}</span>
                <span className={styles.badge} data-status={status}>
                  {blogStatusLabels[status]}
                  {status === "PUBLISHED" && hasDraft ? " · Cambios en borrador" : ""}
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <section className={styles.empty}>
          <span className={styles.articleIcon}>
            <FileText size={27} aria-hidden="true" />
          </span>
          <h2>
            {filtered || filters.page > 1 ? "No encontramos artículos" : "Todavía no hay artículos"}
          </h2>
          <p>
            {filtered || filters.page > 1
              ? "Cambia los filtros para ver otras publicaciones."
              : "Crea un borrador para empezar a preparar la primera publicación."}
          </p>
          <Link
            className={styles.secondary}
            href={filtered || filters.page > 1 ? "/admin/blog" : "/admin/blog/new"}
          >
            {filtered || filters.page > 1 ? "Ver todos los artículos" : "Crear primer artículo"}
          </Link>
        </section>
      )}
      {(filters.page > 1 || hasNext) && (
        <nav className={styles.pager} aria-label="Páginas de artículos">
          {filters.page > 1 && (
            <Link className={styles.secondary} href={hrefFor(filters.page - 1)}>
              <ChevronLeft size={16} aria-hidden="true" /> Anterior
            </Link>
          )}
          <span>Página {filters.page}</span>
          {hasNext && (
            <Link className={styles.secondary} href={hrefFor(filters.page + 1)}>
              Siguiente <ChevronRight size={16} aria-hidden="true" />
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
