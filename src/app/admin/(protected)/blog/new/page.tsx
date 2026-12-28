import { randomUUID } from "node:crypto";
import { BlogEditor } from "../blog-editor";

export default function NewBlogArticle() {
  return <BlogEditor articleId={randomUUID()} canPublish={false} />;
}
