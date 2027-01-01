"use client";

import { useEffect, useRef, useState } from "react";
import { ATTENTION_MAX_AGE_MS } from "./use-admin-attention";

const STATUS_CHANGED = "gp:inquiry-status-changed";

/** The detail receives a fresh status after its existing server action commits. */
export function SupportStatusObserver({ status }: { status: string }) {
  const previous = useRef(status);
  useEffect(() => {
    if (previous.current !== status) window.dispatchEvent(new Event(STATUS_CHANGED));
    previous.current = status;
  }, [status]);
  return null;
}

/** The shell persists during admin navigation. Cache only within this operator's mounted shell. */
export function usePendingSupport(operator: string | null) {
  const [snapshot, setSnapshot] = useState<{ operator: string; count: number | null }>();
  useEffect(() => {
    if (!operator) return;
    const actor = operator;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let loading = false;
    let invalidated = false;
    let lastRead = 0;

    async function refresh() {
      clearTimeout(timer);
      if (controller.signal.aborted || document.hidden || loading) return;
      const remaining = lastRead + ATTENTION_MAX_AGE_MS - Date.now();
      if (remaining > 0) {
        timer = setTimeout(refresh, remaining);
        return;
      }
      loading = true;
      invalidated = false;
      let count: number | null = null;
      try {
        const response = await fetch("/api/admin/support-pending", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.ok) {
          const data = await response.json();
          if (Number.isSafeInteger(data.count) && data.count >= 0) count = data.count;
        }
      } catch {
        // An unavailable count is distinct from an empty inbox.
      }
      if (controller.signal.aborted) return;
      loading = false;
      if (!invalidated) setSnapshot({ operator: actor, count });
      lastRead = invalidated ? 0 : Date.now();
      void refresh();
    }
    function onChange() {
      invalidated = true;
      lastRead = 0;
      void refresh();
    }
    void refresh();
    window.addEventListener(STATUS_CHANGED, onChange);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener(STATUS_CHANGED, onChange);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [operator]);
  return operator && operator === snapshot?.operator ? snapshot.count : undefined;
}
