import { readClarityConsent } from "./clarity-consent";
import { isClarityPublicUrl, isClaritySafeReferrer } from "./clarity-url";

const project = process.env.NEXT_PUBLIC_CLARITY_PROJECT_ID?.trim() ?? "";
const allowedOrigin = /^https:\/\/(?:www\.)?gamerperu\.com$/;
const tagId = "gp-clarity";
type Clarity = ((...args: unknown[]) => void) & { q?: unknown[][]; v?: string; t?: boolean };
type Navigate = Event & { destination: { url: string; sameDocument: boolean } };
type BrowserNavigation = EventTarget & {
  entries(): { url: string | null; sameDocument: boolean }[];
};
type ClarityWindow = Window & { clarity?: Clarity; navigation?: BrowserNavigation };

let bootQueue: unknown[][] | null = null;
let closed = false;
let previousConsent: ReturnType<typeof readClarityConsent>;
let script: HTMLScriptElement | undefined;

function browser(): ClarityWindow {
  return window as ClarityWindow;
}

export function clarityAvailable() {
  return (
    process.env.NODE_ENV === "production" &&
    /^[a-z0-9]{6,24}$/.test(project) &&
    typeof window !== "undefined" &&
    allowedOrigin.test(window.location.origin) &&
    Boolean(browser().navigation)
  );
}

function clearRecordingStorage() {
  for (const name of ["_clck", "_clsk"]) {
    const cookie = `${name}=; Max-Age=0; Path=/; Secure; SameSite=Lax`;
    document.cookie = cookie;
    document.cookie = cookie + "; Domain=gamerperu.com";
  }
  try {
    window.sessionStorage.removeItem("_cltk");
  } catch {
    // The browser may have disabled storage.
  }
}

function stopRecording() {
  if (!script || closed) return;
  closed = true;
  // A late loader can still evaluate. Discard its pending start and ignore subsequent bootstrap calls.
  if (bootQueue) bootQueue.length = 0;
  const tag = browser().clarity;
  if (tag?.v) tag("stop");
  else if (tag) tag.t = true;
  script.remove();
}

function safePage() {
  return (
    isClarityPublicUrl(new URL(location.href), location.origin) &&
    isClaritySafeReferrer(document.referrer, location.origin)
  );
}

export function syncClarity() {
  if (!clarityAvailable()) return;
  const consent = readClarityConsent();
  const reaccepted = previousConsent === "denied" && consent === "granted";
  previousConsent = consent;
  if (consent !== "granted") {
    stopRecording();
    if (consent === "denied") clearRecordingStorage();
    return;
  }
  if (!safePage()) return;
  if (reaccepted && closed) {
    // The hosted SDK owns its initialization. Restart it only in a clean document.
    location.reload();
    return;
  }
  const client = browser();
  if (closed || script || client.clarity || document.getElementById(tagId)) return;
  // An entry created before consent can still be reached by the browser's Back button.
  if (
    client
      .navigation!.entries()
      .some(
        (entry) =>
          entry.sameDocument &&
          (!entry.url || !isClarityPublicUrl(new URL(entry.url), location.origin))
      )
  )
    return;

  document.documentElement.setAttribute("data-clarity-mask", "true");
  const queue: unknown[][] = [];
  bootQueue = queue;
  client.clarity = Object.assign(
    (...args: unknown[]) => {
      if (!closed) queue.push(args);
    },
    { q: queue }
  );
  client.clarity("consentv2", { analytics_Storage: "granted", ad_Storage: "denied" });
  script = document.createElement("script");
  script.id = tagId;
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src = "https://www.clarity.ms/tag/" + project;
  script.addEventListener("error", stopRecording, { once: true });
  document.head.append(script);
}

export function watchClarityNavigation() {
  if (!clarityAvailable()) return;
  const navigation = browser().navigation!;
  function onNavigate(event: Event) {
    if (!script || closed) return;
    const { destination } = event as Navigate;
    const url = new URL(destination.url);
    if (isClarityPublicUrl(url, location.origin)) return;
    stopRecording();
    // Unknown queries must not be committed to a document that ever ran the tag.
    if (destination.sameDocument && event.cancelable && url.origin === location.origin) {
      event.preventDefault();
      queueMicrotask(() => location.assign(url.href));
    }
  }
  navigation.addEventListener("navigate", onNavigate);
  return () => {
    navigation.removeEventListener("navigate", onNavigate);
    stopRecording();
  };
}
