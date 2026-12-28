"use client";

import Image from "next/image";
import Link from "@/components/app-link";
import { Grid2X2, ImageOff, List, Search, Trash2 } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { reportObsoleteServerAction } from "@/components/action-version-recovery";
import {
  deleteLibraryImagesAction,
  listMediaLibraryAction,
  listMediaUsageAction,
} from "@/lib/admin/media/library-actions";
import {
  getMediaFormat,
  MEDIA_FORMATS,
  type MediaDeletionResult,
  type MediaLibraryImage,
  type MediaLibraryMode,
  type MediaLibraryPage,
  type MediaListFilters,
  type MediaUsage,
} from "@/lib/admin/media/library-contract";
import styles from "./media-library.module.css";

const fileSize = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const uploadedDate = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeZone: "America/Lima",
});

export function formatMediaSize(bytes: number) {
  if (bytes >= 1024 * 1024) return fileSize.format(bytes / (1024 * 1024)) + " MB";
  if (bytes >= 1024) return fileSize.format(bytes / 1024) + " KB";
  return bytes + " B";
}

function Thumbnail({ image }: { image: MediaLibraryImage }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={styles.thumbnail}>
      {image.url && !failed ? (
        <Image
          src={image.url}
          alt=""
          width={288}
          height={200}
          loading="lazy"
          unoptimized
          onError={() => setFailed(true)}
        />
      ) : (
        <ImageOff size={24} aria-label="Miniatura no disponible" />
      )}
    </span>
  );
}

function usageLink(item: MediaUsage): string | null {
  if (item.placement === "BLOG") return "/admin/blog/" + item.ownerId;
  if (item.placement === "HOME") return "/admin/home#home-section-" + item.ownerId;
  if (item.placement === "BRAND") return "/admin/taxonomia";
  return (
    "/admin/products/" +
    item.ownerId +
    (item.placement === "STORY" || item.placement === "STORY_HISTORY" ? "/story" : "")
  );
}

function usageLabel(item: MediaUsage): string {
  switch (item.placement) {
    case "PRIMARY":
      return "Principal";
    case "STORY":
      return "Historia";
    case "STORY_HISTORY":
      return "Historial de la historia";
    case "BLOG":
      return "Artículo del blog";
    case "HOME":
      return item.sectionVisible === false
        ? "Página de inicio · sección oculta"
        : "Página de inicio";
    case "BRAND":
      return "Logotipo de marca";
    case "REVIEW":
      return "Fotos de reseñas";
    case "VARIANT_THUMBNAIL":
      return item.variantTitle
        ? "Miniatura de variante · " + item.variantTitle
        : "Miniatura de variante";
    case "GALLERY":
      return item.variantTitle ?? "Galería general";
  }
}

