"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowLeftRight } from "lucide-react";
import styles from "./product-comparison-block.module.css";

export function ProductComparisonScroll({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [overflow, setOverflow] = useState(false);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const update = () => setOverflow(element.scrollWidth > element.clientWidth);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    window.addEventListener("resize", update);
    update();
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <>
      {overflow && (
        <p className={styles.hint} id={hintId}>
          <ArrowLeftRight size={14} aria-hidden="true" />
          Desliza para comparar
        </p>
      )}
      <div
        className={styles.scroll}
        role="region"
        aria-label={label}
        aria-describedby={overflow ? hintId : undefined}
        tabIndex={0}
        ref={viewport}
      >
        {children}
      </div>
    </>
  );
}
