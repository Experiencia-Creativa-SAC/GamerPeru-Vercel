import { sql } from "drizzle-orm";
import { supportDb as db } from "@/lib/support/database";
import { requirePermission } from "@/lib/auth/rbac";
import { searchInbox, notificationSettings, testTelegram } from "@/lib/support/admin";
import { supportStaff } from "@/lib/support/staff";
import { telegramReady, mailReady } from "@/lib/support/delivery";
import { sources, lima } from "@/lib/support/options";
import { Inbox } from "./inbox";
import { BarChart3, Bell } from "lucide-react";
import { PageHeader } from "@/components/admin/ui/page-header";
import { sourceLabel } from "./presentation";
import s from "./consultas.module.css";
export const dynamic = "force-dynamic";
export default async function Page() {
  const auth = await requirePermission("support:manage");
  const pending = new FormData();
  pending.set("view", "pending");
  const [initial, staff, metrics] = await Promise.all([
    searchInbox(pending),
    supportStaff(),
    db.execute<{
      source: string;
      total: number;
      new: number;
      pending: number;
      answered: number;
      resolved: number;
      archived: number;
      minutes: number | null;
    }>(
      sql`select source,count(*) total,count(*) filter(where status='Nueva') new,count(*) filter(where status in ('Nueva','En atención')) pending,count(*) filter(where status='Respondida') answered,count(*) filter(where status='Resuelta') resolved,count(*) filter(where status='Archivada') archived,round(avg(extract(epoch from (first_response_at-created_at))/60)) minutes from support_desk.inquiries group by source`
    ),
  ]);
  const prefs = auth.permissions.has("staff:manage")
    ? (
        await db.execute<{ telegram: boolean; sources: string[]; acknowledgement: boolean }>(
          sql`select * from support_desk.preferences`
        )
      )[0]
    : null;
  const [health] = prefs
    ? await db.execute<{ sent: string | null; error: string | null }>(
        sql`select max(sent_at) sent,(select error_code from support_desk.outbox where error_code is not null order by due_at desc limit 1) error from support_desk.outbox`
      )
    : [];
  const counts = metrics.reduce(
    (n, m) => ({
      pending: n.pending + Number(m.pending),
      all: n.all + Number(m.total),
      archived: n.archived + Number(m.archived),
    }),
    { pending: 0, all: 0, archived: 0 }
  );
  return (
    <div className={s.workspace}>
      <PageHeader
        title="Consultas"
        description="Atiende y organiza las consultas de tus clientes."
        actions={<span className={s.pending}>{counts.pending} por atender</span>}
      />
      <Inbox initial={initial} staff={staff} counts={counts} />
      <div className={s.extras}>
        {metrics.length > 0 && (
          <details>
            <summary>
              <BarChart3 size={17} /> Indicadores por formulario
            </summary>
            {metrics.map((m) => (
              <p key={m.source}>
                {sourceLabel(m.source)} · {m.new} nuevas · {m.pending} pendientes · {m.answered}{" "}
                respondidas · {m.resolved} resueltas · Primera respuesta{" "}
                {m.minutes == null ? "—" : m.minutes + " min"}
              </p>
            ))}
          </details>
        )}
        {prefs && (
          <details>
            <summary>
              <Bell size={17} /> Notificaciones
            </summary>
            <p>
              Telegram {telegramReady() ? "configurado" : "desactivado"} · Correo{" "}
              {mailReady() ? "configurado" : "desactivado"} · Último envío{" "}
              {health?.sent ? lima(health.sent) : "—"} · Error {health?.error ?? "—"}
            </p>
            <form action={notificationSettings}>
              <label>
                <input type="checkbox" name="telegram" defaultChecked={prefs.telegram} /> Alertas de
                soporte por Telegram
              </label>
              {sources.map((v) => (
                <label key={v}>
                  <input
                    type="checkbox"
                    name="source"
                    value={v}
                    defaultChecked={prefs.sources.includes(v)}
                  />
                  {v}
                </label>
              ))}
              <label>
                <input type="checkbox" name="ack" defaultChecked={prefs.acknowledgement} />{" "}
                Confirmación al cliente por correo
              </label>
              <button className={s.primary}>Guardar preferencias</button>
            </form>
            <form action={testTelegram}>
              <button className={s.secondary} disabled={!telegramReady()}>
                Enviar prueba de Telegram
              </button>
            </form>
          </details>
        )}
      </div>
    </div>
  );
}
