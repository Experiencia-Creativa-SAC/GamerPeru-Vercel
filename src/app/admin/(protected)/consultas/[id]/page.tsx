import { SupportStatusObserver } from "@/components/admin/use-pending-support";
import { notFound } from "next/navigation";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { supportDb as db } from "@/lib/support/database";
import { requirePermission } from "@/lib/auth/rbac";
import { addNote, manageInquiry, retryJob } from "@/lib/support/admin";
import { supportStaff } from "@/lib/support/staff";
import { open } from "@/lib/support/private-data";
import { states, priorities, lima } from "@/lib/support/options";
import { mailStatus } from "@/lib/support/mail-status";
import { mailReady } from "@/lib/support/delivery";
import { Reply } from "./reply";
import Link from "@/components/app-link";
import s from "../../blog/blog.module.css";
export const dynamic = "force-dynamic";
export default async function Detail({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("support:manage");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const [row] = await db.execute<{
    reference: string;
    sender: string;
    source: string;
    topic: string;
    status: string;
    priority: string;
    assignee: string | null;
  }>(sql`select * from support_desk.inquiries where id=${id}`);
  if (!row) notFound();
  const sender = JSON.parse(open(row.sender)) as Record<string, string>;
  const [staff, entries, jobs] = await Promise.all([
    supportStaff(),
    db.execute<{
      id: string;
      body: string;
      kind: string;
      created_at: string;
      actor: string | null;
    }>(
      sql`select id,body,kind,created_at,actor from support_desk.entries where inquiry_id=${id} order by created_at,id`
    ),
    db.execute<{
      id: string;
      kind: string;
      status: string;
      attempts: number;
      can_retry: boolean;
      error_code: string | null;
      provider_id: string | null;
    }>(
      sql`select id,kind,${mailStatus} as status,attempts,error_code,provider_id,(status='failed' and manual_retries<3 and provider_id is null and created_at>now()-interval '23 hours') as can_retry from support_desk.outbox o where inquiry_id=${id} order by created_at`
    ),
  ]);
  const digits = (sender.phone ?? "").replace(/[^0-9]/g, "");
  const phone = /^9\d{8}$/.test(digits)
    ? "51" + digits
    : /^\+/.test(sender.phone ?? "") && /^\d{8,15}$/.test(digits)
      ? digits
      : "";
  return (
    <div className={s.workspace}>
      <SupportStatusObserver key={id} status={row.status} />
      <Link href="/admin/consultas" className={s.back}>
        Bandeja de entrada
      </Link>
      <header className={s.pageHead}>
        <h1>{row.reference}</h1>
      </header>
      <h2>{row.topic}</h2>
      <p>
        {row.source} · {sender.name} · {sender.email}
      </p>
      <p>
        {[sender.company, sender.ruc, sender.city, sender.businessType, sender.phone]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {phone && (
        <a
          className={s.secondary}
          referrerPolicy="no-referrer"
          href="https://web.whatsapp.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir WhatsApp Web para contactar al teléfono indicado
        </a>
      )}
      <form action={manageInquiry.bind(null, id)} className={s.filters}>
        <label>
          Estado
          <select name="status" defaultValue={row.status}>
            {states.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Prioridad
          <select name="priority" defaultValue={row.priority}>
            {priorities.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Responsable
          <select name="assignee" defaultValue={row.assignee ?? ""}>
            <option value="">Sin asignar</option>
            {staff.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <button className={s.secondary}>Guardar y marcar como leída</button>
      </form>
      <h2>Historial</h2>
      <ol>
        {entries.map((e) => (
          <li key={e.id}>
            <strong>
              {
                {
                  original: "Mensaje recibido",
                  note: "Nota interna",
                  reply: "Respuesta por correo",
                  change: "Cambio administrativo",
                }[e.kind]
              }
            </strong>{" "}
            · {lima(e.created_at)} {staff.find((v) => v.id === e.actor)?.label}
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{open(e.body)}</p>
          </li>
        ))}
      </ol>
      <form action={addNote.bind(null, id)}>
        <input type="hidden" name="key" value={crypto.randomUUID()} />
        <label>
          Nota interna
          <textarea name="body" required maxLength={4000} />
        </label>
        <button className={s.secondary}>Guardar nota interna</button>
      </form>
      <h2>Responder por correo</h2>
      {mailReady() ? (
        <Reply id={id} token={crypto.randomUUID()} />
      ) : (
        <p>Correo de soporte desactivado.</p>
      )}
      <h2>Entregas</h2>
      {jobs.map((j) => (
        <div key={j.id}>
          {
            {
              telegram: "Telegram",
              test: "Prueba",
              ack: "Constancia por correo",
              reply: "Respuesta por correo",
            }[j.kind]
          }{" "}
          ·{" "}
          {
            {
              pending: "Pendiente",
              processing: "En proceso",
              sent: "Enviado",
              delivery_delayed: "Entrega retrasada",
              complained: "Queja de spam",
              accepted: "Aceptado por el proveedor",
              delivered: "Entregado",
              bounced: "Rebotado",
              failed: "Fallido",
              cancelled: "Cancelado",
            }[j.status]
          }{" "}
          · Intentos {j.attempts} · {j.error_code ?? j.provider_id ?? "—"}
          {j.can_retry && (
            <form action={retryJob.bind(null, j.id)}>
              <button className={s.secondary}>Reintentar</button>
            </form>
          )}
        </div>
      ))}
    </div>
  );
}
