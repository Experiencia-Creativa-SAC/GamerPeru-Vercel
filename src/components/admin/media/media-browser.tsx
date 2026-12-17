"use client";

import Image from "next/image";
import Link from "@/components/app-link";
import { Grid2X2, ImageOff, List, Search } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { reportObsoleteServerAction } from "@/components/action-version-recovery";
import { listMediaLibraryAction, listMediaUsageAction } from "@/lib/admin/media/library-actions";
import {
  getMediaFormat,
  MEDIA_FORMATS,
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

function imageSize(bytes: number) {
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

function usageLink(item: MediaUsage): string {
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
      {result.items.length > 0 && (
        <ul>
          {result.items.map((item) => (
            <li key={item.ownerId + "-" + item.placement + "-" + item.variantId}>
              <Link href={usageLink(item)}>{item.name}</Link>
              <span>{usageLabel(item)}</span>
            </li>
          ))}
        </ul>
      )}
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

interface MediaBrowserProps {
  initial?: MediaLibraryPage;
  mode?: MediaLibraryMode;
  selected?: readonly string[];
  disabledIds?: ReadonlySet<string>;
  single?: boolean;
  onToggle?: (id: string) => void;
  busy?: boolean;
}

export function MediaBrowser({
  initial,
  mode,
  selected = [],
  disabledIds,
  single = false,
  onToggle,
  busy = false,
}: MediaBrowserProps) {
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const [filters, setFilters] = useState<MediaListFilters>({ page: 1 });
  const [page, setPage] = useState<MediaLibraryPage | undefined>(initial);
  const [pending, setPending] = useState(!initial);
  const [error, setError] = useState("");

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

  const load = async (next: MediaListFilters) => {
    setPending(true);
    setError("");
    try {
      const result = await listMediaLibraryAction(next, mode);
      if (result.ok) {
        setFilters(next);
        setPage(result.data);
      } else setError(result.error);
    } catch (error) {
      if (!reportObsoleteServerAction(error)) setError("No se pudieron cargar las imágenes.");
    } finally {
      setPending(false);
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || busy) return;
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
        <button type="submit" className={styles.searchButton} disabled={pending || busy}>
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
                {getMediaFormat(image.mimeType)} · {imageSize(image.size)} ·{" "}
                {image.width && image.height
                  ? image.width + " × " + image.height + " px"
                  : "Dimensiones sin registrar"}
              </span>
              {!mode && (
                <span>
                  {uploadedDate.format(new Date(image.createdAt))} ·{" "}
                  {image.assigned ? "Con usos registrados" : "Sin usos registrados"}
                </span>
              )}
              {mode && unavailable && (
                <span>{image.url ? "Ya está en la galería" : "URL no disponible"}</span>
              )}
            </span>
          );
          return (
            <li key={image.id} className={styles.item}>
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
                    onChange={() => onToggle(image.id)}
                  />
                </label>
              ) : (
                <>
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
            disabled={currentPage === 1 || pending || busy}
            onClick={() => void load({ ...filters, page: currentPage - 1 })}
          >
            Anterior
          </button>
          <span>Página {currentPage}</span>
          <button
            type="button"
            disabled={!page?.hasNext || pending || busy}
            onClick={() => void load({ ...filters, page: currentPage + 1 })}
          >
            Siguiente
          </button>
        </nav>
      )}
    </div>
  );
}
