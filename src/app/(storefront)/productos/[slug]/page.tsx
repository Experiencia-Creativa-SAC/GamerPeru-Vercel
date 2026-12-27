import { productMetadata, renderProductPage } from "./product-page";

type Props = { params: Promise<{ slug: string }> };

export const revalidate = 3600;
export const generateStaticParams = () => [];

export async function generateMetadata({ params }: Props) {
  return productMetadata((await params).slug);
}

export default async function ProductPage({ params }: Props) {
  return renderProductPage((await params).slug);
}
