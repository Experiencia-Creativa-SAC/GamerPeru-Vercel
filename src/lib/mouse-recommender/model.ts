export const MOUSE_RECOMMENDER_PATH = "/herramientas/recomendador-de-mouses";
export const MOUSE_CATALOG_ENDPOINT = "/api/herramientas/mouses";
export const MOUSE_CATALOG_MAX_AGE_SECONDS = 300;
export const MOUSE_CATALOG_REFRESH_RETRY_SECONDS = 2;

export type MouseGrip = "palm" | "claw" | "fingertip";
export type MouseHand = "left" | "right";
export type MouseShape = "symmetrical" | "ergonomic";
export type GamePreference = "tactical" | "tracking" | "mixed";

export const GRIP_LABELS: Record<MouseGrip, string> = {
  palm: "Palm",
  claw: "Claw",
  fingertip: "Fingertip",
};

export const SHAPE_LABELS: Record<MouseShape, string> = {
  symmetrical: "Simétrica",
  ergonomic: "Ergonómica",
};

export interface MouseAnswers {
  handLengthCm: number | null;
  grip: MouseGrip | null;
  hand: MouseHand | null;
  game: GamePreference | null;
  prefersLight: boolean;
  maxWeightGrams: number | null;
  shape: MouseShape | null;
  budgetCents: number | null;
}

export interface MouseWeight {
  grams: number;
  tolerance: number | null;
  status: "verified" | "recorded" | "conflict";
  /** Strict limits require a documented upper bound for the mouse as used. */
  comparableUpperBound: number | null;
  note?: string;
}

export interface MouseOffer {
  id: string;
  modelKey: string;
  model: string;
  brand: string;
  variant: string;
  href: string;
  image: string;
  priceCents: number;
  inStock: boolean;
  weight: MouseWeight | null;
  shape: { value: MouseShape; verified: boolean } | null;
  dimensions: { label: string; verified: boolean } | null;
  /** Only editorially verified, model-specific usage evidence may appear here. */
  fit?: {
    hands?: MouseHand[];
    grips?: MouseGrip[];
    handRange?: { min: number; max: number; grip: MouseGrip };
    guidance?: string;
  };
}

export interface MouseCatalogSnapshot {
  readAt: number;
  offers: MouseOffer[];
}

export function isFreshMouseSnapshot(readAt: number, now = Date.now()): boolean {
  const age = now - readAt;
  return Number.isFinite(age) && age >= -30_000 && age < MOUSE_CATALOG_MAX_AGE_SECONDS * 1000;
}
