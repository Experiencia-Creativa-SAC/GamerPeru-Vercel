"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { supportDb as db } from "@/lib/support/database";
import { requirePermission } from "@/lib/auth/rbac";
import { seal, open, searchKey } from "./private-data";
import { sources, states, priorities } from "./options";
import { mailReady, telegramReady } from "./delivery";

const uuid = z.string().uuid();
const refresh = () => revalidatePath("/admin/consultas", "layout");
export async function searchInbox(form: FormData, page = 1) {
  await requirePermission("support:manage");
  const filters = [sql`true`];
  const val = (key: string) => String(form.get(key) ?? "").trim();
  if (val("view") === "pending") filters.push(sql`status in ('Nueva','En atención')`);
  if (val("view") === "archived") filters.push(sql`status='Archivada'`);
  if (val("source")) filters.push(sql`source=${z.enum(sources).parse(val("source"))}`);
  if (val("status")) filters.push(sql`status=${z.enum(states).parse(val("status"))}`);
  if (val("priority")) filters.push(sql`priority=${z.enum(priorities).parse(val("priority"))}`);
  if (val("unread")) filters.push(sql`read_at is null`);
  if (val("assignee")) filters.push(sql`assignee=${uuid.parse(val("assignee"))}`);
  for (const key of ["from", "until"]) {
    if (!val(key)) continue;
    const day = z.string().date().parse(val(key));
    filters.push(
      key === "from"
        ? sql`created_at >= (${day}::date::timestamp at time zone 'America/Lima')`
        : sql`created_at < ((${day}::date+1)::timestamp at time zone 'America/Lima')`
    );
  }
  if (val("q")) {
    const q = z.string().max(160).parse(val("q"));
    filters.push(
      /^GP-\d{4}-\d{6,}$/i.test(q)
        ? sql`reference=${q.toUpperCase()}`
        : sql`search_keys @> array[${searchKey(q)}]::text[]`
    );
  }
  const rows = await db.execute<{
    id: string;
    reference: string;
    sender: string;
    source: string;
    topic: string;
    priority: string;
    status: string;
    assignee: string | null;
    created_at: string;
    touched_at: string;
    read_at: string | null;
  }>(
    sql`select id,reference,sender,source,topic,priority,status,assignee,created_at,touched_at,read_at from support_desk.inquiries where ${sql.join(filters, sql` and `)} order by touched_at desc,id limit 26 offset ${(z.number().int().min(1).max(10000).parse(page) - 1) * 25}`
  );
  return {
    more: rows.length > 25,
    rows: rows
      .slice(0, 25)
      .map(({ sender, ...row }) => ({ ...row, name: String(JSON.parse(open(sender)).name) })),
  };
}

export async function manageInquiry(id: string, form: FormData) {
  const actor = (await requirePermission("support:manage")).authUserId;
  uuid.parse(id);
  const status = z.enum(states).parse(form.get("status")),
    priority = z.enum(priorities).parse(form.get("priority"));
  const assignee = form.get("assignee") ? uuid.parse(form.get("assignee")) : null;
  await db.transaction(async (tx) => {
    if (
      assignee &&
      !(await tx.execute(sql`select 1 from support_desk.assignable_staff where id=${assignee}`))
        .length
    )
      throw new Error("Responsable no disponible.");
    const [prior] = await tx.execute(
      sql`select status,priority,assignee from support_desk.inquiries where id=${id} for update`
    );
    if (!prior) throw new Error("Consulta no disponible.");
    await tx.execute(
      sql`update support_desk.inquiries set status=${status},priority=${priority},assignee=${assignee},read_at=coalesce(read_at,now()),resolved_at=case when ${status}='Resuelta' then coalesce(resolved_at,now()) end,touched_at=now() where id=${id}`
    );
    await tx.execute(
      sql`insert into support_desk.entries(inquiry_id,actor,kind,body) values (${id},${actor},'change',${seal(JSON.stringify({ anterior: prior, actual: { status, priority, assignee } }))})`
    );
  });
  refresh();
}

async function append(id: string, form: FormData, kind: "note" | "reply") {
  const actor = (await requirePermission("support:manage")).authUserId;
  uuid.parse(id);
  const key = uuid.parse(form.get("key")),
    text = z.string().trim().min(1).max(4000).parse(form.get("body"));
  if (kind === "reply" && !mailReady()) throw new Error("Correo de soporte desactivado.");
  await db.transaction(async (tx) => {
    const created = await tx.execute(
      sql`insert into support_desk.entries(id,inquiry_id,actor,kind,body) values(${key},${id},${actor},${kind},${seal(text)}) on conflict (id) do nothing returning id`
    );
    if (!created.length) {
      const [existing] = await tx.execute<{ body: string }>(
        sql`select body from support_desk.entries where id=${key} and inquiry_id=${id} and actor=${actor} and kind=${kind}`
      );
      if (!existing || open(existing.body) !== text)
        throw new Error("Actualiza la consulta antes de registrar otro mensaje.");
      return;
    }
    if (kind === "reply")
      await tx.execute(
        sql`insert into support_desk.outbox(inquiry_id,entry_id,kind) values(${id},${key},'reply')`
      );
    await tx.execute(
      sql`update support_desk.inquiries set touched_at=now(),read_at=coalesce(read_at,now()) where id=${id}`
    );
  });
  refresh();
}
export async function addNote(id: string, form: FormData) {
  await append(id, form, "note");
}
export async function queueReply(id: string, form: FormData) {
  await append(id, form, "reply");
}

export async function notificationSettings(form: FormData) {
  await requirePermission("support:manage");
  const actor = (await requirePermission("staff:manage")).authUserId;
  const allowed = z.array(z.enum(sources)).max(4).parse(form.getAll("source"));
  const selected = allowed.length
    ? sql`array[${sql.join(
        allowed.map((s) => sql`${s}`),
        sql`,`
      )}]::text[]`
    : sql`'{}'::text[]`;
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`update support_desk.preferences set telegram=${form.has("telegram")},sources=${selected},acknowledgement=${form.has("ack")}`
    );
    await tx.execute(
      sql`insert into support_desk.settings_audit(actor,action) values(${actor},'preferencias actualizadas')`
    );
  });
  refresh();
}
export async function testTelegram() {
  await requirePermission("support:manage");
  const actor = (await requirePermission("staff:manage")).authUserId;
  if (!telegramReady()) throw new Error("Telegram desactivado.");
  await db.transaction(async (tx) => {
    await tx.execute(sql`insert into support_desk.outbox(kind) values ('test')`);
    await tx.execute(
      sql`insert into support_desk.settings_audit(actor,action) values(${actor},'prueba Telegram')`
    );
  });
  refresh();
}
export async function retryJob(id: string) {
  const actor = (await requirePermission("support:manage")).authUserId;
  await db.transaction(async (tx) => {
    const [job] = await tx.execute(
      sql`update support_desk.outbox set status='pending',due_at=now(),error_code=null,manual_retries=manual_retries+1 where id=${uuid.parse(id)} and status='failed' and manual_retries<3 and created_at>now()-interval '23 hours' and provider_id is null and inquiry_id is not null returning inquiry_id`
    );
    if (job)
      await tx.execute(
        sql`insert into support_desk.entries(inquiry_id,actor,kind,body) values(${job.inquiry_id},${actor},'change',${seal("Reintento de notificación")})`
      );
  });
  refresh();
}
