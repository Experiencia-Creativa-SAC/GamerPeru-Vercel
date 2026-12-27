import { productMetadata, renderProductPage } from "../../product-page";

type Props = { params: Promise<{ slug: string; selection: string }> };

export const revalidate = 3600;
export const generateStaticParams = () => [];

export async function generateMetadata({ params }: Props) {
  const { slug, selection } = await params;
  return productMetadata(slug, selection);
}

export default async function ProductVariantPage({ params }: Props) {
  const { slug, selection } = await params;
  return renderProductPage(slug, selection);
}
