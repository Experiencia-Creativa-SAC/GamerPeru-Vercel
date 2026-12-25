"use server";

import { revalidateStorefrontCatalog } from "@/lib/catalog/catalog-cache";
import { getVerifiedAuthContext, type PermissionName } from "@/lib/auth/rbac";
import { mapDomainErrorToUi } from "./error-mapping";
import {
  CatalogDomainError,
  CatalogIdempotencyConflictError,
  CatalogReplayIntegrityError,
} from "./types";
import {
  discardProductStoryDraft,
  publishProductStory,
  saveProductStoryDraft,
  StoryLifecycleIntegrityError,
  StoryStaleWriteError,
  unpublishProductStory,
  type PublishProductStoryInput,
  type SaveProductStoryDraftInput,
  type StoryMutationResult,
  type StoryPointerMutationInput,
} from "./story-service";
import { StoryValidationError, type StoryValidationIssue } from "./story-validation";
import { searchStoryRelatedProducts, type AdminStoryRelatedProductOption } from "./story-reader";
import { readComparisonProducts } from "@/lib/catalog/product-comparison-reader";
import type { ComparisonProduct } from "@/lib/catalog/product-comparison";
import { MAX_COMPARISON_ALTERNATIVES } from "@/lib/catalog/product-comparison-schema";

export interface StoryActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
  fieldErrors?: StoryValidationIssue[];
  currentDraftRevisionId?: string | null;
  currentPublishedRevisionId?: string | null;
}

function unauthorizedResult(
  status: "UNAUTHENTICATED" | "ERROR"
): StoryActionResult<StoryMutationResult> {
  if (status === "ERROR") {
    return {
      success: false,
      error: "El servicio de autorización no está disponible en este momento.",
      code: "AUTHORIZATION_UNAVAILABLE",
    };
  }
  return {
    success: false,
    error: "Debes iniciar sesión con una cuenta de personal autorizada.",
    code: "AUTHENTICATION_REQUIRED",
  };
}

function forbiddenResult(): StoryActionResult<StoryMutationResult> {
  return {
    success: false,
    error: "No tienes permisos para realizar esta operación de historia.",
    code: "FORBIDDEN",
  };
}

function mapStoryError(error: unknown): StoryActionResult<StoryMutationResult> {
  if (error instanceof StoryValidationError) {
    return {
      success: false,
      error: "Revisa los campos señalados antes de continuar.",
      code: error.code,
      fieldErrors: error.issues,
    };
  }
  if (error instanceof StoryStaleWriteError) {
    return {
      success: false,
      error:
        "La historia cambió desde que abriste el editor. Recarga la versión actual antes de continuar.",
      code: error.code,
      currentDraftRevisionId: error.currentDraftRevisionId,
      currentPublishedRevisionId: error.currentPublishedRevisionId,
    };
  }
  if (error instanceof StoryLifecycleIntegrityError) {
    return {
      success: false,
      error: "No se pudo verificar de forma segura el estado actual de la historia.",
      code: error.code,
    };
  }
  if (
    error instanceof CatalogIdempotencyConflictError ||
    error instanceof CatalogReplayIntegrityError
  ) {
    const mapped = mapDomainErrorToUi(error);
    return { success: false, ...mapped };
  }
  if (error instanceof CatalogDomainError) {
    switch (error.code) {
      case "PRODUCT_NOT_FOUND":
        return {
          success: false,
          error: "El producto solicitado no existe.",
          code: error.code,
        };
      case "PRODUCT_STORY_NOT_FOUND":
      case "STORY_DRAFT_NOT_FOUND":
      case "STORY_PUBLISHED_REVISION_NOT_FOUND":
        return {
          success: false,
          error: "No se encontró la revisión de historia requerida para esta operación.",
          code: error.code,
        };
      case "STORY_INVALID_REQUEST":
        return {
          success: false,
          error: "La solicitud de historia no tiene una estructura válida.",
          code: error.code,
        };
      case "STORY_NOT_RENDERABLE":
        return {
          success: false,
          error: "La historia no puede renderizarse completamente y no puede publicarse.",
          code: error.code,
        };
      case "STORY_EDITOR_UPGRADE_REQUIRED":
        return { success: false, error: error.message, code: error.code };
      case "FORBIDDEN":
        return forbiddenResult();
    }
  }
  return {
    success: false,
    error: "Ocurrió un error inesperado al procesar la historia.",
    code: "UNKNOWN_ERROR",
  };
}

