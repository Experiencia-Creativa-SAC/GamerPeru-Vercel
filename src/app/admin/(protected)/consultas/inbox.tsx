"use client";
import { useRef, useState, useTransition } from "react";
import { ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import Link from "@/components/app-link";
import { searchInbox } from "@/lib/support/admin";
import { sources, priorities, states } from "@/lib/support/options";
import { Avatar, Badge, sourceLabel, Stamp } from "./presentation";
import s from "./consultas.module.css";
type View = "pending" | "all" | "archived";
const tabs = { pending: "Pendientes", all: "Todas", archived: "Archivadas" } as const;
export function Inbox({
  initial,
  staff,
  counts,
}: {
  initial: Awaited<ReturnType<typeof searchInbox>>;
  staff: { id: string; label: string }[];
  counts: Record<View, number>;
}) {
  const [list, setList] = useState(initial),
    [view, setView] = useState<View>("pending"),
    [page, setPage] = useState(1),
    [advanced, expand] = useState(false),
    [busy, start] = useTransition(),
    [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null),
    applied = useRef(new FormData()),
    sequence = useRef(0);
  function load(next: View, n: number, values: FormData) {
    const seq = ++sequence.current;
    values.set("view", next);
    start(async () => {
      try {
        const result = await searchInbox(values, n);
        if (sequence.current !== seq) return;
        applied.current = values;
        setView(next);
        setPage(n);
        setList(result);
        setError("");
      } catch {
        if (sequence.current === seq)
          setError("No pudimos consultar la bandeja. Inténtalo de nuevo.");
      }
    });
  }
  return (
    <section className={s.card} aria-label="Bandeja de consultas">
      <nav className={s.tabs} aria-label="Vistas de consultas">
        {(Object.keys(tabs) as View[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-current={view === key ? "page" : undefined}
            disabled={busy}
            onClick={() => load(key, 1, new FormData(form.current!))}
          >
            {tabs[key]} <span>{counts[key]}</span>
          </button>
        ))}
      </nav>
      <form
        ref={form}
        method="post"
        className={s.filters}
        onSubmit={(e) => {
          e.preventDefault();
          load(view, 1, new FormData(e.currentTarget));
        }}
      >
        <div className={s.bar}>
          <label className={s.search}>
            <Search size={18} />
            <input
              name="q"
              type="search"
              aria-label="Referencia, nombre, correo o empresa exactos"
              maxLength={160}
              placeholder="Nombre, referencia, correo o empresa exactos"
            />
            <button type="submit" className={s.searchGo} aria-label="Buscar consultas">
              <ChevronRight size={17} />
            </button>
          </label>
          <select
            name="source"
            aria-label="Origen"
            onChange={() => load(view, 1, new FormData(form.current!))}
          >
            <option value="">Todos los orígenes</option>
            {sources.map((v) => (
              <option key={v} value={v}>
                {sourceLabel(v)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={s.secondary}
            aria-expanded={advanced}
            aria-controls="filtros-consultas"
            onClick={() => expand(!advanced)}
          >
            <SlidersHorizontal size={16} /> Filtros
          </button>
        </div>
        <div id="filtros-consultas" className={s.advanced} hidden={!advanced}>
          {(
            [
              ["status", "Estado", states],
              ["priority", "Prioridad", priorities],
            ] as const
          ).map(([key, label, options]) => (
            <label key={key}>
              {label}
              <select name={key}>
                <option value="">Todos</option>
                {options.map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          ))}
          <label>
            Responsable
            <select name="assignee">
              <option value="">Todos</option>
              {staff.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Desde
            <input type="date" name="from" />
          </label>
          <label>
            Hasta
            <input type="date" name="until" />
          </label>
          <label className={s.check}>
            <input type="checkbox" name="unread" />
            Solo no leídas
          </label>
          <button type="submit" className={s.primary} disabled={busy}>
            Aplicar filtros
          </button>
          <button
            type="button"
            className={s.secondary}
            onClick={() => {
              form.current?.reset();
              load(view, 1, new FormData());
            }}
          >
            Limpiar filtros
          </button>
        </div>
      </form>
      <div aria-live="polite">
        {(error || busy) && <p className={s.feedback}>{error || "Buscando…"}</p>}
      </div>
      <div className={s.columns} aria-hidden="true">
        {["Consulta", "Origen", "Estado", "Prioridad", "Última actividad", ""].map((t) => (
          <span key={t}>{t}</span>
        ))}
      </div>
      <ul className={s.list}>
        {list.rows.map((row) => (
          <li key={row.id}>
            <Link className={s.row} href={"/admin/consultas/" + row.id} data-unread={!row.read_at}>
              <div className={s.identity}>
                <Avatar name={row.name} />
                <div>
                  <strong>
                    {row.name}
                    {!row.read_at && <i className={s.unread} aria-label="No leída" role="img" />}
                  </strong>
                  <div>{row.topic}</div>
                  <small>
                    {row.reference} ·{" "}
                    {staff.find((x) => x.id === row.assignee)?.label ?? "Sin asignar"}
                  </small>
                </div>
              </div>
              <span>{sourceLabel(row.source)}</span>
              <span>
                <Badge value={row.status} />
              </span>
              <span className={s.priority} data-priority={row.priority}>
                {row.priority}
              </span>
              <Stamp value={row.touched_at} />
              <ChevronRight className={s.chevron} size={16} />
            </Link>
          </li>
        ))}
      </ul>
      {!list.rows.length && <p className={s.empty}>No hay consultas para mostrar.</p>}
      <footer className={s.foot}>
        <span>
          {list.rows.length} {list.rows.length === 1 ? "consulta" : "consultas"} en esta página
        </span>
        {(page > 1 || list.more) && (
          <nav aria-label="Paginación">
            <button
              className={s.secondary}
              disabled={busy || page === 1}
              onClick={() => load(view, page - 1, applied.current)}
            >
              Anterior
            </button>{" "}
            {page}{" "}
            <button
              className={s.secondary}
              disabled={busy || !list.more}
              onClick={() => load(view, page + 1, applied.current)}
            >
              Siguiente
            </button>
          </nav>
        )}
        <span>Última actividad primero</span>
      </footer>
    </section>
  );
}
