"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DomeButton } from "@/components/ui";
import fields from "@/components/support/inquiry-fields.module.css";
import formStyles from "@/components/support/inquiry-forms.module.css";
import { bookNotice, definitions, receiptText } from "@/lib/complaints/receipt";
import type { Receipt } from "@/lib/complaints/contract";
import styles from "./complaints.module.css";

const endpoint = "/api/libro-de-reclamaciones";
const privacyUrl = "/legal/privacidad";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={fields.field}>
      <span className={fields.label}>{label}</span>
      {children}
    </label>
  );
}

function Identity({ prefix, required }: { prefix: string; required: boolean }) {
  return (
    <>
      <Field label="Nombres y apellidos">
        <input
          className={fields.control}
          name={prefix + "Name"}
          maxLength={150}
          required={required}
        />
      </Field>
      <div className={formStyles.row}>
        <Field label="Tipo de documento">
          <select className={fields.control} name={prefix + "DocumentType"}>
            <option>DNI</option>
            <option>CE</option>
            <option>Pasaporte</option>
            <option>Otro</option>
          </select>
        </Field>
        <Field label="Número de documento">
          <input
            className={fields.control}
            name={prefix + "DocumentNumber"}
            maxLength={20}
            required={required}
          />
        </Field>
      </div>
      <Field label="Domicilio">
        <input className={fields.control} name={prefix + "Address"} maxLength={400} />
      </Field>
      <div className={formStyles.row}>
        <Field label="Teléfono (opcional)">
          <input className={fields.control} name={prefix + "Phone"} type="tel" maxLength={32} />
        </Field>
        <Field label="Correo electrónico">
          <input className={fields.control} name={prefix + "Email"} type="email" maxLength={254} />
        </Field>
      </div>
    </>
  );
}

function PrintReceipt({ receipt }: { receipt: Receipt }) {
  const text = receiptText(receipt);
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "hoja-de-reclamacion.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <section
      className={styles.printable}
      aria-labelledby="receipt-title"
      tabIndex={-1}
      ref={(node) => node?.focus()}
    >
      <h2 id="receipt-title">Constancia registrada</h2>
      <p>
        Guarda una copia de tu hoja.{" "}
        {receipt.original.sendCopy && "Se solicitó su envío al correo indicado."}
      </p>
      <pre className={styles.receipt}>{text}</pre>
      <div className={styles.buttons}>
        <DomeButton type="button" onClick={download}>
          Descargar constancia
        </DomeButton>{" "}
        <DomeButton type="button" onClick={() => window.print()}>
          Imprimir
        </DomeButton>
      </div>
    </section>
  );
}

