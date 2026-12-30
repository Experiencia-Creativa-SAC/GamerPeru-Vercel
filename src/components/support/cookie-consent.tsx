"use client";

import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "@/components/app-link";
import { Cookie, X } from "lucide-react";
import {
  COOKIE_SETTINGS_EVENT,
  useAnalyticsConsent,
  writeAnalyticsConsent,
} from "@/lib/analytics/consent";
import { clarityAvailable } from "@/lib/analytics/clarity";
import { useClarityConsent, writeClarityConsent } from "@/lib/analytics/clarity-consent";
import { analyticsAvailable } from "@/lib/analytics/ga4";
import styles from "./cookie-consent.module.css";

const DISMISSAL_KEY = "gp-cookie-notice-dismissed";
const subscribe = () => () => {};
const browserSnapshot = () => true;
const serverSnapshot = () => false;

function wasDismissed() {
  try {
    return window.sessionStorage.getItem(DISMISSAL_KEY) === "1";
  } catch {
    return false;
  }
}

function Preference({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange?: (checked: boolean) => void;
}) {
  const id = useId();

  return (
    <label className={styles.preference}>
      <input
        type="checkbox"
        checked={checked}
        disabled={!onChange}
        onChange={(event) => onChange?.(event.currentTarget.checked)}
        aria-labelledby={id}
        aria-describedby={id + "-description"}
      />
      <span>
        <strong id={id}>{label}</strong>
        <span className={styles.description} id={id + "-description"}>
          {description}
        </span>
      </span>
    </label>
  );
}

export function CookieConsent() {
  const [view, setView] = useState<"auto" | "closed" | "notice" | "preferences">("auto");
  const [allowAnalytics, setAllowAnalytics] = useState(false);
  const [allowRecording, setAllowRecording] = useState(false);
  const ready = useSyncExternalStore(subscribe, browserSnapshot, serverSnapshot);
  const choice = useAnalyticsConsent();
  const recordingChoice = useClarityConsent();
  const enabled = ready && analyticsAvailable();
  const recordingEnabled = ready && clarityAvailable();
  const optionalEnabled = enabled || recordingEnabled;
  const undecided = (enabled && choice === null) || (recordingEnabled && recordingChoice === null);
  const panel = view === "auto" ? (undecided && !wasDismissed() ? "notice" : "closed") : view;
  const optionalDescription =
    enabled && recordingEnabled
      ? "Utilizamos cookies necesarias y herramientas de análisis, incluidas grabaciones de navegación, para mejorar tu experiencia en GamerPerú."
      : enabled
        ? "Utilizamos cookies necesarias y herramientas de análisis para mejorar tu experiencia en GamerPerú."
        : "Utilizamos cookies necesarias y grabaciones de navegación para mejorar tu experiencia en GamerPerú.";
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const personalize = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const returningToNotice = useRef(false);

  useEffect(() => {
    if (!optionalEnabled) return;
    const openSettings = () => {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
      setAllowAnalytics(choice === "granted");
      setAllowRecording(recordingChoice === "granted");
      setView("preferences");
    };
    window.addEventListener(COOKIE_SETTINGS_EVENT, openSettings);
    return () => window.removeEventListener(COOKIE_SETTINGS_EVENT, openSettings);
  }, [choice, optionalEnabled, recordingChoice]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (panel === "closed") {
      if (element.open) element.close();
      if (opener.current?.isConnected) opener.current.focus({ preventScroll: true });
      opener.current = null;
      return;
    }
    if (!element.open) element.showModal();
    (returningToNotice.current ? personalize.current : heading.current)?.focus({
      preventScroll: true,
    });
    returningToNotice.current = false;
  }, [panel]);

  function close() {
    setView("closed");
  }

  function dismiss() {
    try {
      window.sessionStorage.setItem(DISMISSAL_KEY, "1");
    } catch {
      // The current document can still close if browser storage is unavailable.
    }
    close();
  }

  function cancelPreferences() {
    if (opener.current) {
      close();
    } else {
      returningToNotice.current = true;
      setView("notice");
    }
  }

  function save(analytics: boolean, recording: boolean) {
    const nextAnalytics = analytics ? "granted" : "denied";
    const nextRecording = recording ? "granted" : "denied";
    // Stop an existing recording before changing the analytics signal.
    if (recordingEnabled && !recording && recordingChoice !== nextRecording)
      writeClarityConsent(nextRecording);
    if (enabled && choice !== nextAnalytics) writeAnalyticsConsent(nextAnalytics);
    if (recordingEnabled && recording && recordingChoice !== nextRecording)
      writeClarityConsent(nextRecording);
    close();
  }

  return (
    <dialog
      ref={dialog}
      className={panel === "notice" ? `${styles.window} ${styles.notice}` : styles.window}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        dismiss();
      }}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      {panel !== "closed" && (
        <div className={panel === "notice" ? styles.noticeContent : styles.content}>
          {panel === "preferences" && (
            <div className={styles.header}>
              <span className={styles.icon} aria-hidden="true">
                <Cookie size={22} />
              </span>
              <button
                type="button"
                className={styles.close}
                aria-label="Cerrar aviso de cookies"
                onClick={dismiss}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
          )}
          <div className={styles.intro}>
            <h2 className={styles.title} ref={heading} id={titleId} tabIndex={-1}>
              {panel === "preferences" ? "Preferencias de cookies" : "Tu privacidad es importante"}
            </h2>
            <p className={styles.text} id={descriptionId}>
              {panel === "preferences"
                ? "Elige qué herramientas opcionales quieres activar. La publicidad está desactivada."
                : optionalDescription}
            </p>
            {panel === "notice" && (
              <Link href="/legal/cookies" className={styles.noticeLink} onClick={dismiss}>
                Política de cookies
              </Link>
            )}
          </div>
          {panel === "preferences" ? (
            <>
              <form
                className={styles.preferences}
                onSubmit={(event) => {
                  event.preventDefault();
                  save(allowAnalytics, allowRecording);
                }}
              >
                <Preference
                  label="Cookies necesarias"
                  description="Mantienen la sesión, el carrito y la seguridad. Siempre activas."
                  checked
                />
                {enabled && (
                  <Preference
                    label="Analítica web (GA4)"
                    description="Mide las visitas y el uso de la tienda."
                    checked={allowAnalytics}
                    onChange={setAllowAnalytics}
                  />
                )}
                {recordingEnabled && (
                  <Preference
                    label="Grabaciones y mapas de calor (Clarity)"
                    description="Muestra cómo se usan las páginas públicas de la tienda."
                    checked={allowRecording}
                    onChange={setAllowRecording}
                  />
                )}
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={`${styles.choice} ${styles.reject}`}
                    onClick={() => save(false, false)}
                  >
                    Rechazar opcionales
                  </button>
                  <button type="button" className={styles.choice} onClick={cancelPreferences}>
                    Cancelar
                  </button>
                  <button type="submit" className={styles.choice}>
                    Guardar preferencias
                  </button>
                </div>
              </form>
              <Link href="/legal/cookies" className={styles.link} onClick={dismiss}>
                Política de cookies
              </Link>
            </>
          ) : (
            <div className={styles.noticeActions}>
              <button
                ref={personalize}
                type="button"
                className={styles.configure}
                onClick={() => {
                  setAllowAnalytics(choice === "granted");
                  setAllowRecording(recordingChoice === "granted");
                  setView("preferences");
                }}
              >
                Configurar cookies
              </button>
              <button type="button" className={styles.accept} onClick={() => save(true, true)}>
                Aceptar cookies
              </button>
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
