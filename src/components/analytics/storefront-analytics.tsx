"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { subscribeToAnalyticsConsent } from "@/lib/analytics/consent";
import {
  analyticsAvailable,
  suspendAnalytics,
  syncAnalyticsPage,
  trackWhatsAppLink,
} from "@/lib/analytics/ga4";

export function StorefrontAnalytics() {
  const pathname = usePathname();

  useLayoutEffect(() => {
    if (pathname) syncAnalyticsPage();
  }, [pathname]);

  useLayoutEffect(() => {
    if (!analyticsAvailable()) return;
    const unsubscribe = subscribeToAnalyticsConsent(syncAnalyticsPage);
    document.addEventListener("click", trackWhatsAppLink, true);
    document.addEventListener("auxclick", trackWhatsAppLink, true);
    return () => {
      unsubscribe();
      document.removeEventListener("click", trackWhatsAppLink, true);
      document.removeEventListener("auxclick", trackWhatsAppLink, true);
      suspendAnalytics();
    };
  }, []);

  return null;
}
