"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DomeButton } from "@/components/ui";
import { ComplaintForm } from "@/app/(private-storefront)/libro-de-reclamaciones/complaint-form";
import type { BookCase } from "@/lib/complaints/admin-service";
import { caseStateLabels, complaintMailLabels, type CaseAction } from "@/lib/complaints/contract";
import { receiptText } from "@/lib/complaints/receipt";
import field from "@/components/support/inquiry-fields.module.css";
import styles from "./desk.module.css";

const endpoint = "/api/admin/libro-de-reclamaciones";
type State = keyof typeof caseStateLabels;
type Row = {
  id: string;
  folio: string;
  kind: "reclamo" | "queja";
  state: State;
  dueOn: string;
  alert: string;
};
type List = { rows: Row[]; more: boolean };
type Assignee = { id: string; label: string };

async function post(payload: unknown) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(data?.message ?? "No pudimos completar la operación.");
  }
  return response;
}

function CasePanel({
  complaint,
  assignees,
  onWrite,
  busy,
}: {
  complaint: BookCase;
  assignees: Assignee[];
  onWrite: (change: CaseAction) => void;
  busy: boolean;
}) {
  const responded = complaint.history.some((item) => item.action === "respuesta");
  function formInput(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    return new FormData(event.currentTarget);
  }
  return (
    <section className={styles.panel} aria-labelledby="case-heading">
      <h2 id="case-heading">Hoja {complaint.receipt.folio}</h2>
      {complaint.backupFolio && <p>Hoja física original {complaint.backupFolio}</p>}
      <p>
        Vence el {complaint.receipt.dueOn}.{" "}
        {complaint.notifiedAt &&
          "Respuesta comunicada el " +
            new Date(complaint.notifiedAt).toLocaleDateString("es-PE", {
              timeZone: "America/Lima",
            }) +
            "."}
      </p>
      <details>
        <summary>Consultar hoja original</summary>
        <pre className={styles.paper}>{receiptText(complaint.receipt)}</pre>
      </details>
      {!complaint.notifiedAt && (
        <form
          className={styles.editor}
          onSubmit={(e) => {
            const form = formInput(e);
            onWrite({
              action: "gestion",
              state: form.get("state") === "en_atencion" ? "en_atencion" : "recibida",
              assignee: String(form.get("assignee") ?? "") || null,
            });
          }}
        >
          <label className={field.field}>
            Estado
            <select className={field.control} name="state" defaultValue={complaint.state}>
              <option value="recibida">Recibida</option>
              <option value="en_atencion">En atención</option>
            </select>
          </label>
          <label className={field.field}>
            Responsable
            <select
              className={field.control}
              name="assignee"
              defaultValue={complaint.assignedTo ?? ""}
            >
              <option value="">Sin asignar</option>
              {complaint.assignedTo &&
                !assignees.some((item) => item.id === complaint.assignedTo) && (
                  <option value={complaint.assignedTo}>Responsable anterior sin acceso</option>
                )}
              {assignees.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
          <DomeButton type="submit" disabled={busy}>
            Guardar gestión
          </DomeButton>
        </form>
      )}
      <form
        className={styles.editor}
        onSubmit={(e) => onWrite({ action: "observacion", note: String(formInput(e).get("note")) })}
      >
        <label className={field.field}>
          Observación o acción adoptada
          <textarea className={field.control} name="note" required maxLength={3500} />
        </label>
        <DomeButton type="submit" disabled={busy}>
          Agregar al historial
        </DomeButton>
      </form>
      {!responded && !complaint.notifiedAt && (
        <form
          className={styles.editor}
          onSubmit={(e) => {
            const form = formInput(e);
            onWrite({
              action: "respuesta",
              text: String(form.get("response")),
              signature: String(form.get("signature")),
              sendEmail: form.get("sendEmail") === "on",
            });
          }}
        >
          <h3>Respuesta al consumidor</h3>
          <label className={field.field}>
            Respuesta
            <textarea className={field.control} name="response" required maxLength={6000} />
          </label>
          <label className={field.field}>
            Firma del proveedor
            <input className={field.control} name="signature" required maxLength={150} />
          </label>
          {complaint.receipt.original.channel === "correo" && (
            <label>
              <input type="checkbox" name="sendEmail" defaultChecked /> Poner la respuesta en cola
              de correo
            </label>
          )}
          <DomeButton type="submit" disabled={busy}>
            Asentar respuesta definitiva
          </DomeButton>
        </form>
      )}
      {responded && !complaint.notifiedAt && (
        <form
          className={styles.editor}
          onSubmit={(e) => {
            const form = formInput(e);
            onWrite({
              action: "entrega",
              date: String(form.get("date")),
              evidence: String(form.get("evidence")),
            });
          }}
        >
          <h3>Constancia de comunicación por otro medio</h3>
          <label className={field.field}>
            Fecha de comunicación (Perú)
            <input className={field.control} name="date" type="date" required />
          </label>
          <label className={field.field}>
            Referencia de la evidencia
            <textarea className={field.control} name="evidence" required maxLength={1500} />
          </label>
          <DomeButton type="submit" disabled={busy}>
            Guardar evidencia
          </DomeButton>
        </form>
      )}
      <h3>Envíos</h3>
      {complaint.mail.length ? (
        <ul>
          {complaint.mail.map((mail, i) => (
            <li key={i}>
              {complaintMailLabels[mail.kind]} · {mail.state}
              {mail.delivery_at
                ? " · " +
                  new Date(mail.delivery_at).toLocaleString("es-PE", { timeZone: "America/Lima" })
                : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p>Sin envíos por correo.</p>
      )}
      <h3>Historial</h3>
      {complaint.history.length ? (
        <ol className={styles.history}>
          {complaint.history.map((item) => (
            <li key={item.id}>
              <strong>{item.action}</strong>
              {" · "}
              <time dateTime={new Date(item.recordedAt).toISOString()}>
                {new Date(item.recordedAt).toLocaleString("es-PE", { timeZone: "America/Lima" })}
              </time>
              {item.action === "observacion" && <p>{item.note}</p>}
              {item.action === "respuesta" && (
                <p>
                  {item.text} · {item.signature}
                </p>
              )}
              {item.action === "entrega" && (
                <p>
                  {item.date} · {item.evidence}
                </p>
              )}
              {item.action === "gestion" && (
                <p>
                  {caseStateLabels[item.state]} ·{" "}
                  {assignees.find((person) => person.id === item.assignee)?.label ??
                    item.assignee ??
                    "Sin asignar"}
                </p>
              )}
            </li>
          ))}
        </ol>
      ) : (
        <p>Sin acciones registradas.</p>
      )}
    </section>
  );
}

export function ComplaintsDesk({
  canExport,
  backupKey,
}: {
  canExport: boolean;
  backupKey: string;
}) {
  const [list, setList] = useState<List>();
  const [caseData, setCaseData] = useState<{ complaint: BookCase; assignees: Assignee[] }>();
  const [filters, setFilters] = useState({ folio: "", state: "", page: 1 });
  const [message, setMessage] = useState("");
  const [writing, setWriting] = useState(false);
  const attempt = useRef<{ key: string; payload: string } | null>(null);
  const detail = useRef(0);
  useEffect(() => {
    let active = true;
    void post({ operation: "list", ...filters })
      .then((response) => response.json())
      .then((data) => {
        if (active) setList(data);
      })
      .catch((error) => {
        if (active) setMessage(error.message);
      });
    return () => {
      active = false;
    };
  }, [filters]);
  async function open(id: string) {
    const token = ++detail.current;
    const datum = await (await post({ operation: "read", id })).json();
    if (token === detail.current) setCaseData(datum);
  }
  async function write(change: CaseAction) {
    if (writing || !caseData) return;
    const { id, revision } = caseData.complaint;
    setWriting(true);
    setMessage("");
    const payload = JSON.stringify({ id, revision, change });
    if (attempt.current?.payload !== payload)
      attempt.current = { key: crypto.randomUUID(), payload };
    try {
      await post({ operation: "write", id, revision, change, operationId: attempt.current.key });
      await open(id);
      setFilters((previous) => ({ ...previous }));
      setMessage("Cambio guardado.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No pudimos guardar el cambio.");
    } finally {
      setWriting(false);
    }
  }
  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      const entries = new FormData(event.currentTarget);
      const response = await post({
        operation: "export",
        from: entries.get("from"),
        to: entries.get("to"),
      });
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "libro-de-reclamaciones.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No pudimos exportar el Libro.");
    }
  }
  return (
    <div className={styles.desk}>
      <header>
        <h1>Libro de Reclamaciones</h1>
        <p>Gestiona hojas, responsables y plazos de respuesta.</p>
      </header>
      <p role="status">{message}</p>
      <section className={styles.panel}>
        <h2>Hojas registradas</h2>
        <form
          className={styles.filters}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            setFilters({
              folio: String(form.get("folio") ?? "").trim(),
              state: String(form.get("state") ?? ""),
              page: 1,
            });
          }}
        >
          <label className={field.field}>
            Número de hoja
            <input
              className={field.control}
              name="folio"
              placeholder="AAAA-000001"
              pattern="[0-9]{1,9}|[0-9]{4}-[0-9]{1,9}"
              maxLength={14}
            />
          </label>
          <label className={field.field}>
            Estado
            <select className={field.control} name="state">
              <option value="">Todos</option>
              {Object.entries(caseStateLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <DomeButton type="submit">Buscar</DomeButton>
        </form>
        {!list ? (
          <p role="status">Cargando hojas…</p>
        ) : list.rows.length ? (
          <ul className={styles.results}>
            {list.rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  onClick={() => void open(row.id).catch((e) => setMessage(e.message))}
                  disabled={writing}
                >
                  Hoja {row.folio}
                </button>
                <span>
                  {row.kind} · {caseStateLabels[row.state]}
                </span>
                <span>Vence {row.dueOn}</span>
                {row.alert && <strong>{row.alert}</strong>}
              </li>
            ))}
          </ul>
        ) : (
          <p>No hay hojas para esta búsqueda.</p>
        )}
        <div className={styles.filters}>
          {filters.page > 1 && (
            <DomeButton
              type="button"
              onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
            >
              Anterior
            </DomeButton>
          )}
          {list?.more && (
            <DomeButton
              type="button"
              onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
            >
              Siguiente
            </DomeButton>
          )}
        </div>
      </section>
      {caseData && (
        <CasePanel
          key={caseData.complaint.id + "-" + caseData.complaint.revision}
          {...caseData}
          busy={writing}
          onWrite={(change) => void write(change)}
        />
      )}
      <details className={styles.panel}>
        <summary>Incorporar una hoja del Libro de Respaldo</summary>
        <ComplaintForm
          requestKey={backupKey}
          backup
          onImported={() => setFilters({ ...filters })}
        />
      </details>
      {canExport && (
        <details className={styles.panel}>
          <summary>Exportación para fiscalización</summary>
          <p>
            Incluye las hojas originales, historial y evidencias. El archivo contiene datos
            personales.
          </p>
          <form className={styles.filters} onSubmit={(e) => void download(e)}>
            <label className={field.field}>
              Desde
              <input className={field.control} name="from" type="date" required />
            </label>
            <label className={field.field}>
              Hasta
              <input className={field.control} name="to" type="date" required />
            </label>
            <DomeButton type="submit">Descargar exportación</DomeButton>
          </form>
        </details>
      )}
    </div>
  );
}
