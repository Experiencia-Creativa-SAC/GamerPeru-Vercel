"use client";

import React, { useEffect, useState } from "react";
import Link from "@/components/app-link";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { Cookie } from "lucide-react";
import { DomeButton } from "@/components/ui";
import {
  COOKIE_SETTINGS_EVENT,
  useAnalyticsConsent,
  writeAnalyticsConsent,
  type AnalyticsConsent,
} from "@/lib/analytics/consent";
import { clarityAvailable } from "@/lib/analytics/clarity";
import { useClarityConsent, writeClarityConsent } from "@/lib/analytics/clarity-consent";
import { analyticsAvailable } from "@/lib/analytics/ga4";
import styles from "./cookie-consent.module.css";

const STORAGE_KEY = "gp-cookie-notice";
const NOTICE_VERSION = "2026-10-01";
const SHOW_AFTER_MS = 2500;

function hasAcknowledged(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === NOTICE_VERSION;
  } catch {
    return false;
  }
}

/**
 * The existing notice becomes an explicit analytics choice when the tag is enabled.
 * An acknowledgement of the previous notice never grants that consent.
 * It slides up into the bottom-left corner a moment after the page loads, so it never competes
 * with the first paint.
 */
export function CookieConsent() {
  const [isVisible, setIsVisible] = useState(false);
  const reduceMotion = useReducedMotion();
  const choice = useAnalyticsConsent();
  const recordingChoice = useClarityConsent();
  const recordingEnabled = clarityAvailable();
  const enabled = analyticsAvailable();
  const optionalEnabled = enabled || recordingEnabled;

  useEffect(() => {
    if (
      optionalEnabled
        ? (!enabled || choice !== null) && (!recordingEnabled || recordingChoice !== null)
        : hasAcknowledged()
    )
      return;
    const timer = window.setTimeout(() => setIsVisible(true), SHOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [choice, enabled, optionalEnabled, recordingChoice, recordingEnabled]);

  useEffect(() => {
    if (!optionalEnabled) return;
    const openSettings = () => setIsVisible(true);
    window.addEventListener(COOKIE_SETTINGS_EVENT, openSettings);
    return () => window.removeEventListener(COOKIE_SETTINGS_EVENT, openSettings);
  }, [optionalEnabled]);

  const acknowledge = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, NOTICE_VERSION);
    } catch {
      // Without storage the notice simply shows again next visit.
    }
    setIsVisible(false);
  };

  const saveChoice = (value: AnalyticsConsent) => {
    writeAnalyticsConsent(value);
    if (!recordingEnabled || recordingChoice !== null) setIsVisible(false);
  };

  const saveRecording = (value: AnalyticsConsent) => {
    writeClarityConsent(value);
    if (!enabled || choice !== null) setIsVisible(false);
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <m.section
          className={styles.banner}
          role="region"
          aria-label="Aviso de cookies"
          initial={reduceMotion ? { opacity: 0 } : { y: 100, opacity: 0 }}
          animate={reduceMotion ? { opacity: 1 } : { y: 0, opacity: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { y: 100, opacity: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 30 }}
        >
          <p className={styles.head}>
            <span className={styles.icon} aria-hidden="true">
              <Cookie size={18} />
            </span>
            Cookies
          </p>
          <p className={styles.text}>
            {optionalEnabled
              ? "Las cookies necesarias mantienen tu sesión y tu carrito. Puedes elegir si aceptas las cookies analíticas. Las cookies publicitarias están desactivadas."
              : "Usamos cookies necesarias para mantener tu sesión y tu carrito."}
          </p>
          <div className={styles.actions}>
            <Link href="/legal/cookies" className={styles.link}>
              Política de cookies
            </Link>
            {enabled ? (
              <>
                <DomeButton
                  tone="dark"
                  className={styles.accept}
                  onClick={() => saveChoice("denied")}
                >
                  Rechazar cookies analíticas
                </DomeButton>
                <DomeButton
                  tone="dark"
                  className={styles.accept}
                  onClick={() => saveChoice("granted")}
                >
                  Aceptar cookies analíticas
                </DomeButton>
              </>
            ) : null}
            {!optionalEnabled && (
              <DomeButton tone="dark" className={styles.accept} onClick={acknowledge}>
                Entendido
              </DomeButton>
            )}
          </div>
          {recordingEnabled && (
            <>
              <p className={styles.text}>
                Las grabaciones de Microsoft Clarity ayudan a entender cómo navegas en las páginas
                públicas. Son opcionales y tienen un consentimiento independiente.
              </p>
              <div className={styles.actions}>
                <DomeButton
                  tone="dark"
                  className={styles.accept}
                  onClick={() => saveRecording("denied")}
                >
                  Rechazar grabaciones
                </DomeButton>
                <DomeButton
                  tone="dark"
                  className={styles.accept}
                  onClick={() => saveRecording("granted")}
                >
                  Aceptar grabaciones
                </DomeButton>
              </div>
            </>
          )}
        </m.section>
      )}
    </AnimatePresence>
  );
}
