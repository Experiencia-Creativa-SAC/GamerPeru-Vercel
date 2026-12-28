"use client";

import Image from "next/image";
import { ArrowDown, ArrowUp, ImagePlus, Plus, Trash2 } from "lucide-react";
import type { BlogMediaOption, BlogProductOption } from "@/lib/blog/admin-reader";
import type { BlogBlock, BlogProductReference } from "@/lib/blog/contract";
import styles from "./blog.module.css";

export const blockTypes = {
  heading: "Encabezado",
  paragraph: "Párrafo",
  image: "Imagen",
  list: "Lista",
  table: "Tabla",
  comparison: "Comparativa de productos",
} as const;

export function newBlock(type: BlogBlock["type"]): BlogBlock {
  switch (type) {
    case "heading":
      return { type, level: 2, text: "" };
    case "paragraph":
      return { type, runs: [{ text: "" }] };
    case "image":
      return { type, image: { assetId: "", alt: "" } };
    case "list":
      return { type, ordered: false, items: [[{ text: "" }]] };
    case "table":
      return { type, table: { headings: ["", ""], rows: [["", ""]] } };
    case "comparison":
      return { type, title: "", models: [], fields: [] };
  }
}

type Run = Extract<BlogBlock, { type: "paragraph" }>["runs"][number];

