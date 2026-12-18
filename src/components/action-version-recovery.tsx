"use client";

import { unstable_isUnrecognizedActionError } from "next/navigation";
import { useEffect, useState } from "react";
import styles from "./action-version-recovery.module.css";

const eventName = "gamerperu:obsolete-server-action";
const refreshMessage =
  "GamerPerú se actualizó. Abre de nuevo esta página y revisa el estado antes de repetir la operación.";

export function reportObsoleteServerAction(error: unknown): boolean {
  if (!unstable_isUnrecognizedActionError(error)) return false;
  window.dispatchEvent(new Event(eventName));
  return true;
}

export function ActionVersionRecovery() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const show = () => setVisible(true);
    const onRejection = (event: PromiseRejectionEvent) => reportObsoleteServerAction(event.reason);
    window.addEventListener(eventName, show);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener(eventName, show);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  if (!visible) return null;

  return (
    <aside className={styles.notice} aria-label="Actualización de GamerPerú">
      <p role="alert">{refreshMessage}</p>
      <button type="button" onClick={() => window.location.replace(window.location.href)}>
        Abrir página actualizada
      </button>
    </aside>
  );
}
