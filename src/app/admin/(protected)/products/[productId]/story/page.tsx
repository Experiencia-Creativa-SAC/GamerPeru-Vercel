import React from "react";
import { notFound } from "next/navigation";
import Link from "@/components/app-link";
import { AdminForbidden } from "@/components/admin/admin-forbidden";
import { getAdminProductStory } from "@/lib/admin/catalog/story-reader";
import { CatalogDomainError } from "@/lib/admin/catalog/types";
import { STORY_COMPARISON_READ_ONLY } from "@/lib/admin/catalog/story-rollback-guard";
import { getVerifiedAuthContext } from "@/lib/auth/rbac";
import { StoryBuilder } from "./story-builder-client";

export const dynamic = "force-dynamic";

interface ProductStoryPageProps {
  params: Promise<{
    productId: string;
  }>;
}

export default async function ProductStoryPage({ params }: ProductStoryPageProps) {
  const authContext = await getVerifiedAuthContext();
  if (authContext.status !== "READY" || !authContext.permissions.has("catalog:manage")) {
    return (
      <AdminForbidden email={authContext.status === "READY" ? authContext.email : undefined} />
    );
  }

  const { productId } = await params;
  let story;
  try {
    story = await getAdminProductStory(productId, { authContext });
  } catch (error) {
    if (error instanceof CatalogDomainError && error.code === "PRODUCT_NOT_FOUND") {
      notFound();
    }
    if (error instanceof CatalogDomainError && error.code === STORY_COMPARISON_READ_ONLY) {
      return (
        <section aria-labelledby="story-read-only-heading">
          <h1 id="story-read-only-heading">Historia en modo de solo lectura</h1>
          <p>{error.message}</p>
          <Link href={`/admin/products/${productId}`}>Volver al producto</Link>
        </section>
      );
    }
    throw error;
  }

  const canPublish = authContext.permissions.has("catalog:publish");

  return <StoryBuilder initialStory={story} canPublish={canPublish} />;
}
