import { notFound } from "next/navigation";
import { z } from "zod";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { readBlogEditor } from "@/lib/blog/admin-reader";
import { BlogEditor } from "../blog-editor";

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ articleId: string }>;
}) {
  const id = z
    .string()
    .uuid()
    .safeParse((await params).articleId);
  if (!id.success) notFound();
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY" || !auth.permissions.has("blog:edit")) notFound();
  const snapshot = await readBlogEditor(id.data);
  if (!snapshot) notFound();
  return (
    <BlogEditor
      key={snapshot.articleId}
      articleId={snapshot.articleId}
      snapshot={snapshot}
      canPublish={auth.permissions.has("blog:publish")}
    />
  );
}
