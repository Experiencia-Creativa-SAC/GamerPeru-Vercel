import { CatalogDomainError } from "./types";

export const STORY_COMPARISON_READ_ONLY = "STORY_COMPARISON_READ_ONLY";

export function assertStoryEditableDuringRollback(
  revisions: Iterable<{ blocks: unknown } | null | undefined>
): void {
  for (const revision of revisions) {
    if (
      Array.isArray(revision?.blocks) &&
      revision.blocks.some(
        (block: unknown) =>
          block !== null &&
          typeof block === "object" &&
          "type" in block &&
          block.type === "product_comparison"
      )
    ) {
      throw new CatalogDomainError(
        "Esta historia contiene una comparación de productos. Podrás editarla cuando vuelva la versión compatible con ese bloque.",
        STORY_COMPARISON_READ_ONLY,
        409
      );
    }
  }
}
