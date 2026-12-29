import Image from "next/image";
import type { ReactNode } from "react";
import { GRIP_LABELS, type MouseGrip } from "@/lib/mouse-recommender/model";
import { GRIP_PHOTOS } from "./grip-photos";
import styles from "./mouse-recommender.module.css";

export const GRIPS = [
  { value: "palm", description: "Palma apoyada" },
  { value: "claw", description: "Dedos arqueados" },
  { value: "fingertip", description: "Apoyo en las puntas" },
] as const;

export function HandIllustration() {
  return (
    <div className={styles.measurementArt} aria-hidden="true">
      <div className={styles.hand}>
        <span className={styles.wrist} />
        <span className={styles.thumb} />
        <span className={styles.palm} />
        <span className={styles.fingers}>
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className={styles.measureLine} />
        <span className={styles.measureEnd} />
        <span className={styles.measureStart} />
      </div>
    </div>
  );
}

export function GripChoices({
  value,
  onChange,
}: {
  value: MouseGrip | "";
  onChange: (value: MouseGrip | "") => void;
}) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.visuallyHidden}>Tipo de agarre</legend>
      <div className={styles.grips}>
        {GRIPS.map(({ value: grip, description }) => (
          <label key={grip} className={styles.grip}>
            <input
              type="radio"
              name="grip"
              checked={value === grip}
              onChange={() => onChange(grip)}
            />
            <Image
              src={GRIP_PHOTOS[grip]}
              alt=""
              width={320}
              height={180}
              className={styles.gripPhoto}
              unoptimized
            />
            <strong>{GRIP_LABELS[grip]}</strong>
            <span>{description}</span>
          </label>
        ))}
      </div>
      <label className={styles.unsure}>
        <input type="radio" name="grip" checked={value === ""} onChange={() => onChange("")} />
        No estoy seguro
      </label>
    </fieldset>
  );
}

export function Choices<T extends string>({
  label,
  name,
  value,
  options,
  onChange,
}: {
  label: string;
  name: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className={styles.group}>
      <legend>{label}</legend>
      <div className={styles.choices}>
        {options.map((option) => (
          <label key={option.value} className={styles.choice}>
            <input
              type="radio"
              name={name}
              checked={option.value === value}
              onChange={() => onChange(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function DecimalField({
  id,
  label,
  hint,
  unit,
  value,
  error,
  onChange,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  unit: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const description = [hint ? id + "-hint" : "", error ? id + "-error" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.input}>
        <input
          type="text"
          id={id}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          maxLength={9}
          aria-invalid={error ? true : undefined}
          aria-describedby={description || undefined}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        <span aria-hidden="true">{unit}</span>
      </div>
      {hint && (
        <span id={id + "-hint"} className={styles.hint}>
          {hint}
        </span>
      )}
      {error && (
        <span id={id + "-error"} className={styles.error}>
          {error}
        </span>
      )}
    </div>
  );
}
