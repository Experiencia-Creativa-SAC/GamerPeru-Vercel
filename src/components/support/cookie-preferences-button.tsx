"use client";

import { useSyncExternalStore } from "react";
import { COOKIE_SETTINGS_EVENT } from "@/lib/analytics/consent";
import { clarityAvailable } from "@/lib/analytics/clarity";
import { analyticsAvailable } from "@/lib/analytics/ga4";

const subscribe = () => () => {};
const serverSnapshot = () => false;
const optionalCookiesAvailable = () => analyticsAvailable() || clarityAvailable();

export function CookiePreferencesButton({ className }: { className?: string }) {
  const available = useSyncExternalStore(subscribe, optionalCookiesAvailable, serverSnapshot);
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
