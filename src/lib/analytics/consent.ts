import { useSyncExternalStore } from "react";

export type AnalyticsConsent = "granted" | "denied";
const CONSENT_KEY = "gp-analytics-consent-v1";
const CHANGE_EVENT = "gp:analytics-consent";
export const COOKIE_SETTINGS_EVENT = "gp:open-cookie-settings";

let sessionChoice: AnalyticsConsent | undefined;

export function readAnalyticsConsent(): AnalyticsConsent | null {
  if (sessionChoice) return sessionChoice;
  try {
    const value = window.localStorage.getItem(CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

export function writeAnalyticsConsent(choice: AnalyticsConsent) {
  try {
    window.localStorage.setItem(CONSENT_KEY, choice);
    sessionChoice = undefined;
  } catch {
    sessionChoice = choice;
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeToAnalyticsConsent(onChange: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === CONSENT_KEY || event.key === null) {
      sessionChoice = undefined;
      onChange();
    }
  }

  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAnalyticsConsent() {
  return useSyncExternalStore(subscribeToAnalyticsConsent, readAnalyticsConsent, () => null);
}
