import "server-only";
import { APP_CONFIG } from "@/config/app";
import { COMPANY } from "@/config/company";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildInquiryEmail(reference: string, kind: "ack" | "reply", message: string) {
  const title = kind === "reply" ? "Respuesta a tu consulta" : "Recibimos tu consulta";
  const subject = `${title} · ${reference} · GamerPerú`;
  const site = `https://${APP_CONFIG.canonicalHost}`;
  const identity = `${COMPANY.legalName} · RUC ${COMPANY.ruc}`;
  const signature = "Equipo de atención de GamerPerú";
  const text = [title, `Referencia: ${reference}`, message, signature, identity, site].join("\n\n");
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#fff;color:#18181b;font:16px/1.5 Arial,Helvetica,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:24px;border-top:4px solid #be123c">
<img src="${site}/icons/pwa-192.png" width="44" height="44" alt="GamerPerú">
<h1 style="margin:20px 0 4px;font-size:22px">${title}</h1>
<p style="margin:0 0 20px;color:#52525b">Referencia: ${escapeHtml(reference)}</p>
<p style="overflow-wrap:anywhere">${escapeHtml(message).replace(/\r\n?|\n/g, "<br>")}</p>
<p style="margin:24px 0 4px"><strong>${signature}</strong></p>
<p style="margin:0;font-size:14px;color:#52525b">${escapeHtml(identity)}<br>
<a href="${site}" style="color:#be123c">${APP_CONFIG.canonicalHost}</a></p></div></body></html>`;
  return { subject, html, text };
}
