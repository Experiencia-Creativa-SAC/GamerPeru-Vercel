import { notFound } from "next/navigation";
import { BlogArchivePage, blogArchiveMetadata } from "@/components/blog/archive-page";
import { isBlogCategory } from "@/lib/blog/categories";
import { parseBlogPage } from "@/lib/blog/paths";

export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ slug: string; page: string }> };

async function selection(params: Props["params"]) {
  const { slug, page: raw } = await params;
  const page = parseBlogPage(raw);
  if (!isBlogCategory(slug) || !page || page < 2) notFound();
  return { category: slug, page };
}

export async function generateMetadata({ params }: Props) {
  const { category, page } = await selection(params);
  return blogArchiveMetadata(page, category);
}

export default async function BlogCategoryPage({ params }: Props) {
  return <BlogArchivePage {...await selection(params)} />;
}
