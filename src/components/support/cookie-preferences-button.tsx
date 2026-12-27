"use client";

import { useSyncExternalStore } from "react";
import { COOKIE_SETTINGS_EVENT } from "@/lib/analytics/consent";
import { analyticsAvailable } from "@/lib/analytics/ga4";

const subscribe = () => () => {};
const serverSnapshot = () => false;

export function CookiePreferencesButton({ className }: { className?: string }) {
  const available = useSyncExternalStore(subscribe, analyticsAvailable, serverSnapshot);
  if (!available) return null;
  return (
    <li>
      <button
        type="button"
        className={className}
        onClick={() => window.dispatchEvent(new Event(COOKIE_SETTINGS_EVENT))}
      >
        Preferencias de cookies
      </button>
    </li>
  );
}
