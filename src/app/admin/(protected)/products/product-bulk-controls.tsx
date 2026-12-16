"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { ConfirmationDialog } from "@/components/admin/confirmation-dialog";
import {
  applyProductBulkOperation,
  previewProductDeletion,
  type ProductBulkOperation,
  type ProductBulkResult,
  type ProductBulkTarget,
} from "@/lib/admin/catalog/bulk-actions";
import styles from "./products.module.css";

export interface SelectableProduct extends ProductBulkTarget {
  name: string;
}

const labels = {
  archive: { title: "Archivar productos", button: "Archivar", icon: Archive },
  restore: { title: "Restaurar productos", button: "Restaurar", icon: ArchiveRestore },
  delete: { title: "Eliminar productos permanentemente", button: "Eliminar", icon: Trash2 },
};

function targets(products: readonly SelectableProduct[]) {
  return products.map(({ id, status, updatedAt }) => ({ id, status, updatedAt }));
}

interface DialogState {
  operation: ProductBulkOperation;
  products: SelectableProduct[];
  requestId: string;
}

const BulkContext = createContext<{
  ids: ReadonlySet<string>;
  rowCount: number;
  disabled: boolean;
  toggle(id: string): void;
  toggleAll(): void;
  open(operation: ProductBulkOperation, products: SelectableProduct[]): void;
}>(null!);

