"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { ProductComparisonBlock } from "@/components/product-story/blocks/product-comparison-block";
import { readStoryComparisonAction } from "@/lib/admin/catalog/story-actions";
import type { ComparisonProduct } from "@/lib/catalog/product-comparison";
import {
  MAX_COMPARISON_ALTERNATIVES,
  MAX_COMPARISON_ROWS,
  type ProductComparisonPayload,
} from "@/lib/catalog/product-comparison-schema";
import type { StoryValidationIssue } from "@/lib/admin/catalog/story-validation";
import styles from "../story-builder.module.css";

type Model = ProductComparisonPayload["current"];

interface Props {
  blockId: string;
  product: { id: string; name: string };
  payload: ProductComparisonPayload;
  issues: readonly StoryValidationIssue[];
  onChange: (payload: ProductComparisonPayload) => void;
  onOpenProductPicker: (trigger: RefObject<HTMLButtonElement | null>) => void;
}

function move<T>(items: T[], index: number, direction: -1 | 1): T[] {
  const next = [...items];
  const destination = index + direction;
  const item = next[index];
  const adjacent = next[destination];
  if (item === undefined || adjacent === undefined) return next;
  next[destination] = item;
  next[index] = adjacent;
  return next;
}

function ListActions({
  label,
  index,
  count,
  onMove,
  onRemove,
}: {
  label: string;
  index: number;
  count: number;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  return (
    <div className={styles.nestedCardActions}>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={`Subir ${label}`}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={`Bajar ${label}`}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={`Quitar ${label}`}
        onClick={onRemove}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

function ModelFields({
  model,
  product,
  onChange,
}: {
  model: Model;
  product?: ComparisonProduct;
  onChange: (model: Model) => void;
}) {
  return (
    <>
      <label>
        Variante
        <select
          className={styles.textInput}
          value={model.variantId ?? ""}
          onChange={(e) => onChange({ ...model, variantId: e.target.value || undefined })}
        >
          <option value="">Automática · primera con stock</option>
          {model.variantId && !product?.variants.some(({ id }) => id === model.variantId) && (
            <option value={model.variantId}>Variante no disponible</option>
          )}
          {product?.variants.map(({ id, title, inStock }) => (
            <option key={id} value={id}>
              {title}
              {inStock ? "" : " · Agotada"}
            </option>
          ))}
        </select>
      </label>
      <label>
        Recomendación editorial (opcional)
        <textarea
          className={styles.textInput}
          rows={2}
          maxLength={220}
          value={model.note ?? ""}
          onChange={(e) => onChange({ ...model, note: e.target.value })}
        />
      </label>
    </>
  );
}

export function ProductComparisonEditor({
  blockId,
  product,
  payload,
  issues,
  onChange,
  onOpenProductPicker,
}: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [data, setData] = useState<ComparisonProduct[]>([]);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);
  const [retry, setRetry] = useState(0);
  const idKey = payload.alternatives
    .map(({ productId }) => productId)
    .sort()
    .join(",");
  useEffect(() => {
    let current = true;
    void readStoryComparisonAction(product.id, idKey ? idKey.split(",") : [])
      .then((response) => {
        if (!current) return;
        setError(response.success ? "" : (response.error ?? "No se pudo cargar el catálogo."));
        setData(response.data ?? []);
      })
      .catch(() => {
        if (current) setError("No se pudo cargar el catálogo.");
      })
      .finally(() => {
        if (current) setPending(false);
      });
    return () => {
      current = false;
    };
  }, [product.id, idKey, retry]);
  const products = new Map(data.map((item) => [item.id, item]));
  const current = products.get(product.id);
  const fields = current?.fields ?? [];

  return (
    <div className={styles.editorFieldsStack} data-testid={`editor-product-comparison-${blockId}`}>
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={payload.enabled}
          onChange={(e) => onChange({ ...payload, enabled: e.target.checked })}
        />
        Mostrar comparación en la tienda
      </label>
      <label>
        Título de la comparación
        <input
          className={styles.textInput}
          maxLength={200}
          placeholder="Comparación de productos"
          value={payload.title ?? ""}
          onChange={(e) => onChange({ ...payload, title: e.target.value })}
        />
      </label>
      {issues.length > 0 && (
        <p className={styles.fieldError} role="alert">
          {issues[0]?.message}
        </p>
      )}
      {pending && <p role="status">Cargando datos del catálogo…</p>}
      {error && (
        <div role="alert">
          {error}{" "}
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              setPending(true);
              setError("");
              setRetry(retry + 1);
            }}
          >
            Reintentar
          </button>
        </div>
      )}
      <fieldset className={styles.nestedSection}>
        <legend>{product.name} · Producto actual</legend>
        <ModelFields
          model={payload.current}
          product={current}
          onChange={(model) => onChange({ ...payload, current: model })}
        />
      </fieldset>
      <div className={styles.nestedList}>
        {payload.alternatives.map(({ productId, ...model }, index) => {
          const option = products.get(productId);
          const label = option?.name ?? `Alternativa ${index + 1}`;
          return (
            <fieldset key={productId} className={styles.nestedSection}>
              <legend>{label}</legend>
              {!option && !pending && (
                <p className={styles.fieldHelp}>Producto no disponible en el catálogo público.</p>
              )}
              <ModelFields
                model={model}
                product={option}
                onChange={(next) =>
                  onChange({
                    ...payload,
                    alternatives: payload.alternatives.map((item) =>
                      item.productId === productId ? { productId, ...next } : item
                    ),
                  })
                }
              />
              <ListActions
                label={label}
                index={index}
                count={payload.alternatives.length}
                onMove={(direction) =>
                  onChange({
                    ...payload,
                    alternatives: move(payload.alternatives, index, direction),
                  })
                }
                onRemove={() =>
                  onChange({
                    ...payload,
                    alternatives: payload.alternatives.filter(
                      (item) => item.productId !== productId
                    ),
                  })
                }
              />
            </fieldset>
          );
        })}
      </div>
      <button
        type="button"
        ref={trigger}
        className={styles.secondaryButton}
        disabled={payload.alternatives.length >= MAX_COMPARISON_ALTERNATIVES}
        onClick={() => onOpenProductPicker(trigger)}
      >
        Buscar productos para comparar
      </button>
      <fieldset className={styles.nestedSection}>
        <legend>Características técnicas</legend>
        <label>
          Añadir característica
          <select
            className={styles.textInput}
            value=""
            onChange={(e) => {
              if (e.target.value)
                onChange({ ...payload, fields: [...payload.fields, e.target.value] });
            }}
            disabled={payload.fields.length >= MAX_COMPARISON_ROWS || fields.length === 0}
          >
            <option value="">Selecciona una característica</option>
            {fields
              .filter(({ key }) => !payload.fields.includes(key))
              .map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        <ul className={styles.nestedList}>
          {payload.fields.map((key, index) => {
            const label = fields.find((field) => field.key === key)?.label ?? key;
            return (
              <li key={key} className={styles.nestedInlineRow}>
                <span>{label}</span>
                <ListActions
                  label={label}
                  index={index}
                  count={payload.fields.length}
                  onMove={(direction) =>
                    onChange({ ...payload, fields: move(payload.fields, index, direction) })
                  }
                  onRemove={() =>
                    onChange({
                      ...payload,
                      fields: payload.fields.filter((field) => field !== key),
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      </fieldset>
      <details>
        <summary>Vista previa de la comparación</summary>
        <ProductComparisonBlock payload={payload} currentId={product.id} products={products} />
        {(!payload.enabled || !payload.alternatives.length || !payload.fields.length) && (
          <p className={styles.fieldHelp}>
            Activa la comparación y selecciona al menos un producto y una característica.
          </p>
        )}
      </details>
    </div>
  );
}
