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
import {
  ArrowLeft,
  MessagesSquare,
  StickyNote,
  LockKeyhole,
  Mail,
  UserRound,
  SlidersHorizontal,
  Send,
  MessageCircle,
  Phone,
  Info,
  CircleCheck,
} from "lucide-react";
import { Avatar, Badge, Card, sourceLabel } from "../presentation";
import s from "../consultas.module.css";
export const dynamic = "force-dynamic";
export default async function Detail({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("support:manage");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const [row] = await db.execute<{
    reference: string;
    created_at: string;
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
        <ArrowLeft size={16} /> Volver a Consultas
      </Link>
      <header className={s.detailHead}>
        <div>
          <small>{row.reference}</small>
          <h1>{row.topic}</h1>
          <p>
            {sourceLabel(row.source)} Â· {lima(row.created_at)}
          </p>
        </div>
        <Badge value={row.status} />
      </header>
      <div className={s.detailGrid}>
        <div className={s.stack}>
          <Card
            title="ConversaciÃ³n"
            icon={MessagesSquare}
            aside={entries.length + " " + (entries.length === 1 ? "entrada" : "entradas")}
          >
            <ol className={s.thread}>
              {entries.map((e) => {
                const original = e.kind === "original";
                const author = original
                  ? (sender.name ?? "Contacto")
                  : (staff.find((v) => v.id === e.actor)?.label ?? "Equipo de atenciÃ³n");
                return (
                  <li key={e.id} data-kind={e.kind}>
                    <Avatar name={author} />
                    <div>
                      <strong>{author}</strong>
                      <small>
                        {
                          {
                            original: "Mensaje recibido",
                            note: "Nota interna",
                            reply: "Respuesta por correo",
                            change: "Cambio administrativo",
                          }[e.kind]
                        }
                      </small>
                      <p className={s.bubble}>{open(e.body)}</p>
                      <small>{lima(e.created_at)}</small>
                    </div>
                  </li>
                );
              })}
            </ol>
          </Card>
          <Card
            title="Nota interna"
            icon={StickyNote}
            aside={
              <>
                <LockKeyhole size={13} /> Solo tu equipo
              </>
            }
          >
            <form className={s.form} action={addNote.bind(null, id)}>
              <input type="hidden" name="key" value={crypto.randomUUID()} />
              <textarea
                name="body"
                aria-label="Nota interna"
                required
                maxLength={4000}
                placeholder="Escribe una nota sobre esta consultaâ€¦"
              />
              <button className={s.primary}>Guardar nota</button>
            </form>
          </Card>
          <Card
            title="Responder por correo"
            icon={Mail}
            aside={mailReady() ? "Habilitado" : "Desactivado"}
          >
            {mailReady() ? (
              <Reply id={id} token={crypto.randomUUID()} />
            ) : (
              <p className={s.info}>
                <Info size={16} /> El correo de soporte aÃºn no estÃ¡ habilitado.
              </p>
            )}
          </Card>
        </div>
        <div className={s.stack}>
          <Card title="Contacto" icon={UserRound}>
            <div className={s.identity}>
              <Avatar name={sender.name ?? "Contacto"} />
              <div>
                <strong>{sender.name ?? "Contacto"}</strong>
                <small>{sender.company ?? "Cliente"}</small>
              </div>
            </div>
            <dl className={s.contact}>
              <dt>
                <Mail size={15} /> Correo electrÃ³nico
              </dt>
              <dd>{sender.email}</dd>
              {sender.phone && (
                <>
                  <dt>
                    <Phone size={15} /> TelÃ©fono
                  </dt>
                  <dd>{sender.phone}</dd>
                </>
              )}
              {[
                ["RUC", sender.ruc],
                ["Ciudad", sender.city],
                ["Tipo de negocio", sender.businessType],
              ].map(
                ([label, value]) =>
                  value && (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  )
              )}
            </dl>
            {phone && (
              <a
                className={s.whatsapp}
                referrerPolicy="no-referrer"
                href="https://web.whatsapp.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle size={17} /> WhatsApp
              </a>
            )}
          </Card>
          <Card title="Gestionar consulta" icon={SlidersHorizontal}>
            <form action={manageInquiry.bind(null, id)} className={s.form}>
              <label>
                Estado
                <select aria-label="Estado" name="status" defaultValue={row.status}>
                  {states.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Prioridad
                <select aria-label="Prioridad" name="priority" defaultValue={row.priority}>
                  {priorities.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
              <label>
                Responsable
                <select aria-label="Responsable" name="assignee" defaultValue={row.assignee ?? ""}>
                  <option value="">Sin asignar</option>
                  {staff.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <button className={s.primary}>Guardar y marcar como leÃ­da</button>
            </form>
          </Card>
          <Card title="Entregas" icon={Send}>
            {!jobs.length && <small>Sin entregas registradas.</small>}
            {jobs.map((j) => (
              <div key={j.id} className={s.job}>
                <span className={s.sendIcon}>
                  <Send size={18} />
                </span>
                <div>
                  <strong>
                    {
                      {
                        telegram: "Telegram",
                        test: "Prueba",
                        ack: "Constancia por correo",
                        reply: "Respuesta por correo",
                      }[j.kind]
                    }
                  </strong>
                  <small>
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
                  </small>
                  <small>
                    {j.attempts} {j.attempts === 1 ? "intento" : "intentos"}
                  </small>
                  {(Boolean(j.error_code) || Boolean(j.provider_id)) && (
                    <details>
                      <summary>Detalles tÃ©cnicos</summary>
                      <small>{[j.error_code, j.provider_id].filter(Boolean).join(" Â· ")}</small>
                    </details>
                  )}
                  {j.can_retry && (
                    <form action={retryJob.bind(null, j.id)}>
                      <button className={s.secondary}>Reintentar</button>
                    </form>
                  )}
                </div>
                {["accepted", "delivered", "sent"].includes(j.status) && (
                  <CircleCheck size={16} className={s.delivered} />
                )}
              </div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
