import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import s from "./consultas.module.css";

export function sourceLabel(value: string) {
  return (
    (
      {
        contacto: "Contacto",
        distribuidores: "Distribuidores",
        "tienda-oficial": "Tienda oficial",
        "preguntas-frecuentes": "Preguntas frecuentes",
      } as Record<string, string>
    )[value] ?? value
  );
}
export function Avatar({ name }: { name: string }) {
  const words = name.trim().split(/\s+/);
  return (
    <span className={s.avatar} aria-hidden="true">
      {[words[0], words.length > 1 ? words[words.length - 1] : ""]
        .map((w) => Array.from(w ?? "")[0])
        .join("")
        .toLocaleUpperCase("es-PE")}
    </span>
  );
}
export function Badge({ value }: { value: string }) {
  return (
    <span className={s.badge} data-state={value}>
      {value}
    </span>
  );
}
const date = new Intl.DateTimeFormat("es-PE", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "America/Lima",
});
const time = new Intl.DateTimeFormat("es-PE", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "America/Lima",
});
export function Stamp({ value }: { value: string }) {
  const at = new Date(value);
  return (
    <time className={s.stamp} dateTime={at.toISOString()}>
      {date.format(at)}
      <span>{time.format(at)}</span>
    </time>
  );
}
export function Card({
  title,
  icon: Icon,
  aside,
  children,
}: {
  title: string;
  icon: LucideIcon;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={s.card}>
      <header className={s.cardHead}>
        <h2>
          <Icon size={18} aria-hidden="true" />
          {title}
        </h2>
        {aside && <small>{aside}</small>}
      </header>
      <div className={s.body}>{children}</div>
    </section>
  );
}
