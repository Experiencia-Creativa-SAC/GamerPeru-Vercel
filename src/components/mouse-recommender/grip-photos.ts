import type { MouseGrip } from "@/lib/mouse-recommender/model";

export const GRIP_PHOTOS = {
  palm: "/recomendador/agarres/palm.webp",
  claw: "/recomendador/agarres/claw.webp",
  fingertip: "/recomendador/agarres/fingertip.webp",
} satisfies Record<MouseGrip, string>;
