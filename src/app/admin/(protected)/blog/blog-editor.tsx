"use client";

import { ArrowLeft, Check, Eye, FileText, Plus, Save, Send, Archive } from "lucide-react";
import Link from "@/components/app-link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { DrawerHeader, SideDrawer } from "@/components/admin/ui/side-drawer";
import { useUnsavedDraft } from "@/components/admin/use-unsaved-draft";
import {
  archiveBlogArticleAction,
  publishBlogArticleAction,
  saveBlogDraftAction,
} from "@/lib/blog/admin-actions";
import type {
  BlogEditorSnapshot,
  BlogMediaOption,
  BlogProductOption,
} from "@/lib/blog/admin-reader";
import { BLOG_CATEGORIES, blogCategoryLabels, blogStatusLabels } from "@/lib/blog/categories";
import { saveBlogDraftSchema, type BlogBlock, type BlogDocument } from "@/lib/blog/contract";
import { BlogBlockEditor, MediaTile, ProductReference, blockTypes, newBlock } from "./block-editor";
import { BlogImagePicker, BlogProductPicker } from "./pickers";
import styles from "./blog.module.css";

const blank = (): BlogDocument => ({
  title: "",
  summary: "",
  category: "guias-de-compra",
  authorName: "",
  authorUrl: null,
  cover: null,
  seoTitle: null,
  seoDescription: null,
  featuredPosition: null,
  blocks: [],
  relatedProducts: [],
});

const fieldLabels: Record<string, string> = {
  title: "Título",
  summary: "Resumen",
  authorName: "Autor",
  slug: "Slug",
  authorUrl: "Enlace del autor",
  cover: "Portada",
  seoTitle: "Título SEO",
  seoDescription: "Metadescripción",
  featuredPosition: "Posición destacada",
};

function suggestedSlug(title: string) {
  return title
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120)
    .replace(/-+$/, "");
}
type Picker = { kind: "image" | "product"; block?: string };
type Operation = "save" | "publish" | "archive";

