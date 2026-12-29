import { notFound } from "next/navigation";
import { BlogArchivePage, blogArchiveMetadata } from "@/components/blog/archive-page";
import { parseBlogPage } from "@/lib/blog/paths";

export const revalidate = 3600;
export function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ page: string }> };

async function currentPage(params: Props["params"]) {
  const page = parseBlogPage((await params).page);
  if (!page || page < 2) notFound();
  return page;
}

export async function generateMetadata({ params }: Props) {
  return blogArchiveMetadata(await currentPage(params));
}

export default async function BlogPage({ params }: Props) {
  return <BlogArchivePage page={await currentPage(params)} />;
}
