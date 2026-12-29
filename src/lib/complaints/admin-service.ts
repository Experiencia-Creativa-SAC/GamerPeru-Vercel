import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { auditEvents } from "@/db/schema";
import { addPeruvianBusinessDays, peruDate } from "./calendar";
import { complaintHolidays } from "./config";
import type { CaseAction, caseStates, ComplaintMailKind } from "./contract";
import { folio, receiptFrom, type IntakeRow } from "./intake";
import { seal, unseal } from "./seal";

type State = (typeof caseStates)[number];
type CaseRow = IntakeRow & {
  state: State;
  assigned_to: string | null;
  revision: number;
  notified_at: string | null;
  backup_folio: string | null;
};
type HistoryRow = {
  id: string;
  actor_id: string;
  recorded_at: string;
  action: CaseAction["action"];
  ciphertext: string;
};
type MailRow = {
  kind: ComplaintMailKind;
  state: string;
  attempts: number;
  provider_id: string | null;
  delivery_at: string | null;
  delivery_event_id: string | null;
};

export async function complaintList(input: { folio: string; state: State | ""; page: number }) {
  const number = input.folio.split("-").at(-1);
  const year = input.folio.includes("-") ? input.folio.split("-")[0] : null;
  const filter = input.folio
    ? sql`AND i.number = ${Number(number)} ${year ? sql`AND i.year = ${Number(year)}` : sql``}`
    : sql``;
  const state = input.state ? sql`AND w.state = ${input.state}` : sql``;
  const rows = await db.execute<
    Pick<CaseRow, "id" | "year" | "number" | "due_on" | "kind" | "state" | "notified_at">
  >(sql`
    SELECT i.id, i.year, i.number, i.due_on::text, i.kind, w.state, w.notified_at::text
    FROM complaints_book.intakes i JOIN complaints_book.cases w ON w.intake_id=i.id
    WHERE true ${filter} ${state}
    ORDER BY i.registered_at DESC, i.id DESC
    LIMIT 26 OFFSET ${(input.page - 1) * 25}
  `);
  const today = peruDate(new Date());
  const soon = addPeruvianBusinessDays(today, 2, complaintHolidays());
  return {
    more: rows.length === 26,
    rows: rows.slice(0, 25).map((row) => ({
      id: row.id,
      folio: folio(row.year, row.number),
      kind: row.kind,
      state: row.state,
      dueOn: row.due_on,
      alert: row.notified_at
        ? ""
        : row.due_on < today
          ? "Vencida"
          : row.due_on === today
            ? "Vence hoy"
            : row.due_on <= soon
              ? "Próxima a vencer"
              : row.state === "recibida"
                ? "Nueva"
                : "",
    })),
  };
}

export async function complaintAssignees() {
  const staff = await db.execute<{ id: string; label: string }>(sql`
    SELECT DISTINCT ur.auth_user_id AS id,
      COALESCE(NULLIF(btrim(u.email),''), ur.auth_user_id::text) AS label
    FROM public.user_roles ur JOIN public.role_permissions rp ON rp.role_id=ur.role_id
    JOIN public.permissions p ON p.id=rp.permission_id JOIN auth.users u ON u.id=ur.auth_user_id
    WHERE p.name='complaints:manage' ORDER BY label LIMIT 100
  `);
  return staff;
}

const originalColumns = sql`i.id,i.year,i.number,i.registered_at::text,i.due_on::text,i.kind,i.original_ciphertext,
  i.backup_folio,w.state,w.assigned_to,w.revision,w.notified_at::text`;

async function readBookRecords(rows: CaseRow[]) {
  if (!rows.length) return [];
  const ids = sql.join(
    rows.map((row) => sql`${row.id}::uuid`),
    sql`,`
  );
  const [history, mail] = await Promise.all([
    db.execute<
      HistoryRow & { intake_id: string }
    >(sql`SELECT id,intake_id,actor_id,recorded_at::text,action,ciphertext
      FROM complaints_book.history WHERE intake_id IN (${ids}) ORDER BY recorded_at,id`),
    db.execute<
      MailRow & { intake_id: string }
    >(sql`SELECT intake_id,kind,state,attempts,provider_id,delivery_at::text,delivery_event_id
      FROM complaints_book.mail WHERE intake_id IN (${ids}) ORDER BY first_attempt_at NULLS FIRST,id`),
  ]);
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      state: row.state,
      assignedTo: row.assigned_to,
      revision: row.revision,
      backupFolio: row.backup_folio,
      notifiedAt: row.notified_at,
      receipt: await receiptFrom(row),
      history: await Promise.all(
        history
          .filter((event) => event.intake_id === row.id)
          .map(async (event) => ({
            id: event.id,
            actor: event.actor_id,
            recordedAt: event.recorded_at,
            ...(await unseal<CaseAction>(event.ciphertext, event.id)),
          }))
      ),
      mail: mail.filter((item) => item.intake_id === row.id),
    }))
  );
}

export type BookCase = Awaited<ReturnType<typeof readBookRecords>>[number];

