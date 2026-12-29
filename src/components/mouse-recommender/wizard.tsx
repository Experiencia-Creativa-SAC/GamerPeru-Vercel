"use client";

import Image from "next/image";
import Link from "@/components/app-link";
import { useEffect, useRef, useState } from "react";
import { formatCurrency } from "@/lib/utils/currency";
import {
  MOUSE_CATALOG_ENDPOINT,
  MOUSE_CATALOG_MAX_AGE_SECONDS,
  MOUSE_CATALOG_REFRESH_RETRY_SECONDS,
  SHAPE_LABELS,
  isFreshMouseSnapshot,
  type MouseAnswers,
  type MouseCatalogSnapshot,
} from "@/lib/mouse-recommender/model";
import { parseOptionalDecimal, recommendMouses } from "@/lib/mouse-recommender/recommend";
import { Choices, DecimalField, GripChoices, HandIllustration } from "./steps";
import styles from "./mouse-recommender.module.css";

const steps = ["Medición", "Agarre", "Preferencias", "Presupuesto"] as const;
const resultStep = steps.length;

type Draft = {
  length: string;
  grip: NonNullable<MouseAnswers["grip"]> | "";
  hand: NonNullable<MouseAnswers["hand"]> | "";
  game: NonNullable<MouseAnswers["game"]> | "";
  weight: string;
  prefersLight: boolean;
  shape: NonNullable<MouseAnswers["shape"]> | "";
  budget: string;
};

const initial: Draft = {
  length: "",
  grip: "",
  hand: "",
  game: "",
  weight: "",
  prefersLight: false,
  shape: "",
  budget: "",
};

const numericFields = {
  length: { id: "hand-length", min: 7, max: 35, message: "Escribe un largo entre 7 y 35 cm." },
  weight: { id: "mouse-weight", min: 10, max: 300, message: "Escribe un peso entre 10 y 300 g." },
  budget: {
    id: "mouse-budget",
    min: 0.01,
    max: 99_999,
    message: "Escribe un presupuesto entre S/ 0.01 y S/ 99,999.",
  },
};
type NumericKey = keyof typeof numericFields;
const stepFields: readonly NumericKey[][] = [["length"], [], ["weight"], ["budget"]];

function numeric(draft: Draft, key: NumericKey): number | null {
  const { min, max } = numericFields[key];
  return parseOptionalDecimal(draft[key], min, max);
}

function answers(draft: Draft): MouseAnswers {
  const budget = numeric(draft, "budget");
  return {
    handLengthCm: numeric(draft, "length"),
    grip: draft.grip || null,
    hand: draft.hand || null,
    game: draft.game || null,
    prefersLight: draft.prefersLight,
    maxWeightGrams: numeric(draft, "weight"),
    shape: draft.shape || null,
    budgetCents: budget === null ? null : Math.round(budget * 100),
  };
}

const emptyCopy = {
  "no-stock": "No encontramos variantes disponibles para recomendar por ahora.",
  budget: "No encontramos mouses disponibles dentro de tu presupuesto.",
  preferences:
    "No encontramos opciones que cumplan las condiciones que elegiste con los datos actuales.",
};

const stepTitle = [
  "Mide tu mano",
  "¿Cómo agarras el mouse?",
  "¿Qué prefieres al jugar?",
  "¿Cuál es tu presupuesto?",
  "Tus resultados",
] as const;

async function fetchCatalog(signal: AbortSignal): Promise<Response> {
  const options: RequestInit = {
    signal,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  };
  const response = await fetch(MOUSE_CATALOG_ENDPOINT, options);
  if (
    response.status !== 503 ||
    response.headers.get("Retry-After") !== String(MOUSE_CATALOG_REFRESH_RETRY_SECONDS)
  ) {
    return response;
  }

  void response.body?.cancel().catch(() => {});
  signal.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, MOUSE_CATALOG_REFRESH_RETRY_SECONDS * 1000);
    function abort() {
      window.clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener("abort", abort, { once: true });
  });
  return fetch(MOUSE_CATALOG_ENDPOINT, options);
}