export function ComplaintForm({
  requestKey,
  backup = false,
  onImported,
}: {
  requestKey: string;
  backup?: boolean;
  onImported?: (receipt: Receipt) => void;
}) {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [receipt, setReceipt] = useState<Receipt>();
  const [minor, setMinor] = useState(false);
  const [copy, setCopy] = useState(false);
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) alert.current?.focus();
  }, [message]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string") params.append(name, value);
    }
    try {
      const response = await fetch(
        backup ? "/api/admin/libro-de-reclamaciones/respaldo" : endpoint,
        {
          method: "POST",
          headers: { Accept: "application/json" },
          cache: "no-store",
          body: params,
        }
      );
      const data = await response.json();
      if (response.ok && data.receipt) {
        setReceipt(data.receipt);
        onImported?.(data.receipt);
      } else {
        const labels: Record<string, string> = {
          "original.consumer.documentNumber": "Número de documento del consumidor",
          "original.representative.documentNumber": "Número de documento del representante",
          "original.consumer.address": "Domicilio del consumidor",
          "original.representative.address": "Domicilio del representante",
          "original.consumer.email": "Correo del consumidor",
          "original.representative.email": "Correo del representante",
          "original.representative.name": "Nombre del representante",
          "original.signature": "Firma declarada",
          emailConfirmation: "Confirmación de correo",
        };
        const affected = (Array.isArray(data.fields) ? (data.fields as string[]) : [])
          .map((key) => labels[key])
          .filter(Boolean);
        setMessage([data.message ?? "No pudimos comprobar el registro.", ...affected].join(" "));
      }
    } catch {
      setMessage("No pudimos comprobar el registro. Puedes reintentar desde esta misma hoja.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  if (receipt) return <PrintReceipt receipt={receipt} />;
  return (
    <form
      className={formStyles.form}
      action={backup ? "/api/admin/libro-de-reclamaciones/respaldo" : endpoint}
      method="post"
      onSubmit={submit}
    >
      <input type="hidden" name="requestKey" value={requestKey} />
      <div className={fields.trap} aria-hidden="true">
        <label>
          Sitio web
          <input name="website" autoComplete="off" tabIndex={-1} />
        </label>
      </div>
      {backup && (
        <fieldset className={styles.group}>
          <legend>Hoja física de respaldo</legend>
          <Field label="Número original de la hoja">
            <input className={fields.control} name="backupFolio" required maxLength={70} />
          </Field>
          <Field label="Fecha y hora original (Perú)">
            <input className={fields.control} name="backupDate" type="datetime-local" required />
          </Field>
        </fieldset>
      )}
      <fieldset className={styles.group}>
        <legend>1. Identificación del consumidor</legend>
        <Identity prefix="consumer" required />
        <label>
          <input
            type="checkbox"
            name="minor"
            checked={minor}
            onChange={(e) => setMinor(e.target.checked)}
          />{" "}
          El consumidor es menor de edad
        </label>
        <details open={minor || undefined}>
          <summary>Padre, madre o representante, si corresponde</summary>
          <div className={styles.group}>
            <Identity prefix="representative" required={minor} />
          </div>
        </details>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>2. Identificación del bien contratado</legend>
        <Field label="Tipo de bien">
          <select className={fields.control} name="subjectType">
            <option value="producto">Producto</option>
            <option value="servicio">Servicio</option>
          </select>
        </Field>
        <Field label="Descripción del producto o servicio">
          <textarea className={fields.control} name="subject" required maxLength={1000} />
        </Field>
        <Field label="Monto reclamado en soles (si corresponde)">
          <input
            className={fields.control}
            name="amount"
            inputMode="decimal"
            pattern="[0-9]{1,9}([.,][0-9]{1,2})?"
            maxLength={14}
          />
        </Field>
      </fieldset>
      <fieldset className={styles.group}>
        <legend>3. Detalle de la reclamación y pedido</legend>
        <label>
          <input required type="radio" name="kind" value="reclamo" /> <strong>Reclamo.</strong>{" "}
          {definitions.reclamo}
        </label>
        <label>
          <input required type="radio" name="kind" value="queja" /> <strong>Queja.</strong>{" "}
          {definitions.queja}
        </label>
        <Field label="Detalle de lo ocurrido">
          <textarea
            className={fields.control + " " + fields.textarea}
            name="detail"
            required
            maxLength={4000}
          />
        </Field>
        <Field label="Pedido del consumidor">
          <textarea
            className={fields.control + " " + fields.textarea}
            name="request"
            required
            maxLength={2000}
          />
        </Field>
        <Field label="Canal para recibir la respuesta">
          <select className={fields.control} name="channel">
            <option value="correo">Correo electrónico</option>
            <option value="domicilio">Domicilio</option>
          </select>
        </Field>
        <Field label="Firma declarada (nombres y apellidos de quien presenta la hoja)">
          <input className={fields.control} name="signature" required maxLength={150} />
        </Field>
        {backup ? (
          <label>
            <input
              type="checkbox"
              name="sendCopy"
              checked={copy}
              onChange={(e) => setCopy(e.target.checked)}
            />{" "}
            Enviar una copia por correo electrónico
          </label>
        ) : (
          <p>Si indicas un correo electrónico, enviaremos allí una copia de la hoja.</p>
        )}
        <Field label="Confirma el correo de la persona que recibirá la copia">
          <input
            className={fields.control}
            name="emailConfirmation"
            type="email"
            maxLength={254}
            required={copy}
          />
        </Field>
      </fieldset>
      <p>{bookNotice}</p>
      <p>
        Experiencia Creativa SAC usa estos datos para gestionar la hoja, emitir la constancia,
        comunicar la respuesta y atender requerimientos de fiscalización. Si indicas un correo, el
        proveedor de mensajería procesa los datos necesarios para entregar la constancia o la
        respuesta. El Libro y sus evidencias se conservan al menos dos años y pueden ponerse a
        disposición de Indecopi cuando los solicite.
      </p>
      <p>
        Puedes ejercer tus derechos de protección de datos en{" "}
        <a href="mailto:contacto@xpcreativa.com">contacto@xpcreativa.com</a> y consultar la{" "}
        <a href={privacyUrl}>Política de privacidad</a>. Evita escribir contraseñas, datos bancarios
        u otros datos ajenos a tu solicitud.
      </p>
      <p
        className={formStyles.formError + " " + styles.status}
        ref={alert}
        tabIndex={-1}
        role="alert"
      >
        {message}
      </p>
      <DomeButton type="submit" className={formStyles.submit} disabled={pending}>
        {pending ? "Registrando…" : backup ? "Incorporar hoja de respaldo" : "Registrar hoja"}
      </DomeButton>
      <noscript>
        <p>
          Al registrar la hoja se abrirá la constancia. Usa la opción de imprimir o guardar como PDF
          de tu navegador.
        </p>
      </noscript>
    </form>
  );
}