function UsageItems({ items }: { items: MediaUsage[] }) {
  return (
    <ul>
      {items.map((item) => {
        const href = usageLink(item);
        return (
          <li key={item.ownerId + "-" + item.placement + "-" + item.variantId}>
            {href ? <Link href={href}>{item.name}</Link> : <span>{item.name}</span>}
            <span>{usageLabel(item)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function UsageList({ assetId }: { assetId: string }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ items: MediaUsage[]; hasNext: boolean } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    listMediaUsageAction(assetId, page)
      .then((response) => {
        if (!active) return;
        if (response.ok) setResult(response.data);
        else setError(response.error);
      })
      .catch((error: unknown) => {
        if (active && !reportObsoleteServerAction(error)) {
          setError("No se pudieron cargar las asociaciones.");
        }
      });
    return () => {
      active = false;
    };
  }, [assetId, page]);
  const changePage = (next: number) => {
    setResult(null);
    setError("");
    setPage(next);
  };
  if (error) return <p role="alert">{error}</p>;
  if (!result) return <p role="status">Consultando usos…</p>;
  return (
    <div className={styles.usage}>
      {result.items.length === 0 && <p>Sin usos registrados.</p>}
      {result.items.length > 0 && <UsageItems items={result.items} />}
      {(result.hasNext || page > 1) && (
        <div className={styles.pager} aria-label="Paginación de usos">
          <button type="button" disabled={page === 1} onClick={() => changePage(page - 1)}>
            Usos anteriores
          </button>
          <button type="button" disabled={!result.hasNext} onClick={() => changePage(page + 1)}>
            Más usos
          </button>
        </div>
      )}
    </div>
  );
}

function ImageDetails({ image }: { image: MediaLibraryImage }) {
  const [showUsages, setShowUsages] = useState(false);
  return (
    <div className={styles.details}>
      <div className={styles.detailLinks}>
        {image.url && (
          <a href={image.url} target="_blank" rel="noopener noreferrer">
            Abrir original <span className={styles.srOnly}>en otra pestaña</span>
          </a>
        )}
        {image.assigned && (
          <button
            type="button"
            aria-expanded={showUsages}
            onClick={() => setShowUsages(!showUsages)}
          >
            {showUsages ? "Ocultar usos" : "Ver usos"}
          </button>
        )}
      </div>
      {showUsages && <UsageList assetId={image.id} />}
    </div>
  );
}

function DeletionProblem({ result, name }: { result: MediaDeletionResult; name: string }) {
  const [allUsages, setAllUsages] = useState(false);
  if (result.status === "blocked") {
    return (
      <li className={styles.usage}>
        <strong>{name}</strong> sigue en uso.
        {allUsages ? <UsageList assetId={result.id} /> : <UsageItems items={result.usages} />}
        {result.hasMoreUsages && !allUsages && (
          <button type="button" onClick={() => setAllUsages(true)}>
            Ver todos los usos
          </button>
        )}
      </li>
    );
  }
  if (result.status === "retry") {
    return (
      <li>
        <strong>{name}</strong>
        {" · "}
        {result.reason === "upload"
          ? "Subida reciente. Puedes eliminarla después del " +
            new Date(result.retryAfter).toLocaleString("es-PE", { timeZone: "America/Lima" }) +
            " (Lima)."
          : "La eliminación no se confirmó. Puedes reintentarla desde Multimedia."}
      </li>
    );
  }
  return (
    <li>
      <strong>{name}</strong> ya no está disponible para eliminar.
    </li>
  );
}

interface MediaBrowserProps {
  initial?: MediaLibraryPage;
  mode?: MediaLibraryMode;
  selected?: readonly string[];
  disabledIds?: ReadonlySet<string>;
  single?: boolean;
  onToggle?: (id: string, image: MediaLibraryImage) => void;
  busy?: boolean;
  onStorageChanged?: () => Promise<void>;
}

export function MediaBrowser({
  initial,
  mode,
  selected = [],
  disabledIds,
  single = false,
  onToggle,
  busy = false,
  onStorageChanged,
}: MediaBrowserProps) {
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [filters, setFilters] = useState<MediaListFilters>({ page: 1 });
  const [page, setPage] = useState<MediaLibraryPage | undefined>(initial);
  const [pending, setPending] = useState(!initial);
  const [error, setError] = useState("");
  const [deleteIds, setDeleteIds] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [deletion, setDeletion] = useState<{
    items: MediaDeletionResult[];
    names: Map<string, string>;
  } | null>(null);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const deleteInFlight = useRef(false);
  const confirmTitle = useId();
  const confirmText = useId();
  const manage = Boolean(onStorageChanged && !mode);
  const unavailableControls = pending || busy || deleting;

  useEffect(() => {
    if (initial) return;
    let active = true;
    listMediaLibraryAction({}, mode)
      .then((result) => {
        if (!active) return;
        if (result.ok) setPage(result.data);
        else setError(result.error);
      })
      .catch((error: unknown) => {
        if (active && !reportObsoleteServerAction(error)) {
          setError("No se pudieron cargar las imágenes.");
        }
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, [initial, mode]);

  const load = async (next: MediaListFilters, afterDeletion = false) => {
    setPending(true);
    setError("");
    try {
      let result = await listMediaLibraryAction(next, mode);
      if (afterDeletion && result.ok && !result.data.images.length && (next.page ?? 1) > 1) {
        next = { ...next, page: (next.page ?? 1) - 1 };
        result = await listMediaLibraryAction(next, mode);
      }
      if (result.ok) {
        setFilters(next);
        setPage(result.data);
        if (!afterDeletion) {
          setDeleteIds([]);
          setDeletion(null);
        }
      } else setError(result.error);
    } catch (error) {
      if (!reportObsoleteServerAction(error)) setError("No se pudieron cargar las imágenes.");
    } finally {
      setPending(false);
    }
  };

  const confirmDeletion = async () => {
    if (deleteInFlight.current || unavailableControls || !deleteIds.length || !onStorageChanged)
      return;
    const ids = deleteIds;
    const names = new Map(page?.images.map((image) => [image.id, image.name]));
    confirmDialog.current?.close();
    deleteInFlight.current = true;
    setDeleting(true);
    setError("");
    setDeletion(null);
    try {
      const result = await deleteLibraryImagesAction(ids);
      if (result.ok) {
        setDeletion({ items: result.data, names });
        setDeleteIds(result.data.filter((item) => item.status === "retry").map((item) => item.id));
        await Promise.all([load(filters, true), onStorageChanged()]);
      } else setError(result.error);
    } catch (error) {
      if (!reportObsoleteServerAction(error))
        setError("No se pudo confirmar el resultado. Revisa la biblioteca antes de reintentar.");
    } finally {
      deleteInFlight.current = false;
      setDeleting(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (unavailableControls) return;
    const values = new FormData(event.currentTarget);
    const read = (key: string) => String(values.get(key) ?? "");
    void load({
      search: read("search"),
      page: 1,
      format: read("format") as MediaListFilters["format"],
      assignment: read("assignment") as MediaListFilters["assignment"],
      sort: (read("sort") || "newest") as MediaListFilters["sort"],
      from: read("from") || undefined,
      to: read("to") || undefined,
    });
  };

  const currentPage = filters.page ?? 1;
  const deletedCount =
    deletion?.items.filter((item) => ["deleted", "already-deleted"].includes(item.status)).length ??
    0;
  const problems = deletion?.items.filter(
    (item) => item.status === "blocked" || item.status === "retry" || item.status === "unavailable"
  );
  const pageIds = page?.images.map((image) => image.id) ?? [];
  const allChecked = pageIds.length > 0 && pageIds.every((id) => deleteIds.includes(id));
  return (
    <div className={styles.browser}>
      <form className={styles.filters} onSubmit={submit}>
        <label className={styles.search}>
          Nombre de archivo
          <input name="search" type="search" placeholder="Buscar por nombre" maxLength={160} />
        </label>
        {!mode && (
          <>
            <label>
              Formato
              <select name="format">
                <option value="">Todos</option>
                {MEDIA_FORMATS.map(([mime, name]) => (
                  <option key={mime} value={mime}>
                    {name}
                  </option>
                ))}
                <option value="other">Otros formatos</option>
              </select>
            </label>
            <label>
              Asignación
              <select name="assignment">
                <option value="">Todos</option>
                <option value="assigned">Con usos registrados</option>
                <option value="unassigned">Sin usos registrados</option>
                <option value="pending">Eliminación pendiente</option>
              </select>
            </label>
            <label>
              Desde <input name="from" type="date" />
            </label>
            <label>
              Hasta <input name="to" type="date" />
            </label>
            <label>
              Ordenar por
              <select name="sort">
                <option value="newest">Más recientes</option>
                <option value="oldest">Más antiguas</option>
                <option value="name">Nombre</option>
                <option value="largest">Mayor tamaño</option>
                <option value="smallest">Menor tamaño</option>
              </select>
            </label>
          </>
        )}
        <button type="submit" className={styles.searchButton} disabled={unavailableControls}>
          <Search size={16} aria-hidden="true" />
          {mode ? "Buscar" : "Aplicar filtros"}
        </button>
        {!mode && (
          <div className={styles.view} role="group" aria-label="Vista de biblioteca">
            <button
              type="button"
              aria-label="Cuadrícula"
              aria-pressed={layout === "grid"}
              onClick={() => setLayout("grid")}
            >
              <Grid2X2 size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Lista"
              aria-pressed={layout === "list"}
              onClick={() => setLayout("list")}
            >
              <List size={18} aria-hidden="true" />
            </button>
          </div>
        )}
      </form>
      {manage && (
        <>
          <div className={styles.management}>
            <label>
              <input
                type="checkbox"
                checked={allChecked}
                disabled={unavailableControls || !pageIds.length}
                onChange={() => setDeleteIds(allChecked ? [] : pageIds)}
              />
              Seleccionar esta página
            </label>
            <span role="status">
              {deleteIds.length}{" "}
              {deleteIds.length === 1 ? "imagen seleccionada" : "imágenes seleccionadas"}
            </span>
            <button
              type="button"
              className={styles.danger}
              disabled={unavailableControls || !deleteIds.length}
              onClick={() => confirmDialog.current?.showModal()}
            >
              <Trash2 size={16} aria-hidden="true" />
              {deleting ? "Eliminando…" : "Eliminar selección"}
            </button>
          </div>
          <dialog
            ref={confirmDialog}
            className={styles.dialog}
            aria-labelledby={confirmTitle}
            aria-describedby={confirmText}
          >
            <h2 id={confirmTitle}>Eliminar imágenes</h2>
            <p id={confirmText}>
              Seleccionaste {deleteIds.length} {deleteIds.length === 1 ? "imagen" : "imágenes"}. Las
              imágenes sin usos se eliminarán permanentemente. Las que estén en uso se conservarán.
            </p>
            <form method="dialog" className={styles.selectionFooter}>
              <button type="submit" autoFocus>
                Cancelar
              </button>
              <button
                type="button"
                className={styles.danger}
                onClick={() => void confirmDeletion()}
              >
                Eliminar permanentemente
              </button>
            </form>
          </dialog>
          {deletedCount > 0 && (
            <p role="status">
              {deletedCount} {deletedCount === 1 ? "imagen eliminada" : "imágenes eliminadas"}.
            </p>
          )}
          {problems?.length && deletion ? (
            <section className={styles.deletionProblems} aria-label="Imágenes que no se eliminaron">
              <p role="alert">Algunas imágenes requieren revisión.</p>
              <ul>
                {problems.map((result) => (
                  <DeletionProblem
                    key={result.id}
                    result={result}
                    name={deletion.names.get(result.id) ?? "Imagen"}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
      <div className={styles.status} aria-live="polite">
        {pending
          ? "Cargando imágenes…"
          : error
            ? ""
            : !page?.images.length
              ? "No se encontraron imágenes."
              : "Página " + currentPage}
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <ul
        className={layout === "grid" ? styles.grid : styles.list}
        aria-label="Imágenes"
        aria-busy={pending}
      >
        {page?.images.map((image) => {
          const checked = selected.includes(image.id);
          const unavailable = !image.url || (disabledIds?.has(image.id) ?? false);
          const title = (
            <span className={styles.metadata}>
              <strong title={image.name}>{image.name}</strong>
              <span>
                {getMediaFormat(image.mimeType)} · {formatMediaSize(image.size)} ·{" "}
                {image.width && image.height
                  ? image.width + " × " + image.height + " px"
                  : "Dimensiones sin registrar"}
              </span>
              {!mode && (
                <span>
                  {uploadedDate.format(new Date(image.createdAt))} ·{" "}
                  {image.deletionPending
                    ? "Eliminación pendiente"
                    : image.assigned
                      ? "Con usos registrados"
                      : "Sin usos registrados"}
                </span>
              )}
              {mode && unavailable && (
                <span>{image.url ? "Ya está en la galería" : "URL no disponible"}</span>
              )}
            </span>
          );
          return (
            <li
              key={image.id}
              className={styles.item}
              data-selected={manage && deleteIds.includes(image.id)}
            >
              {onToggle ? (
                <label className={styles.choice} data-selected={checked}>
                  <Thumbnail image={image} />
                  {title}
                  <input
                    aria-label={image.name}
                    type={single ? "radio" : "checkbox"}
                    name={single ? "media-image" : undefined}
                    checked={checked}
                    disabled={Boolean(
                      unavailable || busy || (!checked && !single && selected.length >= 50)
                    )}
                    onChange={() => onToggle(image.id, image)}
                  />
                </label>
              ) : (
                <>
                  {manage && (
                    <input
                      type="checkbox"
                      className={styles.deleteCheckbox}
                      aria-label={"Seleccionar " + image.name}
                      disabled={unavailableControls}
                      checked={deleteIds.includes(image.id)}
                      onChange={() =>
                        setDeleteIds((current) =>
                          current.includes(image.id)
                            ? current.filter((id) => id !== image.id)
                            : [...current, image.id]
                        )
                      }
                    />
                  )}
                  <div className={styles.itemBody}>
                    <Thumbnail image={image} />
                    {title}
                  </div>
                  <ImageDetails image={image} />
                </>
              )}
            </li>
          );
        })}
      </ul>
      {(page?.hasNext === true || currentPage > 1) && (
        <nav aria-label="Paginación de imágenes" className={styles.pager}>
          <button
            type="button"
            disabled={currentPage === 1 || unavailableControls}
            onClick={() => void load({ ...filters, page: currentPage - 1 })}
          >
            Anterior
          </button>
          <span>Página {currentPage}</span>
          <button
            type="button"
            disabled={!page?.hasNext || unavailableControls}
            onClick={() => void load({ ...filters, page: currentPage + 1 })}
          >
            Siguiente
          </button>
        </nav>
      )}
    </div>
  );
}
