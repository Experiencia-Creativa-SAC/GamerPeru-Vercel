/** Cohorts stay fixed across requests and grow cumulatively at each release stage. */
export function includeSupportMenu(operatorId: string, stage: string | undefined): boolean {
  if (stage === "100") return true;
  if (stage !== "5" && stage !== "25" && stage !== "50") return false;
  const suffix = operatorId.split("-").at(-1);
  if (!suffix || !/^[a-f0-9]{12}$/i.test(suffix)) return false;
  return parseInt(suffix.slice(-8), 16) % 100 < Number(stage);
}