async function runStoryAction<TInput>(
  permission: PermissionName,
  input: TInput,
  operation: (
    input: TInput,
    options: {
      authContext: Awaited<ReturnType<typeof getVerifiedAuthContext>> & { status: "READY" };
    }
  ) => Promise<StoryMutationResult>,
  revalidatePublicPath: boolean
): Promise<StoryActionResult<StoryMutationResult>> {
  const authContext = await getVerifiedAuthContext();
  if (authContext.status !== "READY") {
    return unauthorizedResult(authContext.status);
  }
  if (!authContext.permissions.has(permission)) {
    return forbiddenResult();
  }

  try {
    const result = await operation(input, { authContext });
    if (revalidatePublicPath) {
      revalidateStorefrontCatalog();
    }
    return { success: true, data: result };
  } catch (error) {
    return mapStoryError(error);
  }
}

export async function saveProductStoryDraftAction(
  input: SaveProductStoryDraftInput
): Promise<StoryActionResult<StoryMutationResult>> {
  return runStoryAction("catalog:manage", input, saveProductStoryDraft, false);
}

export async function discardProductStoryDraftAction(
  input: StoryPointerMutationInput
): Promise<StoryActionResult<StoryMutationResult>> {
  return runStoryAction("catalog:manage", input, discardProductStoryDraft, false);
}

export async function publishProductStoryAction(
  input: PublishProductStoryInput
): Promise<StoryActionResult<StoryMutationResult>> {
  return runStoryAction("catalog:publish", input, publishProductStory, true);
}

export async function unpublishProductStoryAction(
  input: StoryPointerMutationInput
): Promise<StoryActionResult<StoryMutationResult>> {
  return runStoryAction("catalog:publish", input, unpublishProductStory, true);
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function searchStoryRelatedProductsAction(
  productIdOrInput: string | { productId: string; query: string; comparison?: boolean },
  queryParam?: string
): Promise<StoryActionResult<AdminStoryRelatedProductOption[]>> {
  const authContext = await getVerifiedAuthContext();
  if (authContext.status !== "READY") {
    return unauthorizedResult(authContext.status) as unknown as StoryActionResult<
      AdminStoryRelatedProductOption[]
    >;
  }
  if (!authContext.permissions.has("catalog:manage")) {
    return forbiddenResult() as unknown as StoryActionResult<AdminStoryRelatedProductOption[]>;
  }

  const productId =
    typeof productIdOrInput === "string" ? productIdOrInput : productIdOrInput?.productId;
  const rawQuery =
    typeof productIdOrInput === "string" ? (queryParam ?? "") : (productIdOrInput?.query ?? "");

  if (typeof productId !== "string" || !UUID_REGEX.test(productId)) {
    return {
      success: false,
      error: "Identificador de producto inválido.",
      code: "STORY_INVALID_REQUEST",
    };
  }

  const trimmedQuery = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 100) : "";

  try {
    const results = await searchStoryRelatedProducts(productId, trimmedQuery, {
      authContext,
      ...(typeof productIdOrInput !== "string" && productIdOrInput?.comparison === true
        ? { comparison: true }
        : {}),
    });
    return { success: true, data: results };
  } catch (error) {
    if (error instanceof CatalogDomainError) {
      return {
        success: false,
        error: error.message,
        code: error.code,
      };
    }
    return {
      success: false,
      error: "Ocurrió un error inesperado al buscar productos relacionados.",
      code: "UNKNOWN_ERROR",
    };
  }
}

export async function readStoryComparisonAction(
  productId: string,
  alternatives: string[]
): Promise<StoryActionResult<ComparisonProduct[]>> {
  const auth = await getVerifiedAuthContext();
  if (auth.status !== "READY")
    return { success: false, error: "Inicia sesión para consultar el catálogo." };
  if (!auth.permissions.has("catalog:manage"))
    return { success: false, error: "No tienes permisos para consultar el catálogo." };
  if (
    typeof productId !== "string" ||
    !UUID_REGEX.test(productId) ||
    !Array.isArray(alternatives) ||
    alternatives.length > MAX_COMPARISON_ALTERNATIVES ||
    alternatives.some((id) => typeof id !== "string" || !UUID_REGEX.test(id))
  )
    return { success: false, error: "Revisa la selección de productos." };

  try {
    const data = await readComparisonProducts(
      [...new Set([productId, ...alternatives])],
      productId
    );
    return { success: true, data };
  } catch {
    return { success: false, error: "No se pudieron cargar los datos de la comparación." };
  }
}
