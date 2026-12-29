import type { Metadata } from "next";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { notFound } from "next/navigation";
import { z } from "zod";
import Link from "@/components/app-link";
import { ArticleContent } from "@/components/blog/article-content";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { readBlogEditor } from "@/lib/blog/admin-reader";
import styles from "../../blog.module.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const metadata: Metadata = {
  title: "Vista previa privada | Blog",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function BlogPreview({ params }: { params: Promise<{ articleId: string }> }) {
  const id = z
    .string()
    .uuid()
    .safeParse((await params).articleId);
  if (!id.success) notFound();
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("blog:edit")) notFound();
  const editor = await readBlogEditor(id.data);
  if (!editor) notFound();

  return (
    <div className={styles.workspace}>
      <div className={styles.previewHeader}>
        <Link href={"/admin/blog/" + editor.articleId} className={styles.back}>
          <ArrowLeft size={17} aria-hidden="true" /> Volver al editor
        </Link>
        <span className={styles.badge}>
          <LockKeyhole size={14} aria-hidden="true" /> Vista previa privada
        </span>
      </div>
      <ArticleContent
        article={editor.document}
        media={editor.media}
        catalog={editor.products.filter((item) => item.visibleInCatalog)}
        preview
      />
    </div>
  );
}
