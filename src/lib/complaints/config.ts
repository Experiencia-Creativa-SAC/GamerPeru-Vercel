import "server-only";
import { z } from "zod";
import { COMPANY } from "@/config/company";
import { getEmailConfig } from "@/lib/email/config";
import { civilDate, providerSchema } from "./contract";

const ADDRESS = "Av. Aramburú 1160, Surquillo";

export function complaintsProvider() {
  return providerSchema.parse({
    name: COMPANY.legalName,
    ruc: "20602218725",
    address: ADDRESS,
    email: "contacto@xpcreativa.com",
    contingency:
      "Si el Libro virtual no está disponible, solicita el Libro de Respaldo físico en " +
      ADDRESS +
      ".",
  });
}

export function complaintNoticeEmail() {
  const email = z.string().email().safeParse(process.env.GP_COMPLAINTS_NOTICE_EMAIL?.trim());
  return email.success ? email.data : null;
}

export function complaintsAvailable() {
  return (
    process.env.GP_COMPLAINTS_ENABLED === "true" &&
    process.env.GP_COMPLAINTS_MAIL_ENABLED === "true" &&
    Boolean(getEmailConfig()) &&
    Boolean(complaintNoticeEmail()) &&
    /^whsec_[A-Za-z0-9+/=]{22,}$/.test(process.env.GP_COMPLAINTS_WEBHOOK_SECRET ?? "") &&
    /^[a-fA-F0-9]{128}$/.test(process.env.GP_COMPLAINTS_KEY_V1 ?? "")
  );
}

export function complaintHolidays() {
  const dates = (process.env.GP_COMPLAINTS_EXTRA_HOLIDAYS ?? "")
    .split(",")
    .map((date) => date.trim())
    .filter(Boolean);
  return new Set(dates.map((date) => civilDate.parse(date)));
}