function RunsEditor({
  runs,
  onChange,
  label,
}: {
  runs: Run[];
  onChange: (runs: Run[]) => void;
  label: string;
}) {
  const patch = (index: number, values: Partial<Run>) =>
    onChange(runs.map((run, i) => (i === index ? { ...run, ...values } : run)));
  return (
    <div className={styles.runs}>
      {runs.map((run, index) => (
        <div className={styles.run} key={index}>
          <label className={styles.field}>
            {index === 0 ? label : "Fragmento " + (index + 1)}
            <textarea
              rows={runs.length > 1 ? 2 : 4}
              maxLength={4000}
              value={run.text}
              onChange={(e) => patch(index, { text: e.target.value })}
            />
          </label>
          <div className={styles.runTools}>
            <button
              type="button"
              className={styles.toggle}
              aria-pressed={Boolean(run.strong)}
              onClick={() => patch(index, { strong: !run.strong })}
              aria-label={"Negrita, fragmento " + (index + 1)}
            >
              <b>N</b>
            </button>
            <button
              type="button"
              className={styles.toggle}
              aria-pressed={Boolean(run.emphasis)}
              onClick={() => patch(index, { emphasis: !run.emphasis })}
              aria-label={"Cursiva, fragmento " + (index + 1)}
            >
              <i>C</i>
            </button>
            <input
              aria-label={"Enlace del fragmento " + (index + 1)}
              placeholder="Enlace opcional"
              maxLength={2048}
              value={run.href ?? ""}
              onChange={(e) => patch(index, { href: e.target.value || undefined })}
            />
            {runs.length > 1 && (
              <button
                type="button"
                className={styles.iconButton}
                aria-label={"Quitar fragmento " + (index + 1)}
                onClick={() => onChange(runs.filter((_, i) => i !== index))}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      ))}
      <button
        type="button"
        className={styles.textButton}
        disabled={runs.length >= 40}
        onClick={() => onChange([...runs, { text: "" }])}
      >
        Añadir fragmento con formato
      </button>
    </div>
  );
}

export function MediaTile({
  image,
  media,
  onSelect,
  onChange,
  onRemove,
  name,
}: {
  image: { assetId: string; alt: string; caption?: string } | null;
  media?: BlogMediaOption;
  onSelect: () => void;
  onChange: (image: { assetId: string; alt: string; caption?: string }) => void;
  onRemove?: () => void;
  name: string;
}) {
  return (
    <div className={styles.mediaField}>
      <div className={styles.mediaBox}>
        {media?.url ? (
          <Image src={media.url} alt="" width={480} height={240} unoptimized />
        ) : (
          <ImagePlus size={24} aria-hidden="true" />
        )}
        <div>
          <span>{media?.name ?? (image?.assetId ? "Imagen vinculada" : name)}</span>
          <button type="button" className={styles.textButton} onClick={onSelect}>
            {image?.assetId ? "Cambiar imagen" : "Elegir de Multimedia"}
          </button>
          {image?.assetId && onRemove && (
            <button type="button" className={styles.textButton} onClick={onRemove}>
              Quitar imagen
            </button>
          )}
        </div>
      </div>
      {image?.assetId && (
        <>
          <label className={styles.field}>
            Texto alternativo
            <input
              maxLength={255}
              value={image.alt}
              onChange={(e) => onChange({ ...image, alt: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            Pie de imagen <small>Opcional</small>
            <input
              maxLength={240}
              value={image.caption ?? ""}
              onChange={(e) => onChange({ ...image, caption: e.target.value || undefined })}
            />
          </label>
        </>
      )}
    </div>
  );
}

export function ProductReference({
  entry,
  option,
  onRemove,
}: {
  entry: BlogProductReference;
  option?: BlogProductOption;
  onRemove: () => void;
}) {
  const variant = option?.variants.find(({ id }) => id === entry.variantId);
  return (
    <li className={styles.reference}>
      <span>
        <strong>{option?.name ?? "Producto vinculado"}</strong>
        <small>
          {entry.variantId
            ? (variant?.title ?? "Variante fuera del catálogo")
            : "Sin fijar variante"}
          {option?.status === "ARCHIVED"
            ? " · Archivado"
            : option && !option.visibleInCatalog
              ? " · Oculto en la tienda"
              : ""}
        </small>
      </span>
      <button
        type="button"
        className={styles.iconButton}
        onClick={onRemove}
        aria-label={"Quitar " + (option?.name ?? "producto")}
      >
        <Trash2 size={16} aria-hidden="true" />
      </button>
    </li>
  );
}

function TableFields({
  block,
  onChange,
}: {
  block: Extract<BlogBlock, { type: "table" }>;
  onChange: (block: BlogBlock) => void;
}) {
  const { headings, rows } = block.table;
  const change = (headings: string[], rows: string[][]) =>
    onChange({ ...block, table: { headings, rows } });
  return (
    <>
      <div
        className={styles.tableViewport}
        tabIndex={0}
        role="region"
        aria-label="Celdas de la tabla"
      >
        <table>
          <thead>
            <tr>
              {headings.map((heading, j) => (
                <th key={j}>
                  <input
                    value={heading}
                    maxLength={320}
                    aria-label={"Encabezado de columna " + (j + 1)}
                    onChange={(e) =>
                      change(
                        headings.map((value, i) => (i === j ? e.target.value : value)),
                        rows
                      )
                    }
                  />
                  {headings.length > 2 && (
                    <button
                      type="button"
                      className={styles.textButton}
                      onClick={() =>
                        change(
                          headings.filter((_, i) => i !== j),
                          rows.map((row) => row.filter((_, i) => i !== j))
                        )
                      }
                      aria-label={"Quitar columna " + (j + 1)}
                    >
                      Quitar
                    </button>
                  )}
                </th>
              ))}
              <th scope="col">Fila</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>
                    <input
                      value={cell}
                      maxLength={320}
                      aria-label={"Fila " + (i + 1) + ", columna " + (j + 1)}
                      onChange={(e) =>
                        change(
                          headings,
                          rows.map((r, k) =>
                            k === i ? r.map((v, n) => (n === j ? e.target.value : v)) : r
                          )
                        )
                      }
                    />
                  </td>
                ))}
                <td>
                  <button
                    type="button"
                    className={styles.iconButton}
                    disabled={rows.length < 2}
                    aria-label={"Quitar fila " + (i + 1)}
                    onClick={() =>
                      change(
                        headings,
                        rows.filter((_, j) => j !== i)
                      )
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.tools}>
        <button
          type="button"
          className={styles.secondary}
          disabled={rows.length >= 30}
          onClick={() => change(headings, [...rows, headings.map(() => "")])}
        >
          Añadir fila
        </button>
        <button
          type="button"
          className={styles.secondary}
          disabled={headings.length >= 8}
          onClick={() =>
            change(
              [...headings, ""],
              rows.map((row) => [...row, ""])
            )
          }
        >
          Añadir columna
        </button>
      </div>
    </>
  );
}

export function BlogBlockEditor({
  block,
  position,
  last,
  media,
  products,
  onChange,
  onImage,
  onProduct,
  move,
  remove,
}: {
  block: BlogBlock;
  position: number;
  last: boolean;
  media: ReadonlyMap<string, BlogMediaOption>;
  products: ReadonlyMap<string, BlogProductOption>;
  onChange: (block: BlogBlock) => void;
  onImage: () => void;
  onProduct: () => void;
  move: (direction: -1 | 1) => void;
  remove: () => void;
}) {
  const number = position + 1;
  return (
    <section
      className={styles.block}
      aria-label={"Bloque " + number + ": " + blockTypes[block.type]}
    >
      <header className={styles.blockHead}>
        <strong>{blockTypes[block.type]}</strong>
        <div className={styles.tools}>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={"Subir bloque " + number}
            disabled={!position}
            onClick={() => move(-1)}
          >
            <ArrowUp size={17} />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={"Bajar bloque " + number}
            disabled={last}
            onClick={() => move(1)}
          >
            <ArrowDown size={17} />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label={"Quitar bloque " + number}
            onClick={remove}
          >
            <Trash2 size={17} />
          </button>
        </div>
      </header>
      {block.type === "heading" && (
        <div className={styles.fieldRow}>
          <label className={styles.field}>
            Texto del encabezado
            <input
              value={block.text}
              maxLength={160}
              onChange={(e) => onChange({ ...block, text: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            Nivel
            <select
              value={block.level}
              onChange={(e) => onChange({ ...block, level: e.target.value === "3" ? 3 : 2 })}
            >
              <option value="2">H2</option>
              <option value="3">H3</option>
            </select>
          </label>
        </div>
      )}
      {block.type === "paragraph" && (
        <RunsEditor
          label="Texto del párrafo"
          runs={block.runs}
          onChange={(runs) => onChange({ ...block, runs })}
        />
      )}
      {block.type === "image" && (
        <MediaTile
          name="Imagen del bloque"
          image={block.image}
          media={media.get(block.image.assetId)}
          onSelect={onImage}
          onChange={(image) => onChange({ ...block, image })}
        />
      )}
      {block.type === "list" && (
        <>
          <label className={styles.field}>
            Tipo
            <select
              value={block.ordered ? "ordered" : "unordered"}
              onChange={(e) => onChange({ ...block, ordered: e.target.value === "ordered" })}
            >
              <option value="unordered">Con viñetas</option>
              <option value="ordered">Numerada</option>
            </select>
          </label>
          {block.items.map((item, i) => (
            <div className={styles.listItem} key={i}>
              <RunsEditor
                label={"Elemento " + (i + 1)}
                runs={item}
                onChange={(next) =>
                  onChange({
                    ...block,
                    items: block.items.map((value, index) => (index === i ? next : value)),
                  })
                }
              />
              {block.items.length > 1 && (
                <button
                  type="button"
                  className={styles.textButton}
                  aria-label={"Quitar elemento " + (i + 1)}
                  onClick={() =>
                    onChange({ ...block, items: block.items.filter((_, index) => index !== i) })
                  }
                >
                  Quitar elemento
                </button>
              )}
            </div>
          ))}
          <button
            type="button"
            className={styles.secondary}
            disabled={block.items.length >= 24}
            onClick={() => onChange({ ...block, items: [...block.items, [{ text: "" }]] })}
          >
            Añadir elemento
          </button>
        </>
      )}
      {block.type === "table" && <TableFields block={block} onChange={onChange} />}
      {block.type === "comparison" &&
        (() => {
          const fields = new Map<string, string>(block.fields.map((key) => [key, key]));
          for (const model of block.models)
            for (const field of products.get(model.productId)?.fields ?? [])
              fields.set(field.key, field.label);
          return (
            <>
              <label className={styles.field}>
                Título de la comparación
                <input
                  value={block.title}
                  maxLength={120}
                  onChange={(e) => onChange({ ...block, title: e.target.value })}
                />
              </label>
              <ul className={styles.references}>
                {block.models.map((entry) => (
                  <ProductReference
                    key={entry.productId + ":" + (entry.variantId ?? "")}
                    entry={entry}
                    option={products.get(entry.productId)}
                    onRemove={() =>
                      onChange({
                        ...block,
                        models: block.models.filter((model) => model !== entry),
                      })
                    }
                  />
                ))}
              </ul>
              <button
                type="button"
                className={styles.secondary}
                onClick={onProduct}
                disabled={block.models.length >= 4}
              >
                <Plus size={16} /> Añadir modelo
              </button>
              {fields.size > 0 && (
                <fieldset className={styles.choices}>
                  <legend>Características a comparar</legend>
                  {[...fields.entries()].map(([key, label]) => (
                    <label key={key} className={styles.choice}>
                      <input
                        type="checkbox"
                        checked={block.fields.includes(key)}
                        disabled={!block.fields.includes(key) && block.fields.length >= 12}
                        onChange={(e) =>
                          onChange({
                            ...block,
                            fields: e.target.checked
                              ? [...block.fields, key]
                              : block.fields.filter((field) => field !== key),
                          })
                        }
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              )}
            </>
          );
        })()}
    </section>
  );
}
