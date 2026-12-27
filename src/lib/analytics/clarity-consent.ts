import { useSyncExternalStore } from "react";
import type { AnalyticsConsent } from "./consent";

const key = "gp-clarity-consent-v1";
const change = "gp:clarity-consent";
let sessionChoice: AnalyticsConsent | undefined;

export function readClarityConsent(): AnalyticsConsent | null {
  if (sessionChoice) return sessionChoice;
  try {
    const value = window.localStorage.getItem(key);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

export function writeClarityConsent(choice: AnalyticsConsent) {
  try {
    window.localStorage.setItem(key, choice);
    sessionChoice = undefined;
  } catch {
    sessionChoice = choice;
  }
  window.dispatchEvent(new Event(change));
}

export function subscribeToClarityConsent(listener: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === key || event.key === null) {
      sessionChoice = undefined;
      listener();
    }
  }

  window.addEventListener(change, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(change, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function useClarityConsent() {
  return useSyncExternalStore(subscribeToClarityConsent, readClarityConsent, () => null);
}