export function MouseRecommenderWizard() {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<NumericKey, string>>>({});
  const [snapshot, setSnapshot] = useState<MouseCatalogSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const lastStep = useRef(step);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    if (lastStep.current !== step) {
      lastStep.current = step;
      heading.current?.focus();
    }
  }, [step]);

  useEffect(() => {
    const clearRestoredPage = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      request.current?.abort();
      request.current = null;
      setDraft(initial);
      setStep(0);
      setErrors({});
      setSnapshot(null);
      setLoading(false);
      setUnavailable(false);
    };
    window.addEventListener("pageshow", clearRestoredPage);
    return () => {
      window.removeEventListener("pageshow", clearRestoredPage);
      request.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!snapshot || step !== resultStep) return;
    const expire = () => {
      if (!isFreshMouseSnapshot(snapshot.readAt)) {
        setSnapshot(null);
        setUnavailable(true);
      }
    };
    const remaining = snapshot.readAt + MOUSE_CATALOG_MAX_AGE_SECONDS * 1000 - Date.now();
    const timer = window.setTimeout(expire, Math.max(0, remaining));
    document.addEventListener("visibilitychange", expire);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [snapshot, step]);

  function update<Key extends keyof Draft>(key: Key, value: Draft[Key]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    if (Object.hasOwn(numericFields, key)) {
      setErrors((previous) => ({ ...previous, [key]: undefined }));
    }
  }

  function stopRequest() {
    request.current?.abort();
    request.current = null;
    setLoading(false);
  }

  async function loadCatalog(refresh = false) {
    if (request.current || (!refresh && snapshot && isFreshMouseSnapshot(snapshot.readAt))) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setUnavailable(false);
    setSnapshot(null);
    const timeout = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetchCatalog(controller.signal);
      if (!response.ok) throw new Error("Catalog unavailable");
      const next = (await response.json()) as MouseCatalogSnapshot;
      if (!Array.isArray(next.offers) || !isFreshMouseSnapshot(next.readAt)) {
        throw new Error("Catalog is not current");
      }
      if (request.current === controller) setSnapshot(next);
    } catch {
      if (request.current === controller) setUnavailable(true);
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  function advance() {
    const invalid = (stepFields[step] ?? []).filter(
      (key) => draft[key].trim() && numeric(draft, key) === null
    );
    if (invalid.length) {
      setErrors(Object.fromEntries(invalid.map((key) => [key, numericFields[key].message])));
      document.getElementById(numericFields[invalid[0]!].id)?.focus();
      return;
    }
    setStep(step + 1);
    if (step === resultStep - 1) void loadCatalog();
  }

  function edit(step = 0) {
    stopRequest();
    setErrors({});
    setStep(step);
  }

  function reset() {
    edit();
    setDraft(initial);
    setSnapshot(null);
    setUnavailable(false);
    heading.current?.focus();
  }

  const results =
    step === resultStep && snapshot && isFreshMouseSnapshot(snapshot.readAt)
      ? recommendMouses(snapshot.offers, answers(draft))
      : null;

  return (
    <div className={styles.wizard} data-clarity-mask="true" data-testid="mouse-recommender">
      <section className={styles.panel} aria-labelledby="mouse-step-title">
        <ol className={styles.steps} aria-label="Pasos del recomendador">
          {steps.map((label, index) => (
            <li
              key={label}
              aria-current={step === index ? "step" : undefined}
              data-complete={step > index || undefined}
            >
              {index + 1}. {label}
            </li>
          ))}
        </ol>
        <h2 id="mouse-step-title" ref={heading} tabIndex={-1}>
          {stepTitle[step]}
        </h2>

        {step === 0 && (
          <>
            <p className={styles.copy}>
              Medir tu mano es opcional y orientativo. Aún no contamos con rangos ergonómicos
              verificados para los modelos disponibles.
            </p>
            <DecimalField
              id={numericFields.length.id}
              label="Largo de la mano (opcional)"
              unit="cm"
              value={draft.length}
              error={errors.length}
              hint="Del pliegue de la muñeca a la punta del dedo medio."
              onChange={(value) => update("length", value)}
            />
            <div className={styles.mobileMeasurement}>
              <HandIllustration />
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <p className={styles.copy}>
              Elige la postura que más se parece a la tuya cuando juegas.
            </p>
            <GripChoices value={draft.grip} onChange={(value) => update("grip", value)} />
            <Choices
              label="¿Con qué mano usas el mouse?"
              name="hand"
              value={draft.hand}
              options={[
                { value: "right", label: "Derecha" },
                { value: "left", label: "Izquierda" },
                { value: "", label: "Indistinto" },
              ]}
              onChange={(value) => update("hand", value)}
            />
          </>
        )}

        {step === 2 && (
          <>
            <Choices
              label="¿Qué sueles jugar?"
              name="game"
              value={draft.game}
              options={[
                { value: "tactical", label: "FPS táctico" },
                { value: "tracking", label: "Seguimiento de objetivos" },
                { value: "mixed", label: "Uso mixto / MOBA" },
                { value: "", label: "Sin preferencia" },
              ]}
              onChange={(value) => update("game", value)}
            />
            <Choices
              label="¿Qué forma prefieres?"
              name="shape"
              value={draft.shape}
              options={[
                { value: "symmetrical", label: "Simétrica" },
                { value: "ergonomic", label: "Ergonómica" },
                { value: "", label: "Cualquier forma" },
              ]}
              onChange={(value) => update("shape", value)}
            />
            <label className={styles.check}>
              <input
                type="checkbox"
                checked={draft.prefersLight}
                onChange={(event) => update("prefersLight", event.target.checked)}
              />
              Prefiero un mouse ligero
            </label>
            <DecimalField
              id={numericFields.weight.id}
              label="Peso máximo (opcional)"
              unit="g"
              hint="Si lo indicas, solo consideraremos variantes con un máximo comprobado."
              value={draft.weight}
              error={errors.weight}
              onChange={(value) => update("weight", value)}
            />
          </>
        )}

        {step === 3 && (
          <>
            <p className={styles.copy}>
              Usaremos el precio de la variante disponible, sin incluir el envío.
            </p>
            <DecimalField
              id={numericFields.budget.id}
              label="Presupuesto máximo (opcional)"
              unit="PEN"
              hint="Déjalo vacío para comparar sin un límite de precio."
              value={draft.budget}
              error={errors.budget}
              onChange={(value) => update("budget", value)}
            />
          </>
        )}

        {step === resultStep && (
          <div className={styles.resultArea}>
            {loading && <p role="status">Consultando precios y disponibilidad…</p>}
            {unavailable && (
              <div className={styles.notice} role="status">
                <p>No pudimos comprobar el catálogo. Inténtalo de nuevo o consulta la tienda.</p>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => void loadCatalog(true)}
                >
                  Reintentar
                </button>
              </div>
            )}
            {results && results.kind !== "available" && (
              <p className={styles.notice} role="status">
                {emptyCopy[results.kind]}
              </p>
            )}
            {results?.kind === "available" && (
              <>
                <p role="status" className={styles.copy}>
                  {results.matches.length === 1
                    ? "1 opción para comparar."
                    : results.matches.length + " opciones para comparar."}{" "}
                  El ajuste depende de los datos disponibles para cada modelo.
                </p>
                <ul className={styles.results}>
                  {results.matches.map(({ offer, reasons, unknowns }) => (
                    <li key={offer.id} className={styles.result}>
                      <div className={styles.photo}>
                        <Image src={offer.image} alt="" width={128} height={128} unoptimized />
                      </div>
                      <div className={styles.offer}>
                        <p className={styles.brand}>{offer.brand}</p>
                        <h3>{offer.model}</h3>
                        <p className={styles.copy}>{offer.variant}</p>
                        <strong className={styles.price}>{formatCurrency(offer.priceCents)}</strong>
                        <p className={styles.stock}>Disponible al consultar</p>
                      </div>
                      <div className={styles.details}>
                        <ul className={styles.reasons}>
                          {reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                        <dl className={styles.specs}>
                          <div>
                            <dt>Peso</dt>
                            <dd>
                              {offer.weight
                                ? offer.weight.grams +
                                  (offer.weight.tolerance !== null
                                    ? " ± " + offer.weight.tolerance
                                    : "") +
                                  " g" +
                                  (offer.weight.status === "verified"
                                    ? " · comprobado"
                                    : " · registrado")
                                : "Sin confirmar"}
                            </dd>
                          </div>
                          <div>
                            <dt>Forma</dt>
                            <dd>
                              {offer.shape
                                ? SHAPE_LABELS[offer.shape.value] +
                                  (offer.shape.verified ? " · comprobada" : " · registrada")
                                : "Sin confirmar"}
                            </dd>
                          </div>
                          <div>
                            <dt>Dimensiones</dt>
                            <dd>
                              {offer.dimensions
                                ? offer.dimensions.label +
                                  (offer.dimensions.verified ? " · comprobadas" : " · registradas")
                                : "Sin confirmar"}
                            </dd>
                          </div>
                        </dl>
                        {offer.weight?.note && <p className={styles.hint}>{offer.weight.note}</p>}
                        {offer.fit?.guidance && <p className={styles.hint}>{offer.fit.guidance}</p>}
                        {unknowns.length > 0 && <p className={styles.hint}>{unknowns.join(" ")}</p>}
                      </div>
                      <Link
                        href={offer.href}
                        prefetch={false}
                        className={styles.primary}
                        aria-label={"Ver producto " + offer.model + ", " + offer.variant}
                      >
                        Ver producto <span aria-hidden="true">↗</span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className={styles.hint}>
                  Confirma el precio y la disponibilidad en la ficha antes de comprar.
                </p>
              </>
            )}
            <Link href="/categorias/mouses" prefetch={false} className={styles.textLink}>
              Explorar el catálogo de mouses
            </Link>
          </div>
        )}

        <div className={styles.actions}>
          {step > 0 && (
            <button type="button" className={styles.secondary} onClick={() => edit(step - 1)}>
              Atrás
            </button>
          )}
          {step > 0 && (
            <button type="button" className={styles.textButton} onClick={reset}>
              Reiniciar
            </button>
          )}
          {step < resultStep && (
            <button type="button" className={styles.primary} onClick={advance}>
              {step === resultStep - 1 ? "Ver resultados" : "Continuar"}{" "}
              <span aria-hidden="true">→</span>
            </button>
          )}
          {step === resultStep && (
            <button type="button" className={styles.primary} onClick={() => edit()}>
              Editar respuestas
            </button>
          )}
        </div>
      </section>
      <aside className={styles.aside} aria-labelledby="mouse-measurement-title">
        <h2 id="mouse-measurement-title">Cómo medir tu mano</h2>
        <HandIllustration />
        <p>
          Abre la mano sin forzarla y mide del primer pliegue de la muñeca al extremo del dedo
          medio.
        </p>
        <Link href="/guia-de-compra/mouses" prefetch={false} className={styles.textLink}>
          Ver guía de compra ↗
        </Link>
        <p className={styles.privacy}>Tus respuestas se quedan en esta pestaña.</p>
      </aside>
    </div>
  );
}
