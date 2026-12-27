"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import Link from "@/components/app-link";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { Cookie } from "lucide-react";
import { DomeButton } from "@/components/ui";
import {
  COOKIE_SETTINGS_EVENT,
  useAnalyticsConsent,
  writeAnalyticsConsent,
} from "@/lib/analytics/consent";
import { clarityAvailable } from "@/lib/analytics/clarity";
import { useClarityConsent, writeClarityConsent } from "@/lib/analytics/clarity-consent";
import { analyticsAvailable } from "@/lib/analytics/ga4";
import styles from "./cookie-consent.module.css";

const STORAGE_KEY = "gp-cookie-notice";
const NOTICE_VERSION = "2026-10-01";
const SHOW_AFTER_MS = 2500;

function hasAcknowledged() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === NOTICE_VERSION;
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
  const [panel, setPanel] = useState<"notice" | "preferences" | null>(null);
  const [allowAnalytics, setAllowAnalytics] = useState(false);
  const [allowRecording, setAllowRecording] = useState(false);
  const reduceMotion = useReducedMotion();
  const choice = useAnalyticsConsent();
  const recordingChoice = useClarityConsent();
  const enabled = analyticsAvailable();
  const recordingEnabled = clarityAvailable();
  const optionalEnabled = enabled || recordingEnabled;
  const optionalDescription =
    enabled && recordingEnabled
      ? "Puedes aceptar la analítica web de Google Analytics y las grabaciones de Microsoft Clarity."
      : enabled
        ? "Puedes aceptar la analítica web de Google Analytics."
        : "Puedes aceptar las grabaciones de Microsoft Clarity.";
  const heading = useRef<HTMLHeadingElement>(null);
  const personalize = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (
      optionalEnabled
        ? (!enabled || choice !== null) && (!recordingEnabled || recordingChoice !== null)
        : hasAcknowledged()
    )
      return;
    const timer = window.setTimeout(
      () => setPanel((current) => current ?? "notice"),
      SHOW_AFTER_MS
    );
    return () => window.clearTimeout(timer);
  }, [choice, enabled, optionalEnabled, recordingChoice, recordingEnabled]);

  useEffect(() => {
    if (!optionalEnabled) return;
    const openSettings = () => {
      opener.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setAllowAnalytics(choice === "granted");
      setAllowRecording(recordingChoice === "granted");
      setPanel("preferences");
    };
    window.addEventListener(COOKIE_SETTINGS_EVENT, openSettings);
    return () => window.removeEventListener(COOKIE_SETTINGS_EVENT, openSettings);
  }, [choice, optionalEnabled, recordingChoice]);

  useEffect(() => {
    if (panel === "preferences") heading.current?.focus();
  }, [panel]);

  function close() {
    setPanel(null);
    opener.current?.focus({ preventScroll: true });
    opener.current = null;
  }

  function cancelPreferences() {
    if (opener.current) {
      close();
    } else {
      setPanel("notice");
      requestAnimationFrame(() => personalize.current?.focus());
    }
  }

  function acknowledge() {
    try {
      window.localStorage.setItem(STORAGE_KEY, NOTICE_VERSION);
    } catch {
      // Without storage the notice shows again on the next visit.
    }
    close();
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
    <AnimatePresence>
      {panel && (
        <m.section
          className={styles.banner}
          aria-label="Aviso de cookies"
          initial={reduceMotion ? { opacity: 0 } : { y: 100, opacity: 0 }}
          animate={reduceMotion ? { opacity: 1 } : { y: 0, opacity: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { y: 100, opacity: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 30 }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && panel === "preferences") cancelPreferences();
          }}
        >
          <h2 className={styles.head} ref={heading} tabIndex={-1}>
            <span className={styles.icon} aria-hidden="true">
              <Cookie size={18} />
            </span>
            {panel === "preferences" ? "Preferencias de cookies" : "Cookies"}
          </h2>
          {panel === "preferences" ? (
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
              <p className={styles.text}>La publicidad está desactivada.</p>
              <div className={styles.actions}>
                <DomeButton tone="dark" className={styles.choice} onClick={cancelPreferences}>
                  Cancelar
                </DomeButton>
                <DomeButton tone="dark" className={styles.choice} type="submit">
                  Guardar preferencias
                </DomeButton>
              </div>
            </form>
          ) : (
            <>
              <p className={styles.text}>
                Las cookies necesarias mantienen tu sesión y tu carrito.
                {optionalEnabled && ` ${optionalDescription} La publicidad está desactivada.`}
              </p>
              <div className={styles.actions}>
                {optionalEnabled ? (
                  <>
                    <DomeButton
                      tone="dark"
                      className={styles.choice}
                      onClick={() => save(true, true)}
                    >
                      Aceptar todas
                    </DomeButton>
                    <DomeButton
                      tone="dark"
                      className={styles.choice}
                      onClick={() => save(false, false)}
                    >
                      Rechazar opcionales
                    </DomeButton>
                  </>
                ) : (
                  <DomeButton tone="dark" className={styles.choice} onClick={acknowledge}>
                    Entendido
                  </DomeButton>
                )}
              </div>
              {optionalEnabled && (
                <DomeButton
                  ref={personalize}
                  tone="dark"
                  className={styles.choice}
                  onClick={() => {
                    setAllowAnalytics(choice === "granted");
                    setAllowRecording(recordingChoice === "granted");
                    setPanel("preferences");
                  }}
                >
                  Personalizar preferencias
                </DomeButton>
              )}
            </>
          )}
          <Link href="/legal/cookies" className={styles.link}>
            Política de cookies
          </Link>
        </m.section>
      )}
    </AnimatePresence>
  );
}
