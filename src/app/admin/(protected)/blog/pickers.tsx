"use client";

import { useEffect, useId, useState } from "react";
import { DrawerHeader, SideDrawer } from "@/components/admin/ui/side-drawer";
import { MediaBrowser } from "@/components/admin/media/media-browser";
import type { MediaLibraryImage } from "@/lib/admin/media/library-contract";
import { searchBlogProductsAction } from "@/lib/blog/admin-actions";
import type { BlogProductOption } from "@/lib/blog/admin-reader";
import styles from "./blog.module.css";

export function BlogImagePicker({
  onSelect,
  onClose,
}: {
  onSelect: (image: MediaLibraryImage) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [selection, setSelection] = useState<MediaLibraryImage | null>(null);
  return (
    <SideDrawer labelledBy={id} onClose={onClose} size="wide">
      <DrawerHeader titleId={id} title="Elegir imagen" eyebrow="Multimedia" onClose={onClose} />
      <div className={styles.drawerBody}>
        <MediaBrowser
          mode="blog"
          single
          selected={selection ? [selection.id] : []}
          onToggle={(id, image) => setSelection((current) => (current?.id === id ? null : image))}
        />
      </div>
      <div className={styles.drawerFoot}>
        <button className={styles.secondary} type="button" onClick={onClose}>
          Cancelar
        </button>
        <button
          className={styles.primary}
          type="button"
          disabled={!selection}
          onClick={() => {
            if (selection) onSelect(selection);
          }}
        >
          Usar imagen
        </button>
      </div>
    </SideDrawer>
  );
}

export function BlogProductPicker({
  excluded,
  onSelect,
  onClose,
}: {
  excluded: readonly string[];
  onSelect: (option: BlogProductOption, variantId: string | null) => string | void;
  onClose: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<BlogProductOption[]>([]);
  const [product, setProduct] = useState<BlogProductOption | null>(null);
  const [variantId, setVariantId] = useState("");
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await searchBlogProductsAction(query);
        if (!active) return;
        if (response.ok) setOptions(response.data);
        else setError(response.error);
      } catch {
        if (active) setError("No se pudo consultar el catálogo.");
      } finally {
        if (active) setPending(false);
      }
    }, 240);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);
  const rows = options.filter((option) => !excluded.includes(option.id));
  return (
    <SideDrawer labelledBy={id} onClose={onClose}>
      <DrawerHeader titleId={id} title="Elegir producto" eyebrow="Catálogo" onClose={onClose} />
      <div className={styles.drawerBody}>
        <label className={styles.field}>
          Buscar por nombre o SKU
          <input
            type="search"
            value={query}
            maxLength={100}
            onChange={(event) => {
              const next = event.target.value;
              if (next === query) return;
              setQuery(next);
              setPending(true);
              setError("");
              setProduct(null);
              setOptions([]);
            }}
          />
        </label>
        {pending && <p role="status">Buscando productos…</p>}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {!pending && !error && !rows.length && (
          <p>No encontramos productos disponibles para seleccionar.</p>
        )}
        <fieldset className={styles.choices}>
          <legend>Productos publicados</legend>
          {rows.map((option) => (
            <label key={option.id} className={styles.choice}>
              <input
                type="radio"
                name={id + "-product"}
                checked={product?.id === option.id}
                onChange={() => {
                  setProduct(option);
                  setVariantId("");
                  setError("");
                }}
              />
              <span>{option.name}</span>
            </label>
          ))}
        </fieldset>
        {product && (
          <label className={styles.field}>
            Variante
            <select
              value={variantId}
              onChange={(event) => {
                setVariantId(event.target.value);
                setError("");
              }}
            >
              <option value="">Sin fijar variante</option>
              {product.variants.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.title}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className={styles.drawerFoot}>
        <button className={styles.secondary} type="button" onClick={onClose}>
          Cancelar
        </button>
        <button
          className={styles.primary}
          type="button"
          disabled={!product}
          onClick={() => {
            if (product) setError(onSelect(product, variantId || null) ?? "");
          }}
        >
          Añadir producto
        </button>
      </div>
    </SideDrawer>
  );
}
