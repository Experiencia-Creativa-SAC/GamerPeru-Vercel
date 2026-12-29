import { BlogArchivePage, blogArchiveMetadata } from "@/components/blog/archive-page";

export const revalidate = 3600;

export function generateMetadata() {
  return blogArchiveMetadata(1);
}

export default function BlogHome() {
  return <BlogArchivePage page={1} />;
}
