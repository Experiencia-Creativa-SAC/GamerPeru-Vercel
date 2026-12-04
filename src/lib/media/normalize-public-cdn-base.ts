export function normalizePublicCdnBase(value: string): string {
  const base = value.trim().replace(/\/+$/, "");
  return base === "https://media.gamerperu.com" ? "https://cdn.gamerperu.com" : base;
}
