import { sql } from "drizzle-orm";
import { supportDb as db } from "@/lib/support/database";
import { requirePermission } from "@/lib/auth/rbac";
import { searchInbox, notificationSettings, testTelegram } from "@/lib/support/admin";
import { supportStaff } from "@/lib/support/staff";
import { telegramReady, mailReady } from "@/lib/support/delivery";
import { sources, lima } from "@/lib/support/options";
import { Inbox } from "./inbox";
import s from "../blog/blog.module.css";
export const dynamic = "force-dynamic";
export default async function Page() {
  const auth = await requirePermission("support:manage");
  const [initial, staff, metrics] = await Promise.all([
    searchInbox(new FormData()),
    supportStaff(),
    db.execute<{
      source: string;
      total: number;
      new: number;
      pending: number;
      answered: number;
      resolved: number;
      minutes: number | null;
    }>(
      sql`select source,count(*) total,count(*) filter(where status='Nueva') new,count(*) filter(where status in ('Nueva','En atención')) pending,count(*) filter(where status='Respondida') answered,count(*) filter(where status='Resuelta') resolved,round(avg(extract(epoch from (first_response_at-created_at))/60)) minutes from support_desk.inquiries group by source`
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
  return (
    <div className={s.workspace}>
      <header className={s.pageHead}>
        <h1>Bandeja de entrada</h1>
      </header>
      <Inbox initial={initial} staff={staff} />
      {metrics.length > 0 && (
        <details>
          <summary>Indicadores por formulario</summary>
          {metrics.map((m) => (
            <p key={m.source}>
              {m.source} · {m.new} nuevas · {m.pending} pendientes · {m.answered} respondidas ·{" "}
              {m.resolved} resueltas · Primera respuesta{" "}
              {m.minutes == null ? "—" : m.minutes + " min"}
            </p>
          ))}
        </details>
      )}
      {prefs && (
        <details>
          <summary>Notificaciones</summary>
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
  );
}