export function ProductBulkControls({
  products,
  archived,
  children,
}: {
  products: SelectableProduct[];
  archived: boolean;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [preview, setPreview] = useState<ProductBulkResult[] | null>(null);
  const [keyword, setKeyword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{
    operation: ProductBulkOperation;
    rows: (ProductBulkResult & { name: string })[];
  } | null>(null);
  const request = useRef<string | null>(null);
  const submitting = useRef(false);
  const selected = products.filter(({ id }) => selection.has(id));
  const ids = new Set(selected.map(({ id }) => id));

  const close = useCallback(() => {
    if (submitting.current) return;
    request.current = null;
    setDialog(null);
  }, []);

  function open(operation: ProductBulkOperation, choices: SelectableProduct[]) {
    if (submitting.current || !choices.length) return;
    const requestId = crypto.randomUUID();
    request.current = requestId;
    setError("");
    setKeyword("");
    setPreview(null);
    setDialog({ operation, products: choices, requestId });
    if (operation !== "delete") return;
    void previewProductDeletion(targets(choices)).then(
      (response) => {
        if (request.current !== requestId) return;
        if (response.success && response.data) setPreview(response.data);
        else setError(response.error ?? "No se pudo revisar la selección.");
      },
      () => {
        if (request.current === requestId)
          setError("No se pudo revisar la selección. Vuelve a intentarlo.");
      }
    );
  }

  const blocked = preview?.filter((row) => row.error) ?? [];
  const allowed =
    dialog?.products.filter((product) => !blocked.some(({ id }) => id === product.id)) ?? [];
  const needsKeyword = dialog?.operation === "delete" && dialog.products.length > 1;
  const confirmDisabled =
    dialog?.operation === "delete" &&
    (!preview || !allowed.length || (needsKeyword && keyword !== "ELIMINAR"));

  async function confirm() {
    if (!dialog || confirmDisabled || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await applyProductBulkOperation({
        operation: dialog.operation,
        targets: targets(allowed),
        requestId: dialog.requestId,
        confirmation: needsKeyword ? keyword : undefined,
      });
      if (!result.success || !result.data) {
        setError(result.error ?? "No se pudo completar la acción.");
        return;
      }
      const outcomes = new Map([...blocked, ...result.data].map((row) => [row.id, row]));
      setReport({
        operation: dialog.operation,
        rows: dialog.products.map(({ id, name }) => ({
          ...(outcomes.get(id) ?? { id, error: "Sin resultado disponible." }),
          name,
        })),
      });
      setSelection(new Set());
      request.current = null;
      setDialog(null);
      router.refresh();
    } catch {
      setError("No se pudo confirmar el resultado. Puedes reintentar la misma solicitud.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const lifecycle = archived ? "restore" : "archive";
  const LifecycleIcon = labels[lifecycle].icon;
  const archiveInstead =
    dialog?.products.filter(
      (row) =>
        row.status !== "ARCHIVED" &&
        blocked.some(
          ({ id, code }) =>
            id === row.id && (code === "PRODUCT_DELETE_BLOCKED" || code === "PRODUCT_HAS_ORDERS")
        )
    ) ?? [];

  return (
    <BulkContext.Provider
      value={{
        ids,
        rowCount: products.length,
        disabled: busy,
        toggle(id) {
          setSelection((previous) => {
            const next = new Set(previous);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
          });
        },
        toggleAll() {
          setSelection(
            ids.size === products.length ? new Set() : new Set(products.map(({ id }) => id))
          );
        },
        open,
      }}
    >
      {selected.length > 0 && (
        <section className={styles.bulkBar} aria-label="Acciones masivas">
          <strong role="status">
            {selected.length}{" "}
            {selected.length === 1 ? "producto seleccionado" : "productos seleccionados"}
          </strong>
          <div className={styles.bulkButtons}>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => setSelection(new Set())}
            >
              Cancelar selección
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => open(lifecycle, selected)}
            >
              <LifecycleIcon size={16} aria-hidden="true" /> {labels[lifecycle].button}
            </button>
            <button
              type="button"
              className={styles.bulkDanger}
              disabled={busy}
              onClick={() => open("delete", selected)}
            >
              <Trash2 size={16} aria-hidden="true" /> Eliminar
            </button>
          </div>
        </section>
      )}
      {report && (
        <section className={styles.bulkReport} aria-label="Resultado de la operación">
          <div className={styles.bulkReportHead}>
            <strong role="status">
              {report.rows.filter((row) => !row.error).length} de {report.rows.length} productos
              procesados
            </strong>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => setReport(null)}
            >
              Cerrar resultados
            </button>
          </div>
          <ul>
            {report.rows.map(({ id, name, error }) => (
              <li key={id}>
                <strong>{name}</strong> ·{" "}
                {error ??
                  { archive: "Archivado", restore: "Restaurado como oculto", delete: "Eliminado" }[
                    report.operation
                  ]}
              </li>
            ))}
          </ul>
        </section>
      )}
      {children}
      {dialog && (
        <ConfirmationDialog
          key={dialog.requestId}
          open
          title={labels[dialog.operation].title}
          description={
            dialog.operation === "delete"
              ? "La eliminación es irreversible. Se borrarán únicamente los productos sin dependencias protegidas."
              : dialog.operation === "archive"
                ? "Los productos se retirarán de la tienda y del listado activo. Podrás restaurarlos después."
                : "Los productos volverán al listado como ocultos. Podrás publicarlos desde su ficha."
          }
          confirmLabel={
            dialog.operation === "delete"
              ? "Confirmar eliminación"
              : labels[dialog.operation].button
          }
          confirmDisabled={confirmDisabled}
          tone={dialog.operation === "delete" ? "danger" : "neutral"}
          busy={busy}
          onClose={close}
          onConfirm={() => void confirm()}
        >
          <strong>
            {dialog.products.length}{" "}
            {dialog.products.length === 1 ? "producto seleccionado" : "productos seleccionados"}
          </strong>
          <ul className={styles.bulkProductList}>
            {dialog.products.map(({ id, name }) => (
              <li key={id}>
                {name}
                {blocked.some((row) => row.id === id) && (
                  <span> · {blocked.find((row) => row.id === id)?.error}</span>
                )}
              </li>
            ))}
          </ul>
          {dialog.operation === "delete" && !preview && !error && (
            <p role="status">Revisando dependencias…</p>
          )}
          {needsKeyword && Boolean(allowed.length) && preview && (
            <label className={styles.bulkKeyword}>
              Escribe ELIMINAR para confirmar.
              <input
                className={styles.filterInput}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </label>
          )}
          {archiveInstead.length > 0 && (
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => open("archive", archiveInstead)}
            >
              <Archive size={16} aria-hidden="true" /> Archivar los productos bloqueados
            </button>
          )}
          {error && <p role="alert">{error}</p>}
        </ConfirmationDialog>
      )}
    </BulkContext.Provider>
  );
}

export function ProductSelectAll() {
  const { ids, rowCount, disabled, toggleAll } = useContext(BulkContext);
  const ref = useRef<HTMLInputElement>(null);
  const all = rowCount > 0 && ids.size === rowCount;
  const some = ids.size > 0 && !all;
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some;
  }, [some]);
  return (
    <th scope="col" className={styles.selectCell}>
      <input
        ref={ref}
        className={styles.rowCheckbox}
        type="checkbox"
        checked={all}
        aria-label="Seleccionar todos los productos de esta página"
        aria-checked={some ? "mixed" : all}
        disabled={disabled}
        onChange={toggleAll}
      />
    </th>
  );
}

export function ProductSelectableRow({
  product,
  children,
}: {
  product: SelectableProduct;
  children: React.ReactNode;
}) {
  const { ids, disabled, toggle } = useContext(BulkContext);
  const selected = ids.has(product.id);
  return (
    <tr data-testid={`product-row-${product.id}`} data-selected={selected}>
      <td className={styles.selectCell}>
        <input
          className={styles.rowCheckbox}
          type="checkbox"
          checked={selected}
          aria-label={`Seleccionar ${product.name}`}
          disabled={disabled}
          onChange={() => toggle(product.id)}
        />
      </td>
      {children}
    </tr>
  );
}

export function ProductRowBulkButtons({ product }: { product: SelectableProduct }) {
  const { disabled, open } = useContext(BulkContext);
  const lifecycle = product.status === "ARCHIVED" ? "restore" : "archive";
  return ([lifecycle, "delete"] as const).map((operation) => {
    const { icon: Icon, button } = labels[operation];
    const label = `${button} ${product.name}`;
    return (
      <button
        key={operation}
        type="button"
        className={operation === "delete" ? styles.bulkDanger : styles.secondaryButton}
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={() => open(operation, [product])}
      >
        <Icon size={15} aria-hidden="true" />
      </button>
    );
  });
}
