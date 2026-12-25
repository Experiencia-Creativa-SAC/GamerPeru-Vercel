import { z } from "zod";
import { SafeString } from "@/lib/validation/safe-string";

export const MAX_COMPARISON_ALTERNATIVES = 3;
export const MAX_COMPARISON_ROWS = 20;

export function productComparisonSchema(text = SafeString) {
  const uuid = z
    .string()
    .uuid()
    .transform((id) => id.toLowerCase());
  const model = z.object({ variantId: uuid.optional(), note: text(1, 220).optional() }).strict();
  return z
    .object({
      enabled: z.boolean(),
      title: text(1, 200).optional(),
      current: model,
      alternatives: z.array(model.extend({ productId: uuid })).max(MAX_COMPARISON_ALTERNATIVES),
      fields: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)).max(MAX_COMPARISON_ROWS),
    })
    .strict()
    .superRefine((value, ctx) => {
      const ids = value.alternatives.map(({ productId }) => productId);
      if (new Set(ids).size !== ids.length)
        ctx.addIssue({ code: "custom", path: ["alternatives"], message: "No repitas productos." });
      if (new Set(value.fields).size !== value.fields.length)
        ctx.addIssue({ code: "custom", path: ["fields"], message: "No repitas características." });
    });
}

export const ProductComparisonPayloadSchema = productComparisonSchema();
export type ProductComparisonPayload = z.infer<typeof ProductComparisonPayloadSchema>;