export async function readComplaint(id: string) {
  const rows = await db.execute<CaseRow>(sql`SELECT ${originalColumns}
    FROM complaints_book.intakes i JOIN complaints_book.cases w ON w.intake_id=i.id WHERE i.id=${id}`);
  return (await readBookRecords(rows))[0] ?? null;
}

export async function changeComplaint(
  id: string,
  revision: number,
  operationId: string,
  actor: string,
  change: CaseAction
) {
  return db.transaction(async (tx) => {
    const [row] = await tx.execute<CaseRow>(sql`SELECT ${originalColumns}
      FROM complaints_book.intakes i JOIN complaints_book.cases w ON w.intake_id=i.id
      WHERE i.id=${id} FOR UPDATE OF w`);
    if (!row) return "missing";
    const [old] = await tx.execute<{
      ciphertext: string;
      actor_id: string;
    }>(sql`SELECT ciphertext, actor_id
      FROM complaints_book.history WHERE id=${operationId} AND intake_id=${id}`);
    if (old) {
      const original = await unseal<CaseAction>(old.ciphertext, operationId);
      return old.actor_id === actor && JSON.stringify(original) === JSON.stringify(change)
        ? "saved"
        : "stale";
    }
    if (row.revision !== revision) return "stale";

    if (change.action === "gestion") {
      if (row.notified_at) return "closed";
      if (change.assignee) {
        const [eligible] = await tx.execute(sql`SELECT 1 FROM public.user_roles ur
          JOIN public.role_permissions rp ON rp.role_id=ur.role_id JOIN public.permissions p ON p.id=rp.permission_id
          WHERE ur.auth_user_id=${change.assignee} AND p.name='complaints:manage' LIMIT 1`);
        if (!eligible) return "assignee";
      }
      await tx.execute(
        sql`UPDATE complaints_book.cases SET state=${change.state},assigned_to=${change.assignee} WHERE intake_id=${id}`
      );
    }

    if (change.action === "respuesta") {
      if (row.notified_at) return "closed";
      const [existing] = await tx.execute(sql`SELECT 1 FROM complaints_book.history
        WHERE intake_id=${id} AND action='respuesta' LIMIT 1`);
      if (existing) return "response_exists";
      if (change.sendEmail) {
        const receipt = await receiptFrom(row);
        const contact = receipt.original.representative ?? receipt.original.consumer;
        if (!contact.email || receipt.original.channel !== "correo") return "channel";
      }
      await tx.execute(
        sql`UPDATE complaints_book.cases SET state='en_atencion' WHERE intake_id=${id}`
      );
    }

    if (change.action === "entrega") {
      if (row.notified_at) return "closed";
      const [response] = await tx.execute<{ response_date: string; pending: boolean }>(sql`
        SELECT (h.recorded_at AT TIME ZONE 'America/Lima')::date::text AS response_date,
          EXISTS(SELECT 1 FROM complaints_book.mail m WHERE m.history_id=h.id AND m.state IN ('pendiente','enviando')) AS pending
        FROM complaints_book.history h WHERE h.intake_id=${id} AND h.action='respuesta'
      `);
      if (
        !response ||
        response.pending ||
        change.date <
          (row.backup_folio ? peruDate(new Date(row.registered_at)) : response.response_date) ||
        change.date > peruDate(new Date())
      )
        return "invalid_delivery";
      await tx.execute(sql`UPDATE complaints_book.cases
        SET state='respondida',notified_at=${change.date}::date::timestamp AT TIME ZONE 'America/Lima'
        WHERE intake_id=${id}`);
    }
    const ciphertext = await seal(change, operationId);
    await tx.execute(sql`INSERT INTO complaints_book.history(id,intake_id,actor_id,action,ciphertext)
      VALUES (${operationId},${id},${actor},${change.action},${ciphertext})`);
    if (change.action === "respuesta" && change.sendEmail)
      await tx.execute(sql`
      INSERT INTO complaints_book.mail(id,intake_id,kind,history_id)
      VALUES (${crypto.randomUUID()},${id},'respuesta',${operationId})
    `);
    await tx.execute(
      sql`UPDATE complaints_book.cases SET revision=revision+1 WHERE intake_id=${id}`
    );
    await tx.insert(auditEvents).values({
      actorType: "ADMIN",
      actorId: actor,
      action: "complaints." + change.action,
      targetType: "complaint",
      targetId: id,
    });
    return "saved";
  });
}

export async function complaintExport(from: string, to: string, actor: string) {
  const rows = await db.execute<CaseRow>(sql`SELECT ${originalColumns}
    FROM complaints_book.intakes i JOIN complaints_book.cases w ON w.intake_id=i.id
    WHERE i.registered_at >= (${from}::date::timestamp AT TIME ZONE 'America/Lima')
      AND i.registered_at < ((${to}::date + 1)::timestamp AT TIME ZONE 'America/Lima')
    ORDER BY i.year,i.number LIMIT 501`);
  if (rows.length > 500) return null;
  const records = await readBookRecords(rows);
  await db.insert(auditEvents).values({
    actorType: "ADMIN",
    actorId: actor,
    action: "complaints.exported",
    targetType: "complaints_book",
    targetId: "export",
    metadata: { from, to, count: records.length },
  });
  return records;
}
