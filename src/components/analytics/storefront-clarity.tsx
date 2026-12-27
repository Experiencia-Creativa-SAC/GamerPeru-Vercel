"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { subscribeToClarityConsent } from "@/lib/analytics/clarity-consent";
import { clarityAvailable, syncClarity, watchClarityNavigation } from "@/lib/analytics/clarity";

export function StorefrontClarity() {
  const pathname = usePathname();
  useLayoutEffect(() => {
    if (!clarityAvailable()) return;
    const stopWatching = watchClarityNavigation();
    const unsubscribe = subscribeToClarityConsent(syncClarity);
    return () => {
      unsubscribe();
      stopWatching?.();
    };
  }, []);
  useLayoutEffect(() => {
    syncClarity();
  }, [pathname]);
  return null;
}
