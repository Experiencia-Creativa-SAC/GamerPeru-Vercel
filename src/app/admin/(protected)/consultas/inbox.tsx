"use client";
import { useState, useRef, useTransition } from "react";
import Link from "@/components/app-link";
import { searchInbox } from "@/lib/support/admin";
import { lima, sources, priorities, states } from "@/lib/support/options";
import s from "../blog/blog.module.css";
export function Inbox({
  initial,
  staff,
}: {
  initial: Awaited<ReturnType<typeof searchInbox>>;
  staff: { id: string; label: string }[];
}) {
  const [list, setList] = useState(initial),
    [page, setPage] = useState(1),
    [busy, start] = useTransition(),
    [error, setError] = useState("");
  const filters = useRef(new FormData());
  function load(n: number) {
    start(async () => {
      try {
        const next = await searchInbox(filters.current, n);
        setList(next);
        setPage(n);
        setError("");
      } catch {
        setError("No pudimos consultar la bandeja.");
      }
    });
  }
  return (
    <>
      <form
        method="post"
        className={s.filters}
        onSubmit={(e) => {
          e.preventDefault();
          filters.current = new FormData(e.currentTarget);
          load(1);
        }}
      >
        <label>
          Referencia, nombre, correo o empresa exactos
          <input name="q" maxLength={160} />
        </label>
        {(
          [
            ["source", "Origen", sources],
            ["status", "Estado", states],
            ["priority", "Prioridad", priorities],
          ] as const
        ).map(([key, label, values]) => (
          <label key={key}>
            {label}
            <select name={key}>
              <option value="">Todos</option>
              {values.map((v) => (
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
        <label>
          <input type="checkbox" name="unread" /> Solo no leídas
        </label>
        <button className={s.secondary} disabled={busy}>
          Filtrar
        </button>
      </form>
      <p role="status">
        {error || (busy ? "Buscando…" : !list.rows.length ? "No hay consultas para mostrar." : "")}
      </p>
      <ul className={s.articleList}>
        {list.rows.map((row) => (
          <li key={row.id}>
            <Link className={s.articleRow} href={"/admin/consultas/" + row.id}>
              <div>
                <strong>
                  {row.reference} · {row.name}
                </strong>
                <p>
                  {row.topic} · {row.source}
                </p>
                <p>
                  {row.status} · {row.priority} ·{" "}
                  {staff.find((v) => v.id === row.assignee)?.label ?? "Sin asignar"}
                  {row.read_at ? "" : " · No leída"}
                </p>
                <small>
                  {lima(row.created_at)} · Última actividad {lima(row.touched_at)}
                </small>
              </div>
            </Link>
          </li>
        ))}
      </ul>
      <nav aria-label="Paginación" className={s.pager}>
        <button
          className={s.secondary}
          disabled={busy || page === 1}
          onClick={() => load(page - 1)}
        >
          Anterior
        </button>
        <span>{page}</span>
        <button
          className={s.secondary}
          disabled={busy || !list.more}
          onClick={() => load(page + 1)}
        >
          Siguiente
        </button>
      </nav>
    </>
  );
}
