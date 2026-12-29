import { notFound } from "next/navigation";
import { BlogArchivePage, blogArchiveMetadata } from "@/components/blog/archive-page";
import { BLOG_CATEGORIES, isBlogCategory } from "@/lib/blog/categories";

export const revalidate = 3600;
export function generateStaticParams() {
  return BLOG_CATEGORIES.map((slug) => ({ slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  if (!isBlogCategory(slug)) notFound();
  return blogArchiveMetadata(1, slug);
}

export default async function BlogCategory({ params }: Props) {
  const { slug } = await params;
  if (!isBlogCategory(slug)) notFound();
  return <BlogArchivePage page={1} category={slug} />;
}
