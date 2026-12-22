"use client";

import Image from "next/image";
import React, { createContext, useContext, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Search, Trash2 } from "lucide-react";
import { searchPdpAccessoriesAction } from "@/lib/admin/catalog/pdp-actions";
import { formatCurrency } from "@/lib/utils/currency";
import {
  PDP_RECOMMENDATION_LIMITS,
  type ProductPdpConfig,
  type PdpSize,
} from "@/lib/catalog/product-pdp-config";
import type { ProductPdpAccessory } from "@/lib/catalog/product-detail-types";
import styles from "./product-pdp-fields.module.css";

type Variant = { id: string; title: string; sku: string; attributes: Record<string, string> };
type Media = {
  mediaAssetId: string;
  variantId: string | null;
  publicUrl: string | null;
  mimeType: string;
};
export type ProductPdpFieldsSection =
  | "rating"
  | "gift"
  | "recommendation"
  | "variants"
  | "accessories"
  | "sizeGuide"
  | "dimensions"
  | "specifications"
  | "packageContents"
  | "support";
interface Props {
  value: ProductPdpConfig;
  onChange: (value: ProductPdpConfig) => void;
  productId?: string;
  variants?: Variant[];
  media?: Media[];
  /** Render just one block inside the new page step; omit to keep the full legacy editor. */
  section?: ProductPdpFieldsSection;
  onAccessoryOptions?: (options: ProductPdpAccessory[]) => void;
}

const SectionContext = createContext<ProductPdpFieldsSection | undefined>(undefined);

function FieldsSection({
  section,
  title,
  open,
  children,
}: {
  section: ProductPdpFieldsSection;
  title: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  const selected = useContext(SectionContext);
  if (selected) {
    if (selected !== section && !(section === "sizeGuide" && selected === "dimensions"))
      return null;
    return <div className={styles.inlineSection}>{children}</div>;
  }
  return (
    <details className={styles.section} open={open}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  min,
  max,
  step,
  maxLength = type === "url" ? 500 : 300,
}: {
  label: string;
  value: string | number | null;
  onChange: (value: string) => void;
  type?: string;
  min?: number;
  max?: number;
  step?: string;
  maxLength?: number;
}) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        type={type}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value)}
        min={min}
        max={max}
        step={step}
        maxLength={maxLength}
      />
    </label>
  );
}
function Toggle({
  label,
  checked,
  onChange,
  secondary = false,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  secondary?: boolean;
}) {
  const section = useContext(SectionContext);
  // The page step owns the main visibility control. Keep independent secondary switches.
  if (section && section !== "rating" && !secondary) return null;
  return (
    <label className={styles.toggle}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}
function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className={styles.remove} onClick={onClick} aria-label={label}>
      <Trash2 size={15} />
    </button>
  );
}
const numeric = (value: string) => (value === "" ? null : Number(value));
const blankSize = (): PdpSize => ({
  name: "",
  weight: "",
  lengthMm: null,
  widthMm: null,
  heightMm: null,
  handMin: null,
  handMax: null,
});

