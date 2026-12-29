"use server";

import { ZodError } from "zod";
import {
  AuthenticationRequiredError,
  AuthorizationUnavailableError,
  ForbiddenError,
} from "@/lib/auth/rbac";
import { searchBlogProducts } from "./admin-reader";
import {
  archiveBlogArticle,
  BlogEditorialError,
  publishBlogArticle,
  saveBlogDraft,
} from "./service";
import type { blogMutationSchema, saveBlogDraftSchema } from "./contract";
import type { z } from "zod";

async function result<T>(operation: () => Promise<T>) {
  try {
    return { ok: true as const, data: await operation() };
  } catch (error) {
    if (error instanceof BlogEditorialError) return { ok: false as const, error: error.message };
    if (error instanceof AuthenticationRequiredError || error instanceof ForbiddenError)
      return { ok: false as const, error: "Tu cuenta no tiene permiso para esta operación." };
    if (error instanceof AuthorizationUnavailableError)
      return { ok: false as const, error: "No se pudo verificar tu acceso. Inténtalo nuevamente." };
    if (error instanceof ZodError)
      return { ok: false as const, error: "Revisa los campos señalados antes de continuar." };
    return {
      ok: false as const,
      error: "No se pudo confirmar el resultado. Reintenta la misma operación.",
    };
  }
}

export async function saveBlogDraftAction(input: z.input<typeof saveBlogDraftSchema>) {
  return result(() => saveBlogDraft(input));
}

export async function publishBlogArticleAction(input: z.input<typeof blogMutationSchema>) {
  return result(() => publishBlogArticle(input));
}

export async function archiveBlogArticleAction(input: z.input<typeof blogMutationSchema>) {
  return result(() => archiveBlogArticle(input));
}

export async function searchBlogProductsAction(query: string) {
  return result(() => searchBlogProducts(query));
}