export function BlogEditor({
  articleId,
  snapshot,
  canPublish,
}: {
  articleId: string;
  snapshot?: BlogEditorSnapshot;
  canPublish: boolean;
}) {
  const router = useRouter();
  const confirmationTitle = useId();
  const [details, setDetails] = useState(() => snapshot?.document ?? blank());
  const [slug, setSlug] = useState(snapshot?.slug ?? "");
  const [slugEdited, setSlugEdited] = useState(Boolean(snapshot));
  const [blocks, setBlocks] = useState(() =>
    (snapshot?.document.blocks ?? []).map((block, i) => ({ key: "saved-" + i, block }))
  );
  const [type, setType] = useState<BlogBlock["type"]>("paragraph");
  const [media, setMedia] = useState(() => new Map(snapshot?.media.map((item) => [item.id, item])));
  const [products, setProducts] = useState(
    () => new Map(snapshot?.products.map((item) => [item.id, item]))
  );
  const [version, setVersion] = useState(snapshot?.version ?? 0);
  const [status, setStatus] = useState(snapshot?.status ?? "DRAFT");
  const [hasDraft, setHasDraft] = useState(snapshot?.hasDraft ?? false);
  const [published, setPublished] = useState(snapshot?.published ?? false);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [confirm, setConfirm] = useState<"publish" | "archive" | null>(null);
  const [pending, setPending] = useState<Operation | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [savedText, setSavedText] = useState(() => JSON.stringify({ slug, document: details }));
  const inFlight = useRef(false);
  const activeRequest = useRef<{ intent: string; id: string } | null>(null);

  const document = { ...details, blocks: blocks.map((item) => item.block) };
  const currentText = JSON.stringify({ slug, document });
  const locked = status === "ARCHIVED";
  const dirty = currentText !== savedText;
  useUnsavedDraft(dirty && !locked);

  const edit = <K extends keyof BlogDocument>(key: K, value: BlogDocument[K]) =>
    setDetails((state) => ({ ...state, [key]: value }));
  const changeBlock = (key: string, update: (block: BlogBlock) => BlogBlock) =>
    setBlocks((state) =>
      state.map((item) => (item.key === key ? { ...item, block: update(item.block) } : item))
    );

  async function apply(operation: Operation) {
    if (inFlight.current || locked || (operation !== "save" && (!canPublish || dirty || !version)))
      return;
    setError("");
    setMessage("");
    const intent = JSON.stringify([operation, version, operation === "save" ? currentText : null]);
    if (activeRequest.current?.intent !== intent)
      activeRequest.current = { intent, id: crypto.randomUUID() };
    const request = { articleId, requestId: activeRequest.current.id, expectedVersion: version };
    const draft =
      operation === "save" ? saveBlogDraftSchema.safeParse({ ...request, slug, document }) : null;
    if (draft && !draft.success) {
      const issue = draft.error.issues[0];
      const path = issue?.path ?? [];
      const field = String(path[path[0] === "document" ? 1 : 0]);
      setError(
        field === "blocks" && typeof path[2] === "number"
          ? "Revisa el bloque " + (path[2] + 1) + ". Completa su contenido antes de guardar."
          : fieldLabels[field]
            ? "Revisa el campo «" + fieldLabels[field] + "»."
            : (issue?.message ?? "Revisa el contenido antes de guardar.")
      );
      return;
    }

    inFlight.current = true;
    setPending(operation);
    try {
      const response = draft?.success
        ? await saveBlogDraftAction(draft.data)
        : operation === "publish"
          ? await publishBlogArticleAction(request)
          : await archiveBlogArticleAction(request);
      if (!response.ok) {
        setError(response.error);
        return;
      }
      const state = response.data;
      activeRequest.current = null;
      setStatus(state.status);
      setVersion(state.version);
      setHasDraft(state.draftRevisionId !== null);
      setPublished(state.publishedRevisionId !== null);
      setSavedText(currentText);
      setConfirm(null);
      setMessage(
        operation === "save"
          ? "Borrador guardado."
          : operation === "publish"
            ? "Revisión publicada."
            : "Artículo archivado."
      );
      if (version === 0 && operation === "save") router.replace("/admin/blog/" + articleId);
    } catch {
      setError("No se pudo confirmar la operación. Usa el mismo botón para reintentar.");
    } finally {
      setPending(null);
      inFlight.current = false;
    }
  }

  function pickProduct(option: BlogProductOption, variantId: string | null) {
    if (!picker || picker.kind !== "product") return;
    const key = picker.block;
    const item = { productId: option.id, variantId };
    if (key) {
      const found = blocks.find((x) => x.key === key)?.block;
      if (found?.type !== "comparison") return;
      if (found.models.some((x) => x.productId === option.id && x.variantId === variantId))
        return "Ese modelo ya está en la comparación.";
      changeBlock(key, (block) =>
        block.type === "comparison" ? { ...block, models: [...block.models, item] } : block
      );
    } else {
      edit("relatedProducts", [...details.relatedProducts, item]);
    }
    setProducts((previous: Map<string, BlogProductOption>) =>
      new Map(previous).set(option.id, option)
    );
    setPicker(null);
  }

  return (
    <div className={styles.workspace}>
      <Link href="/admin/blog" className={styles.back}>
        <ArrowLeft size={17} aria-hidden="true" /> Blog
      </Link>
      <header className={styles.pageHead}>
        <div>
          <div className={styles.headingRow}>
            <h1>{version ? "Editar artículo" : "Nuevo artículo"}</h1>
            <span className={styles.badge} data-status={status}>
              {blogStatusLabels[status]}
            </span>
          </div>
          <p>
            {locked
              ? "Consulta el historial de este artículo archivado."
              : published
                ? "Los cambios se guardan en un borrador hasta que se publique la siguiente revisión."
                : "Prepara tu contenido y revisa el borrador antes de publicarlo."}
          </p>
        </div>
        <div className={styles.headerActions}>
          {version > 0 && (
            <Link
              href={"/admin/blog/" + articleId + "/preview"}
              className={styles.secondary}
              target="_blank"
              rel="noopener"
            >
              <Eye size={17} aria-hidden="true" /> Vista previa
            </Link>
          )}
          {!locked && (
            <button
              className={styles.primary}
              type="button"
              disabled={Boolean(pending) || (version > 0 && !dirty)}
              onClick={() => void apply("save")}
            >
              <Save size={17} aria-hidden="true" />
              {pending === "save" ? "Guardando…" : "Guardar borrador"}
            </button>
          )}
        </div>
      </header>
      {message && (
        <p role="status" className={styles.success}>
          <Check size={17} aria-hidden="true" />
          {message}
        </p>
      )}
      {error && !confirm && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}

      <fieldset
        className={styles.editor}
        disabled={locked || Boolean(pending)}
        aria-label="Editor del artículo"
      >
        <div className={styles.editorMain}>
          <section className={styles.panel}>
            <div className={styles.field + " " + styles.titleField}>
              <label htmlFor="blog-article-title">Título</label>
              <textarea
                id="blog-article-title"
                rows={1}
                placeholder="Título del artículo"
                maxLength={160}
                value={details.title}
                onChange={(e) => {
                  const title = e.target.value.replace(/\r?\n/g, " ");
                  edit("title", title);
                  if (!slugEdited && !published) setSlug(suggestedSlug(title));
                }}
              />
            </div>
            <label className={styles.field}>
              Resumen
              <textarea
                rows={3}
                placeholder="Presenta el tema en unas líneas…"
                maxLength={320}
                value={details.summary}
                onChange={(e) => edit("summary", e.target.value)}
              />
            </label>
          </section>
          <section className={styles.contentSection}>
            <div className={styles.sectionHead}>
              <h2>Contenido</h2>
              {!locked && (
                <div className={styles.tools}>
                  <select
                    aria-label="Tipo de bloque"
                    value={type}
                    onChange={(e) => setType(e.target.value as BlogBlock["type"])}
                  >
                    {Object.entries(blockTypes).map(([kind, label]) => (
                      <option value={kind} key={kind}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <button
                    className={styles.secondary}
                    type="button"
                    disabled={blocks.length >= 60}
                    onClick={() =>
                      setBlocks((state) => [
                        ...state,
                        { key: crypto.randomUUID(), block: newBlock(type) },
                      ])
                    }
                  >
                    <Plus size={17} aria-hidden="true" /> Agregar bloque
                  </button>
                </div>
              )}
            </div>
            {!blocks.length && (
              <div className={styles.emptyBlock}>
                <FileText size={26} aria-hidden="true" /> Agrega un bloque para empezar.
              </div>
            )}
            {blocks.map(({ key, block }, position) => (
              <BlogBlockEditor
                key={key}
                block={block}
                position={position}
                last={position === blocks.length - 1}
                media={media}
                products={products}
                onChange={(next) => changeBlock(key, () => next)}
                onImage={() => setPicker({ kind: "image", block: key })}
                onProduct={() => setPicker({ kind: "product", block: key })}
                move={(direction) =>
                  setBlocks((state) => {
                    const index = state.findIndex((item) => item.key === key),
                      next = [...state];
                    const adjacent = next[index + direction],
                      item = next[index];
                    if (item && adjacent) {
                      next[index] = adjacent;
                      next[index + direction] = item;
                    }
                    return next;
                  })
                }
                remove={() => setBlocks((state) => state.filter((item) => item.key !== key))}
              />
            ))}
          </section>
        </div>
        <aside className={styles.editorAside} aria-label="Configuración del artículo">
          <section className={styles.panel}>
            <h2>Publicación</h2>
            <label className={styles.field}>
              Categoría
              <select
                value={details.category}
                onChange={(e) => edit("category", e.target.value as BlogDocument["category"])}
              >
                {BLOG_CATEGORIES.map((id) => (
                  <option key={id} value={id}>
                    {blogCategoryLabels[id]}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              Autor
              <input
                maxLength={120}
                placeholder="Nombre público"
                value={details.authorName}
                onChange={(e) => edit("authorName", e.target.value)}
              />
            </label>
            <label className={styles.field}>
              Enlace del autor <small>Opcional</small>
              <input
                maxLength={2048}
                value={details.authorUrl ?? ""}
                placeholder="https://…"
                onChange={(e) => edit("authorUrl", e.target.value || null)}
              />
            </label>
            <label className={styles.field}>
              Slug
              <input
                maxLength={120}
                readOnly={published}
                value={slug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(e.target.value);
                }}
              />
            </label>
            <label className={styles.field}>
              Posición destacada <small>Opcional · 1 es la mayor prioridad</small>
              <input
                type="number"
                min={1}
                max={100}
                step={1}
                value={details.featuredPosition ?? ""}
                onChange={(e) =>
                  edit("featuredPosition", e.target.value ? e.target.valueAsNumber : null)
                }
              />
            </label>
            {published && (
              <p className={styles.muted}>El slug queda fijo tras la primera publicación.</p>
            )}
            {canPublish && version > 0 && !locked && (
              <div className={styles.publishButtons}>
                <button
                  className={styles.primary}
                  type="button"
                  disabled={!hasDraft || dirty}
                  onClick={() => {
                    setError("");
                    setConfirm("publish");
                  }}
                >
                  <Send size={15} /> Publicar revisión
                </button>
                <button
                  className={styles.secondary}
                  type="button"
                  disabled={dirty}
                  onClick={() => {
                    setError("");
                    setConfirm("archive");
                  }}
                >
                  <Archive size={15} /> Archivar
                </button>
              </div>
            )}
          </section>
          <section className={styles.panel}>
            <h2>Portada</h2>
            <MediaTile
              name="Imagen de portada"
              image={details.cover}
              media={details.cover ? media.get(details.cover.assetId) : undefined}
              onSelect={() => setPicker({ kind: "image" })}
              onChange={(image) => edit("cover", image)}
              onRemove={() => edit("cover", null)}
            />
          </section>
          <section className={styles.panel}>
            <h2>Productos relacionados</h2>
            {details.relatedProducts.length ? (
              <ul className={styles.references}>
                {details.relatedProducts.map((entry) => (
                  <ProductReference
                    key={entry.productId}
                    entry={entry}
                    option={products.get(entry.productId)}
                    onRemove={() =>
                      edit(
                        "relatedProducts",
                        details.relatedProducts.filter((item) => item.productId !== entry.productId)
                      )
                    }
                  />
                ))}
              </ul>
            ) : (
              <p className={styles.muted}>
                Elige productos del catálogo para vincularlos al artículo.
              </p>
            )}
            <button
              type="button"
              className={styles.secondary}
              disabled={details.relatedProducts.length >= 12}
              onClick={() => setPicker({ kind: "product" })}
            >
              <Plus size={16} /> Añadir producto
            </button>
          </section>
          <details className={styles.panel}>
            <summary>Metadatos SEO</summary>
            <label className={styles.field}>
              Título SEO
              <input
                value={details.seoTitle ?? ""}
                maxLength={160}
                placeholder="Usar el título del artículo"
                onChange={(e) => edit("seoTitle", e.target.value || null)}
              />
            </label>
            <label className={styles.field}>
              Metadescripción
              <textarea
                value={details.seoDescription ?? ""}
                maxLength={320}
                rows={3}
                placeholder="Usar el resumen del artículo"
                onChange={(e) => edit("seoDescription", e.target.value || null)}
              />
            </label>
          </details>
        </aside>
      </fieldset>
      {picker?.kind === "image" && (
        <BlogImagePicker
          onClose={() => setPicker(null)}
          onSelect={(image) => {
            setMedia((state: Map<string, BlogMediaOption>) => new Map(state).set(image.id, image));
            if (picker.block)
              changeBlock(picker.block, (block) =>
                block.type === "image" ? { ...block, image: { assetId: image.id, alt: "" } } : block
              );
            else edit("cover", { assetId: image.id, alt: "" });
            setPicker(null);
          }}
        />
      )}
      {picker?.kind === "product" && (
        <BlogProductPicker
          excluded={picker.block ? [] : details.relatedProducts.map(({ productId }) => productId)}
          onSelect={pickProduct}
          onClose={() => setPicker(null)}
        />
      )}
      {confirm && (
        <SideDrawer
          labelledBy={confirmationTitle}
          busy={Boolean(pending)}
          onClose={() => setConfirm(null)}
        >
          <DrawerHeader
            titleId={confirmationTitle}
            title={confirm === "archive" ? "Archivar artículo" : "Publicar revisión"}
            eyebrow="Blog"
            busy={Boolean(pending)}
            onClose={() => setConfirm(null)}
          />
          <div className={styles.drawerBody}>
            <p>
              {confirm === "archive"
                ? "El artículo dejará de estar disponible para la lectura pública. El contenido, las revisiones y sus referencias se conservarán en administración."
                : "La revisión guardada será la publicada. Confirma que revisaste el contenido y sus referencias."}
            </p>
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
          </div>
          <div className={styles.drawerFoot}>
            <button
              className={styles.secondary}
              type="button"
              disabled={Boolean(pending)}
              onClick={() => setConfirm(null)}
            >
              Cancelar
            </button>
            <button
              className={confirm === "archive" ? styles.danger : styles.primary}
              type="button"
              disabled={Boolean(pending)}
              onClick={() => void apply(confirm)}
            >
              {pending
                ? "Procesando…"
                : confirm === "archive"
                  ? "Confirmar archivado"
                  : "Confirmar publicación"}
            </button>
          </div>
        </SideDrawer>
      )}
    </div>
  );
}
