import { readAnalyticsConsent } from "./consent";
import { analyticsPage, analyticsReferrer, type AnalyticsItem } from "./payload";

const measurementId = process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID?.trim() ?? "";
const validId = /^G-[A-Z0-9]{4,20}$/.test(measurementId);
const originPattern = /^https:\/\/(?:www\.)?gamerperu\.com$/;
const tagId = "gp-ga4";
const disableKey = `ga-disable-${measurementId}` as const;
declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

const advertisingDenied = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};
const consentDenied = { ...advertisingDenied, analytics_storage: "denied" };
const consentGranted = { ...advertisingDenied, analytics_storage: "granted" };

let configured = false;
let recording = false;
let lastPath: string | null = null;
let previousLocation = "";
let pageDimensions = { page_location: "", page_title: "", page_referrer: "" };
let lastItem = "";
let checkoutMeasured = false;
let loadFailed = false;
let tagLoaded = false;
let cookiesCleared = false;

export function analyticsAvailable(): boolean {
  return (
    process.env.NODE_ENV === "production" &&
    validId &&
    typeof window !== "undefined" &&
    originPattern.test(window.location.origin)
  );
}

function clearAnalyticsCookies() {
  for (const name of ["_ga", "_ga_" + measurementId.slice(2)]) {
    const deletion = `${name}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
    document.cookie = deletion;
    document.cookie = deletion + "; Domain=gamerperu.com";
  }
}

export function syncAnalyticsPage(): boolean {
  if (!analyticsAvailable()) return false;
  try {
    return activateAnalyticsPage();
  } catch {
    window[disableKey] = true;
    loadFailed = true;
    return false;
  }
}

export function suspendAnalytics() {
  if (!analyticsAvailable()) return;
  const client = window;
  client[disableKey] = true;
  if (recording) client.gtag?.("consent", "update", consentDenied);
  if (configured && !tagLoaded && client.dataLayer) {
    // Discard events queued while the external script was still loading.
    for (let i = client.dataLayer.length - 1; i >= 0; i--) {
      const command = client.dataLayer[i] as IArguments | undefined;
      if (command?.[0] === "event") client.dataLayer.splice(i, 1);
    }
  }
  recording = false;
  lastPath = null;
  previousLocation = "";
  lastItem = "";
  checkoutMeasured = false;
}

function activateAnalyticsPage(): boolean {
  const client = window;
  const path = client.location.pathname;
  const page = analyticsPage(path);
  const consent = readAnalyticsConsent();

  if (consent !== "granted" || !page || loadFailed) {
    suspendAnalytics();
    if (consent === "denied" && !cookiesCleared) {
      clearAnalyticsCookies();
      cookiesCleared = true;
    }
    return false;
  }

  if (recording && lastPath === path) return true;

  const referrer = previousLocation || analyticsReferrer(document.referrer, client.location.origin);
  pageDimensions = {
    page_location: client.location.origin + page.path,
    page_title: page.title,
    page_referrer: referrer,
  };

  client[disableKey] = false;
  cookiesCleared = false;
  const globalFields = { ...pageDimensions, send_page_view: false };
  if (!configured) {
    // The storefront owns this tag. Avoid mixing commands if another integration is installed.
    if (client.gtag || document.getElementById(tagId)) {
      client[disableKey] = true;
      return false;
    }
    const layer = (client.dataLayer ??= []);
    client.gtag = function () {
      layer.push(arguments);
    };
    client.gtag("consent", "default", consentDenied);
    // The SDK can emit an implicit page_view during bootstrap, before destination config.
    client.gtag("set", globalFields);
    client.gtag("consent", "update", consentGranted);
    client.gtag("js", new Date());
    client.gtag("config", measurementId, {
      send_page_view: false,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    configured = true;

    const script = document.createElement("script");
    script.id = tagId;
    script.async = true;
    script.referrerPolicy = "no-referrer";
    script.src = "https://www.googletagmanager.com/gtag/js?id=" + measurementId;
    script.addEventListener(
      "load",
      () => {
        tagLoaded = true;
      },
      { once: true }
    );
    script.addEventListener(
      "error",
      () => {
        loadFailed = true;
        client[disableKey] = true;
      },
      { once: true }
    );
    document.head.append(script);
  } else {
    client.gtag?.("set", globalFields);
    if (!recording) client.gtag?.("consent", "update", consentGranted);
  }
  recording = true;
  lastPath = path;
  previousLocation = pageDimensions.page_location;
  lastItem = "";
  checkoutMeasured = false;
  emit("page_view");
  return true;
}

function emit(name: string, parameters = {}) {
  window.gtag?.("event", name, {
    ...pageDimensions,
    ...parameters,
    send_to: measurementId,
  });
}

function commerce(name: "view_item" | "add_to_cart" | "begin_checkout", items: AnalyticsItem[]) {
  const value =
    Math.round(items.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
  emit(name, { currency: "PEN", value, items });
}

export function trackItemView(item: AnalyticsItem | null) {
  if (!item || !syncAnalyticsPage() || lastItem === item.item_id) return;
  lastItem = item.item_id;
  commerce("view_item", [item]);
}

export function trackAddToCart(items: AnalyticsItem[]) {
  if (items.length && syncAnalyticsPage()) commerce("add_to_cart", items);
}

export function trackBeginCheckout(items: AnalyticsItem[]) {
  if (!items.length || !syncAnalyticsPage() || checkoutMeasured) return;
  checkoutMeasured = true;
  commerce("begin_checkout", items);
}

export function trackWhatsApp(source: "product" | "cart" | "checkout" | "general") {
  if (syncAnalyticsPage()) emit("whatsapp_click", { whatsapp_source: source });
}

export function trackWhatsAppLink(event: MouseEvent) {
  if (event.type === "auxclick" && event.button !== 1) return;
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLAnchorElement>("a[href]");
  if (
    !link ||
    link.protocol !== "https:" ||
    (link.hostname !== "wa.me" && link.hostname !== "api.whatsapp.com")
  )
    return;

  const origin = link.dataset.analyticsWhatsapp;
  const source =
    origin === "product" || origin === "checkout"
      ? origin
      : window.location.pathname === "/carrito"
        ? "cart"
        : "general";
  trackWhatsApp(source);
}