export function ProductPdpFields({
  value,
  onChange,
  productId,
  variants = [],
  media = [],
  section,
  onAccessoryOptions,
}: Props) {
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<ProductPdpAccessory[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!productId || (section && section !== "accessories")) return;
    let cancelled = false;
    void searchPdpAccessoriesAction({
      productId,
      search: "",
      selectedIds: value.accessories.variantIds,
    })
      .then((result) => {
        if (cancelled) return;
        setOptions(result.items);
        setError(result.error ?? "");
      })
      .catch(() => {
        if (!cancelled) setError("No se pudo consultar el catálogo.");
      });
    return () => {
      cancelled = true;
    };
    // The initial lookup loads labels for persisted selections; later searches are explicit.
  }, [productId, section]);
  useEffect(() => {
    onAccessoryOptions?.(options);
  }, [options, onAccessoryOptions]);
  const recommendation = value.recommendation;
  const { points } = recommendation;
  const updateRecommendation = (patch: Partial<typeof recommendation>) =>
    onChange({ ...value, recommendation: { ...recommendation, ...patch } });
  const movePoint = (index: number, destination: number) => {
    const point = points[index];
    const neighbor = points[destination];
    if (point === undefined || neighbor === undefined) return;
    const reordered = [...points];
    reordered[index] = neighbor;
    reordered[destination] = point;
    updateRecommendation({ points: reordered });
  };
  const updateSize = (index: number, patch: Partial<PdpSize>) =>
    onChange({
      ...value,
      sizeGuide: {
        ...value.sizeGuide,
        sizes: value.sizeGuide.sizes.map((size, row) =>
          row === index ? { ...size, ...patch } : size
        ),
      },
    });
  const searchOptions = async () => {
    if (!productId) return;
    setLoading(true);
    setError("");
    try {
      const result = await searchPdpAccessoriesAction({
        productId,
        search,
        selectedIds: value.accessories.variantIds,
      });
      setOptions((previous) => [
        ...previous.filter(
          (option) =>
            value.accessories.variantIds.includes(option.id) &&
            !result.items.some((item) => item.id === option.id)
        ),
        ...result.items,
      ]);
      setError(result.error ?? "");
    } catch {
      setError("No se pudo consultar el catálogo.");
    } finally {
      setLoading(false);
    }
  };
  return (
    <SectionContext.Provider value={section}>
      <section
        className={section ? styles.embedded : styles.root}
        aria-label="Configuración de la ficha de tienda"
      >
        {!section && (
          <header>
            <h3>Ficha de tienda</h3>
            <p>Activa los bloques que necesites. Los campos vacíos se ocultan automáticamente.</p>
          </header>
        )}
        <FieldsSection section="rating" title="Precios y reseñas" open>
          <p>
            El precio y el precio anterior se editan en Colores, tallas y precios. Publica
            únicamente calificaciones respaldadas por reseñas reales.
          </p>
          <Toggle
            label="Mostrar calificación y reseñas"
            checked={value.rating.enabled}
            onChange={(enabled) => onChange({ ...value, rating: { ...value.rating, enabled } })}
          />
          <div className={styles.grid}>
            <Field
              label="Promedio (0 a 5)"
              type="number"
              min={0}
              max={5}
              step="0.1"
              value={value.rating.average}
              onChange={(input) =>
                onChange({ ...value, rating: { ...value.rating, average: numeric(input) } })
              }
            />
            <Field
              label="Cantidad de reseñas"
              type="number"
              min={0}
              max={1000000}
              step="1"
              value={value.rating.count}
              onChange={(input) =>
                onChange({ ...value, rating: { ...value.rating, count: numeric(input) } })
              }
            />
          </div>
        </FieldsSection>
        <FieldsSection section="recommendation" title="Recomendación Gamer Perú">
          <Toggle
            label="Mostrar Recomendación Gamer Perú"
            checked={recommendation.enabled}
            onChange={(enabled) => updateRecommendation({ enabled })}
          />
          <Field
            label="Encabezado secundario"
            value={recommendation.heading}
            maxLength={PDP_RECOMMENDATION_LIMITS.heading}
            onChange={(heading) => updateRecommendation({ heading })}
          />
          <label className={styles.field}>
            <span>Introducción (opcional)</span>
            <textarea
              rows={3}
              maxLength={PDP_RECOMMENDATION_LIMITS.intro}
              value={recommendation.intro}
              onChange={(event) => updateRecommendation({ intro: event.target.value })}
            />
          </label>
          {points.map((point, index) => (
            <fieldset className={styles.row} key={index}>
              <legend>Punto {index + 1}</legend>
              <Field
                label="Recomendación"
                value={point}
                maxLength={PDP_RECOMMENDATION_LIMITS.point}
                onChange={(text) =>
                  updateRecommendation({
                    points: points.map((item, row) => (row === index ? text : item)),
                  })
                }
              />
              <div className={styles.pointActions}>
                <button
                  type="button"
                  aria-label={`Subir punto ${index + 1}`}
                  disabled={index === 0}
                  onClick={() => movePoint(index, index - 1)}
                >
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={`Bajar punto ${index + 1}`}
                  disabled={index === points.length - 1}
                  onClick={() => movePoint(index, index + 1)}
                >
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <Remove
                  label={`Eliminar punto ${index + 1}`}
                  onClick={() =>
                    updateRecommendation({ points: points.filter((_, row) => row !== index) })
                  }
                />
              </div>
            </fieldset>
          ))}
          <div>
            <button
              type="button"
              disabled={points.length >= PDP_RECOMMENDATION_LIMITS.points}
              onClick={() => updateRecommendation({ points: [...points, ""] })}
            >
              <Plus size={15} aria-hidden="true" /> Añadir punto
            </button>
          </div>
        </FieldsSection>

        <FieldsSection section="gift" title="Regalo con tu compra">
          <Toggle
            label="Activar banner de regalo por compra"
            checked={value.gift.enabled}
            onChange={(enabled) => onChange({ ...value, gift: { ...value.gift, enabled } })}
          />
          <div className={styles.grid}>
            <Field
              label="Etiqueta superior"
              value={value.gift.label}
              onChange={(label) => onChange({ ...value, gift: { ...value.gift, label } })}
            />
            <Field
              label="Título del regalo"
              value={value.gift.title}
              onChange={(title) => onChange({ ...value, gift: { ...value.gift, title } })}
            />
          </div>
          <Field
            label="Descripción corta"
            value={value.gift.description}
            onChange={(description) => onChange({ ...value, gift: { ...value.gift, description } })}
          />
        </FieldsSection>
        <FieldsSection section="variants" title="Colores, tallas y miniaturas">
          <p>
            Elige una imagen de la galería de este producto. Puedes cargarla en Imágenes. Las
            combinaciones sin atributos completos conservan el selector por nombre de variante.
          </p>
          {!variants.length && (
            <p>Guarda el producto y crea sus variantes para asociarles una miniatura.</p>
          )}
          {variants.map((variant) => {
            const current = value.variants[variant.id] ?? {
              color: String(variant.attributes.colorway ?? variant.attributes.color ?? ""),
              size: String(variant.attributes.size ?? variant.attributes.talla ?? ""),
              mediaAssetId: null,
            };
            const update = (patch: Partial<typeof current>) =>
              onChange({
                ...value,
                variants: { ...value.variants, [variant.id]: { ...current, ...patch } },
              });
            return (
              <fieldset className={styles.row} key={variant.id}>
                <legend>
                  {variant.title} · {variant.sku}
                </legend>
                <div className={styles.grid}>
                  <Field
                    label="Color"
                    value={current.color}
                    onChange={(color) => update({ color })}
                  />
                  <Field
                    label="Talla (Mini, Med, Max o personalizada)"
                    value={current.size}
                    onChange={(size) => update({ size })}
                  />
                  <label className={styles.field}>
                    <span>Miniatura</span>
                    <select
                      value={current.mediaAssetId ?? ""}
                      onChange={(event) => update({ mediaAssetId: event.target.value || null })}
                    >
                      <option value="">Usar imagen de variante automáticamente</option>
                      {media
                        .filter(
                          (image) =>
                            image.publicUrl &&
                            image.mimeType.startsWith("image/") &&
                            (!image.variantId || image.variantId === variant.id)
                        )
                        .map((image, index) => (
                          <option key={image.mediaAssetId} value={image.mediaAssetId}>
                            Imagen {index + 1}
                            {image.variantId ? " · De esta variante" : " · General"}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                {current.mediaAssetId &&
                  media.find((image) => image.mediaAssetId === current.mediaAssetId)?.publicUrl && (
                    <Image
                      unoptimized
                      className={styles.preview}
                      src={
                        media.find((image) => image.mediaAssetId === current.mediaAssetId)!
                          .publicUrl!
                      }
                      alt={`Miniatura de ${variant.title}`}
                      width={64}
                      height={64}
                      loading="lazy"
                    />
                  )}
              </fieldset>
            );
          })}
        </FieldsSection>
        <FieldsSection section="accessories" title="Más accesorios">
          <Toggle
            label="Mostrar sección Más Accesorios"
            checked={value.accessories.enabled}
            onChange={(enabled) =>
              onChange({ ...value, accessories: { ...value.accessories, enabled } })
            }
          />
          <p>
            Vincula hasta 12 variantes publicadas del catálogo. Se añadirán como líneas
            independientes con su precio vigente. Para crear un accesorio nuevo, usa Nuevo producto
            y luego vincúlalo aquí.
          </p>
          {productId ? (
            <>
              <div className={styles.search}>
                <label className={styles.field}>
                  <span>Buscar por producto o SKU</span>
                  <input
                    value={search}
                    maxLength={100}
                    onChange={(event) => setSearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        void searchOptions();
                      }
                    }}
                  />
                </label>
                <button type="button" onClick={() => void searchOptions()} disabled={loading}>
                  <Search size={16} />
                  {loading ? "Buscando…" : "Buscar"}
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
              <div className={styles.options}>
                {options.map((option) => {
                  const checked = value.accessories.variantIds.includes(option.id);
                  return (
                    <label key={option.id} className={styles.option}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!checked && value.accessories.variantIds.length >= 12}
                        onChange={() =>
                          onChange({
                            ...value,
                            accessories: {
                              ...value.accessories,
                              variantIds: checked
                                ? value.accessories.variantIds.filter((id) => id !== option.id)
                                : [...value.accessories.variantIds, option.id],
                            },
                          })
                        }
                      />
                      {option.imageUrl && (
                        <Image
                          unoptimized
                          src={option.imageUrl}
                          alt=""
                          width={40}
                          height={40}
                          loading="lazy"
                        />
                      )}
                      <span>{option.name}</span>
                      <strong>{formatCurrency(option.priceCents)}</strong>
                    </label>
                  );
                })}
                {!options.length && <p>No hay resultados. Busca un producto publicado.</p>}
              </div>
              {value.accessories.variantIds
                .filter((id) => !options.some((item) => item.id === id))
                .map((id) => (
                  <div className={styles.option} key={id}>
                    <span>Variante no disponible ({id.slice(-8)})</span>
                    <Remove
                      label="Desvincular accesorio no disponible"
                      onClick={() =>
                        onChange({
                          ...value,
                          accessories: {
                            ...value.accessories,
                            variantIds: value.accessories.variantIds.filter((item) => item !== id),
                          },
                        })
                      }
                    />
                  </div>
                ))}
            </>
          ) : (
            <p>Guarda el producto para buscar y vincular accesorios.</p>
          )}
        </FieldsSection>
        <FieldsSection section="sizeGuide" title="Guía de tallas y dimensiones">
          <Toggle
            label="Mostrar calculador de talla"
            checked={value.sizeGuide.enabled}
            onChange={(enabled) =>
              onChange({ ...value, sizeGuide: { ...value.sizeGuide, enabled } })
            }
          />
          <Toggle
            label="Mostrar acordeón Dimensiones"
            checked={value.dimensionsEnabled}
            onChange={(dimensionsEnabled) => onChange({ ...value, dimensionsEnabled })}
          />
          {section !== "dimensions" && (
            <p>
              Rangos de mano: mínimo incluido y máximo excluido. Deja un extremo vacío para un rango
              abierto. Sin rango, la talla solo se muestra para comparar.
            </p>
          )}
          {section === "dimensions" && (
            <p>
              Completa las medidas de cada talla en milímetros. La tienda también las convierte a
              pulgadas. Las tallas son las mismas de la Guía de tallas.
            </p>
          )}
          {value.sizeGuide.sizes.map((size, index) => (
            <fieldset key={index} className={styles.row}>
              <legend>Talla {index + 1}</legend>
              <div className={styles.rowHeader}>
                <Field
                  label="Nombre"
                  value={size.name}
                  onChange={(name) => updateSize(index, { name })}
                />
                <Remove
                  label={`Eliminar talla ${index + 1}`}
                  onClick={() =>
                    onChange({
                      ...value,
                      sizeGuide: {
                        ...value.sizeGuide,
                        sizes: value.sizeGuide.sizes.filter((_, row) => row !== index),
                      },
                    })
                  }
                />
              </div>
              <div className={styles.grid}>
                {section !== "sizeGuide" && (
                  <Field
                    label="Peso (ej. 45 ± 2 g)"
                    value={size.weight}
                    onChange={(weight) => updateSize(index, { weight })}
                  />
                )}
                {(
                  [
                    ["lengthMm", "Largo (mm)"],
                    ["widthMm", "Ancho (mm)"],
                    ["heightMm", "Alto (mm)"],
                    ["handMin", "Mano mínima (cm)"],
                    ["handMax", "Mano máxima (cm)"],
                  ] as const
                )
                  .filter(([key]) =>
                    section === "sizeGuide"
                      ? key.startsWith("hand")
                      : section === "dimensions"
                        ? !key.startsWith("hand")
                        : true
                  )
                  .map(([key, label]) => (
                    <Field
                      key={key}
                      label={label}
                      type="number"
                      min={key.startsWith("hand") ? 15 : 0.1}
                      max={key.startsWith("hand") ? 22 : 3000}
                      step="0.1"
                      value={size[key]}
                      onChange={(input) => updateSize(index, { [key]: numeric(input) })}
                    />
                  ))}
              </div>
            </fieldset>
          ))}
          <button
            type="button"
            disabled={value.sizeGuide.sizes.length >= 6}
            onClick={() =>
              onChange({
                ...value,
                sizeGuide: { ...value.sizeGuide, sizes: [...value.sizeGuide.sizes, blankSize()] },
              })
            }
          >
            <Plus size={15} />
            Añadir talla
          </button>
        </FieldsSection>
        <FieldsSection section="specifications" title="Especificaciones y destacados">
          <Toggle
            label="Mostrar grilla de especificaciones rápidas"
            secondary
            checked={value.highlightsEnabled}
            onChange={(highlightsEnabled) => onChange({ ...value, highlightsEnabled })}
          />
          <Toggle
            label="Mostrar acordeón Especificaciones"
            checked={value.specificationsEnabled}
            onChange={(specificationsEnabled) => onChange({ ...value, specificationsEnabled })}
          />
          <p>
            Se usa la ficha técnica actual. Estas filas opcionales permiten añadir atributos con una
            nota debajo del valor.
          </p>
          {value.specifications.map((spec, index) => (
            <div className={styles.row} key={index}>
              <div className={styles.grid}>
                {(["label", "value", "note"] as const).map((key) => (
                  <Field
                    key={key}
                    label={{ label: "Atributo", value: "Valor", note: "Nota opcional" }[key]}
                    value={spec[key]}
                    onChange={(input) =>
                      onChange({
                        ...value,
                        specifications: value.specifications.map((row, i) =>
                          i === index ? { ...row, [key]: input } : row
                        ),
                      })
                    }
                  />
                ))}
              </div>
              <Remove
                label={`Eliminar especificación ${index + 1}`}
                onClick={() =>
                  onChange({
                    ...value,
                    specifications: value.specifications.filter((_, row) => row !== index),
                  })
                }
              />
            </div>
          ))}
          <button
            type="button"
            disabled={value.specifications.length >= 60}
            onClick={() =>
              onChange({
                ...value,
                specifications: [...value.specifications, { label: "", value: "", note: "" }],
              })
            }
          >
            <Plus size={15} />
            Añadir especificación
          </button>
        </FieldsSection>
        <FieldsSection section="packageContents" title="Contenido de la caja">
          <Toggle
            label="Mostrar acordeón Contenido de la caja"
            checked={value.packageContents.enabled}
            onChange={(enabled) =>
              onChange({ ...value, packageContents: { ...value.packageContents, enabled } })
            }
          />
          {value.packageContents.editions.map((edition, editionIndex) => {
            const update = (patch: Partial<typeof edition>) =>
              onChange({
                ...value,
                packageContents: {
                  ...value.packageContents,
                  editions: value.packageContents.editions.map((row, index) =>
                    index === editionIndex ? { ...row, ...patch } : row
                  ),
                },
              });
            return (
              <fieldset className={styles.row} key={editionIndex}>
                <legend>Edición {editionIndex + 1}</legend>
                <div className={styles.rowHeader}>
                  <Field
                    label="Nombre de la edición"
                    value={edition.name}
                    onChange={(name) => update({ name })}
                  />
                  <Remove
                    label={`Eliminar edición ${editionIndex + 1}`}
                    onClick={() =>
                      onChange({
                        ...value,
                        packageContents: {
                          ...value.packageContents,
                          editions: value.packageContents.editions.filter(
                            (_, index) => index !== editionIndex
                          ),
                        },
                      })
                    }
                  />
                </div>
                <label className={styles.field}>
                  <span>Color de la etiqueta</span>
                  <select
                    value={edition.badge}
                    onChange={(event) =>
                      update({ badge: event.target.value as typeof edition.badge })
                    }
                  >
                    <option value="neutral">Neutro</option>
                    <option value="gold">Dorado</option>
                    <option value="blue">Azul</option>
                  </select>
                </label>
                {edition.items.map((item, itemIndex) => (
                  <div className={styles.itemRow} key={itemIndex}>
                    {(["name", "note", "quantity"] as const).map((key) => (
                      <Field
                        key={key}
                        label={
                          {
                            name: "Nombre del ítem",
                            note: "Nota opcional",
                            quantity: "Cantidad (ej. 1 o 20)",
                          }[key]
                        }
                        value={item[key]}
                        onChange={(input) =>
                          update({
                            items: edition.items.map((row, i) =>
                              i === itemIndex ? { ...row, [key]: input } : row
                            ),
                          })
                        }
                      />
                    ))}
                    <Remove
                      label={`Eliminar ítem ${itemIndex + 1}`}
                      onClick={() =>
                        update({ items: edition.items.filter((_, index) => index !== itemIndex) })
                      }
                    />
                  </div>
                ))}
                <button
                  type="button"
                  disabled={edition.items.length >= 30}
                  onClick={() =>
                    update({ items: [...edition.items, { name: "", note: "", quantity: "1" }] })
                  }
                >
                  <Plus size={15} />
                  Añadir ítem
                </button>
              </fieldset>
            );
          })}
          <button
            type="button"
            disabled={value.packageContents.editions.length >= 2}
            onClick={() =>
              onChange({
                ...value,
                packageContents: {
                  ...value.packageContents,
                  editions: [
                    ...value.packageContents.editions,
                    { name: "", badge: "neutral", items: [] },
                  ],
                },
              })
            }
          >
            <Plus size={15} />
            Añadir edición
          </button>
        </FieldsSection>
        <FieldsSection section="support" title="Garantía, soporte y envío">
          <div className={styles.grid}>
            {(["warranty", "manualUrl", "driverUrl", "shippingNote"] as const).map((key) => (
              <Field
                key={key}
                label={
                  {
                    warranty: "Texto de garantía",
                    manualUrl: "URL del manual",
                    driverUrl: "URL del web-hub / driver",
                    shippingNote: "Nota de envío",
                  }[key]
                }
                type={key.endsWith("Url") ? "url" : "text"}
                value={value.support[key]}
                onChange={(input) =>
                  onChange({ ...value, support: { ...value.support, [key]: input } })
                }
              />
            ))}
          </div>
        </FieldsSection>
      </section>
    </SectionContext.Provider>
  );
}
