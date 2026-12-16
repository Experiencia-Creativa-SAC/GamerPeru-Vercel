"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { attachLibraryImagesAction } from "@/lib/admin/media/library-actions";
import type { AdminStorySelectableMedia } from "@/lib/admin/catalog/story-reader";
import { MediaBrowser } from "./media-browser";
import styles from "./media-library.module.css";

interface SelectionProps {
  productId: string;
  onCancel: () => void;
}

interface GalleryProps extends SelectionProps {
  variantId: string | null;
  disabledIds: ReadonlySet<string>;
  onAttached: (linked: number, selected: number) => void;
}

type MediaSelectionResult = { media: AdminStorySelectableMedia[]; linked: number };

function MediaSelection({
  productId,
  variantId,
  disabledIds,
  onConfirm,
  onCancel,
  onBusy,
}: SelectionProps & {
  variantId?: string | null;
  disabledIds?: ReadonlySet<string>;
  onConfirm: (result: MediaSelectionResult, count: number) => void;
  onBusy?: (busy: boolean) => void;
}) {
  const story = variantId === undefined;
  const [ids, setIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const confirm = async () => {
    if (inFlight.current || !ids.length) return;
    inFlight.current = true;
    setBusy(true);
    onBusy?.(true);
    setError("");
    try {
      const result = await attachLibraryImagesAction(
        story
          ? { placement: "STORY", productId, assetIds: ids }
          : { placement: "GALLERY", productId, variantId, assetIds: ids }
      );
      if (result.ok) onConfirm(result.data, ids.length);
      else setError(result.error);
    } catch {
      setError("No se pudieron vincular las imágenes. Inténtalo de nuevo.");
    } finally {
      inFlight.current = false;
      setBusy(false);
      onBusy?.(false);
    }
  };
  return (
    <section className={styles.selection}>
      <MediaBrowser
        mode={story ? "story" : "gallery"}
        selected={ids}
        disabledIds={disabledIds}
        busy={busy}
        onToggle={(id) =>
          setIds((current) =>
            story
              ? [id]
              : current.includes(id)
                ? current.filter((item) => item !== id)
                : [...current, id]
          )
        }
        single={story}
      />
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.selectionFooter}>
        <span role="status">
          {ids.length} {ids.length === 1 ? "imagen seleccionada" : "imágenes seleccionadas"}
        </span>
        <button type="button" disabled={busy} onClick={onCancel}>
          {story ? "Volver a la historia" : "Cancelar"}
        </button>
        <button
          type="button"
          className={styles.primary}
          disabled={busy || ids.length === 0}
          onClick={() => void confirm()}
        >
          {busy ? "Vinculando…" : ids.length === 1 ? "Usar imagen" : "Usar imágenes"}
        </button>
      </div>
    </section>
  );
}

export function GalleryLibraryDialog({
  productId,
  variantId,
  disabledIds,
  onCancel,
  onAttached,
}: GalleryProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const title = useId();
  useLayoutEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    element?.querySelector("input")?.focus();
    return () => {
      element?.close();
      trigger?.focus();
    };
  }, []);
  const cancel = () => {
    if (!busy.current) onCancel();
  };
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={title}
      onKeyDown={(event) => {
        if (event.key === "Tab" || event.key === "Escape") event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          cancel();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
    >
      <header className={styles.dialogHeader}>
        <h2 id={title}>Elegir de la biblioteca</h2>
        <button type="button" aria-label="Cerrar biblioteca" onClick={cancel}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <MediaSelection
        productId={productId}
        variantId={variantId}
        disabledIds={disabledIds}
        onCancel={cancel}
        onConfirm={(result, count) => onAttached(result.linked, count)}
        onBusy={(value) => {
          busy.current = value;
        }}
      />
    </dialog>
  );
}

export function StoryLibrarySelection({
  productId,
  onCancel,
  onSelected,
}: SelectionProps & {
  onSelected: (media: AdminStorySelectableMedia) => void;
}) {
  return (
    <MediaSelection
      productId={productId}
      onCancel={onCancel}
      onConfirm={({ media }) => {
        if (media[0]) onSelected(media[0]);
      }}
    />
  );
}
