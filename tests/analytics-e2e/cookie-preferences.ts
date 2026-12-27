import type { Page } from "@playwright/test";

export const preferenceLabels = {
  necessary: "Cookies necesarias",
  analytics: "Analítica web (GA4)",
  recording: "Grabaciones y mapas de calor (Clarity)",
};

export function cookieDialog(page: Page) {
  return page.getByRole("dialog", {
    name: /^(Tu privacidad es importante|Preferencias de cookies)$/,
  });
}

export async function savePreferences(
  page: Page,
  choices: { analytics?: boolean; recording?: boolean }
) {
  const notice = cookieDialog(page);
  if (choices.analytics !== undefined)
    await notice
      .getByRole("checkbox", { name: preferenceLabels.analytics })
      .setChecked(choices.analytics);
  if (choices.recording !== undefined)
    await notice
      .getByRole("checkbox", { name: preferenceLabels.recording })
      .setChecked(choices.recording);
  await notice.getByRole("button", { name: "Guardar preferencias" }).click();
}
