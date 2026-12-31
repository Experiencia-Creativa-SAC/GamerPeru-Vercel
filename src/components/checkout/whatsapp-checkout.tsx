"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { reportObsoleteServerAction } from "@/components/action-version-recovery";
import Link from "@/components/app-link";
import { publicEnv } from "@/config/public-env";
import { RETURNS_PATH } from "@/content/legal/returns";
import { SHIPPING_PATH } from "@/content/legal/shipping";
import { useAnalyticsConsent } from "@/lib/analytics/consent";
import { trackBeginCheckout, trackWhatsApp } from "@/lib/analytics/ga4";
import { analyticsCheckoutItem } from "@/lib/analytics/payload";
import {
  PERU_DEPARTMENTS,
  districtSuggestions,
  provinceSuggestions,
} from "@/lib/account/peru-locations";
import {
  loadWhatsAppCheckoutContextAction,
  submitWhatsAppCheckoutAction,
} from "@/lib/checkout/actions";
import { generateSecureCheckoutAttemptId } from "@/lib/checkout/attempt-id";
import {
  AGENCIES,
  addressConfirmationKey,
  DELIVERY_NAMES,
  PAYMENT_NAMES,
  addressSearch,
  districtKey,
  googleMapsLink,
  paymentAllowed,
  paymentAmounts,
  quoteDelivery,
  type DeliveryModality,
  type WhatsAppPayment,
} from "@/lib/checkout/delivery";
import type { CheckoutContextDTO } from "@/lib/checkout/types";
import { formatCurrency as money } from "@/lib/utils/currency";
import { CheckoutItems } from "./checkout-items";
import styles from "./checkout-page-client.module.css";

const modalities = Object.keys(DELIVERY_NAMES) as DeliveryModality[];
const paymentCodes = Object.keys(PAYMENT_NAMES) as WhatsAppPayment[];
const preparingOrderLabel = "Preparando tu pedido...";
const methodNotes = {
  SCHEDULED: "Reparto en días programados. Cobertura sujeta a la dirección.",
  URGENT: "Horario y disponibilidad por coordinar.",
  PICKUP: "Punto de entrega por coordinar con Gamer Perú.",
  PROVINCES: "Dinsides traslada el pedido a la agencia. El flete se cotiza aparte.",
};

export function WhatsAppCheckout({ context: initialContext }: { context: CheckoutContextDTO }) {
  const [context, setContext] = useState(initialContext);
  const config = context.whatsapp;
  const [modality, setModality] = useState<DeliveryModality | "">("");
  const [payment, setPayment] = useState<WhatsAppPayment | "">("");
  const [name, setName] = useState(config?.contact?.name ?? "");
  const [phone, setPhone] = useState(config?.contact?.phone ?? "");
  const [email, setEmail] = useState(context.auth.email ?? "");
  const saved = context.auth.status === "AUTHENTICATED" ? context.auth.addresses : [];
  const [savedId, setSavedId] = useState(
    (saved.find((address) => address.isDefault) ?? saved[0])?.id ?? ""
  );
  const [zone, setZone] = useState("");
  const [street, setStreet] = useState("");
  const [number, setNumber] = useState("");
  const [apartment, setApartment] = useState("");
  const [reference, setReference] = useState("");
  const [destination, setDestination] = useState<{
    department: string;
    province: string;
    district: string;
    agency: string;
  }>({
    department: "",
    province: "",
    district: "",
    agency: AGENCIES[3],
  });
  const [verification, setVerification] = useState<{ key: string; confirmed: boolean } | null>(
    null
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [placed, setPlaced] = useState<{ orderNumber: string; href?: string } | null>(null);
  const inFlight = useRef(false);
  const attempt = useRef<string | null>(null);

  const local = modality === "SCHEDULED" || modality === "URGENT";
  const policy = modality ? config?.policies[modality] : null;
  const savedAddress = saved.find((address) => address.id === savedId);
  const rates =
    policy?.rates
      .filter((rate) => rate.available)
      .sort((a, b) => a.district.localeCompare(b.district, "es")) ?? [];
  const applicableRates = savedAddress
    ? rates.filter((rate) =>
        [rate.district, rate.parentDistrict].some(
          (district) =>
            district &&
            districtKey(rate.province, district) ===
              districtKey(savedAddress.province, savedAddress.district)
        )
      )
    : rates;
  const selectedRate = applicableRates.find(
    (rate) => districtKey(rate.province, rate.district) === zone
  );
  const inlineAddress =
    local && selectedRate && street.trim() && number.trim()
      ? {
          recipientName: name.trim(),
          phone: phone.trim(),
          streetAddress: `${street.trim()} ${number.trim()}`,
          apartmentSuite: apartment.trim() || null,
          referenceNotes: reference.trim() || null,
          department: selectedRate.province === "Callao" ? "Callao" : "Lima",
          province: selectedRate.province,
          district: selectedRate.district,
          postalCode: null,
        }
      : null;
  const address = local ? (savedAddress ?? inlineAddress) : null;
  const query = address ? addressSearch(address) : "";
  const addressKey = JSON.stringify([
    modality,
    savedId,
    zone,
    address?.streetAddress,
    address?.apartmentSuite,
    address?.referenceNotes,
    query,
  ]);
  const checkedAddress = Boolean(
    query && verification?.key === addressKey && verification.confirmed
  );
  const quote =
    modality && policy
      ? quoteDelivery(
          modality,
          policy,
          local ? (selectedRate ? (address ?? selectedRate) : null) : null,
          config?.cartWeightGrams ?? null,
          new Date(context.whatsapp?.serverNow ?? 0),
          selectedRate?.district
        )
      : null;
  const methods =
    modality && quote
      ? paymentCodes.filter(
          (code) =>
            context.paymentMethods.some((method) => method.code === code) &&
            paymentAllowed(modality, code, quote.shippingCents, policy?.cashOnDeliveryEnabled)
        )
      : [];
  const selectedPayment = payment && methods.includes(payment) ? payment : "";
  const subtotal = context.cart?.subtotalCents ?? 0;
  const amounts =
    selectedPayment && quote
      ? paymentAmounts(subtotal, quote.shippingCents, selectedPayment, quote.agencyTransferCents)
      : null;
  const embedKey = publicEnv.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY;
  const analyticsConsent = useAnalyticsConsent();

  useEffect(() => {
    if (analyticsConsent !== "granted" || placed || !config || !context.cart) return;
    trackBeginCheckout(
      context.cart.items.flatMap((line) => {
        const item = analyticsCheckoutItem(line);
        return item ? [item] : [];
      })
    );
  }, [analyticsConsent, config, context.cart, placed]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || placed) return;
    setError("");
    if (
      !modality ||
      !quote ||
      !selectedPayment ||
      !amounts ||
      (local && (!address || !selectedRate || !checkedAddress))
    ) {
      setError(
        "Elige una entrega, confirma la ubicación cuando corresponda y selecciona un método de pago."
      );
      return;
    }
    inFlight.current = true;
    setPending(true);
    try {
      attempt.current ??= generateSecureCheckoutAttemptId();
      const result = await submitWhatsAppCheckoutAction({
        checkoutAttemptId: attempt.current,
        contactName: name,
        contactPhone: phone,
        customerEmail: email.trim(),
        modality,
        paymentMethodCode: selectedPayment,
        deliveryAddress:
          savedAddress && local
            ? { mode: "SAVED_ADDRESS", addressId: savedId }
            : inlineAddress
              ? { mode: "INLINE", address: inlineAddress }
              : null,
        confirmedAddress: local && address ? addressConfirmationKey(address) : null,
        rateDistrict: local ? selectedRate?.district : null,
        provinceDestination: modality === "PROVINCES" ? destination : null,
        reviewedSubtotalCents: subtotal,
        reviewedShippingCents: quote.shippingCents,
        reviewedTotalCents: amounts.knownTotal,
        reviewedAgencyTransferCents: quote.agencyTransferCents,
        reviewedDeliveryDate: quote.estimatedDate,
      });
      if (result.success) {
        setPlaced({ orderNumber: result.orderNumber, href: result.whatsappHref });
        if (result.whatsappHref) {
          trackWhatsApp("checkout");
          window.location.assign(result.whatsappHref);
        }
        return;
      }
      if (
        [
          "CHECKOUT_REVIEW_CHANGED",
          "SHIPPING_METHOD_UNAVAILABLE",
          "PAYMENT_METHOD_UNAVAILABLE",
        ].includes(result.code)
      ) {
        setContext(await loadWhatsAppCheckoutContextAction());
      }
      setError(result.error);
    } catch (error) {
      if (reportObsoleteServerAction(error)) return;
      setError("No pudimos comprobar la solicitud. Revisa si quedó registrada antes de repetirla.");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  if (placed)
    return (
      <section className={styles.sectionCard}>
        <h1>Solicitud {placed.orderNumber}</h1>
        <p>
          {selectedPayment === "CASH_ON_DELIVERY"
            ? "Coordina por WhatsApp el adelanto completo del delivery. Confirmaremos el pedido y asignaremos los productos si hay stock al verificarlo."
            : selectedPayment === "PAY_ON_PICKUP"
              ? "Coordina por WhatsApp la disponibilidad, el punto y el horario antes de ir a pagar y recoger."
              : "Coordina por WhatsApp y consulta las instrucciones en tu solicitud. Confirmaremos el pedido si hay stock al verificar el pago completo."}
        </p>
        {placed.href && (
          <a href={placed.href} rel="noreferrer" data-analytics-whatsapp="checkout">
            Continuar en WhatsApp
          </a>
        )}
        <Link href={`/checkout/confirmacion/${placed.orderNumber}`}>Ver mi solicitud</Link>
      </section>
    );

  if (!context.cart?.items.length)
    return (
      <section className={styles.emptyStateCard}>
        <h1>Tu carrito está vacío</h1>
        <Link href="/productos">Explorar el catálogo</Link>
      </section>
    );

  return (
    <div className={styles.pageWrapper}>
      <header className={styles.pageHeader}>
        <Link href="/carrito" className={styles.backLink}>
          Volver al carrito
        </Link>
        <h1 className={styles.pageTitle}>Finalizar compra</h1>
        {context.auth.status === "GUEST" && (
          <p className={styles.pageSubtitle}>
            ¿Ya tienes una cuenta? <Link href="/auth/login?next=%2Fcheckout">Inicia sesión</Link>
          </p>
        )}
      </header>
      <form className={styles.checkoutGrid} onSubmit={submit}>
        <div className={styles.formColumn}>
          <Section title="Tus productos">
            <CheckoutItems items={context.cart.items} />
          </Section>
          <Section title="Datos de contacto">
            <Field label="Nombre y apellido">
              <input
                required
                minLength={3}
                maxLength={150}
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={styles.input}
              />
            </Field>
            <Field label="Celular o WhatsApp">
              <input
                type="tel"
                required
                maxLength={13}
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={styles.input}
              />
            </Field>
            <Field label="Correo electrónico (opcional)">
              <input
                type="email"
                maxLength={255}
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={styles.input}
              />
            </Field>
          </Section>
          <Section title="Método de entrega">
            <div className={styles.optionsList}>
              {modalities
                .filter((m) => config?.policies[m])
                .map((m) => (
                  <label
                    key={m}
                    className={`${styles.optionCard} ${modality === m ? styles.optionCardSelected : ""}`}
                  >
                    <input
                      type="radio"
                      name="modality"
                      value={m}
                      checked={modality === m}
                      required
                      onChange={() => {
                        setModality(m);
                        setZone("");
                        setVerification(null);
                        setPayment("");
                      }}
                      className={styles.radioInput}
                    />
                    <span className={styles.optionContent}>
                      <strong>{DELIVERY_NAMES[m]}</strong>
                      <span className={styles.optionDescription}>{methodNotes[m]}</span>
                    </span>
                  </label>
                ))}
            </div>
            <p className={styles.helpText}>
              <a href={SHIPPING_PATH} style={{ textDecoration: "underline" }}>
                Política de envíos
              </a>
              {" · "}
              <a href={RETURNS_PATH} style={{ textDecoration: "underline" }}>
                Cambios y devoluciones
              </a>
            </p>
          </Section>
          {local && (
            <Section title="Dirección y ubicación">
              {saved.length > 0 && (
                <Field label="Dirección guardada">
                  <select
                    value={savedId}
                    className={styles.input}
                    onChange={(e) => {
                      setSavedId(e.target.value);
                      setZone("");
                      setVerification(null);
                    }}
                  >
                    <option value="">Introducir otra dirección</option>
                    {saved.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.streetAddress} · {item.district}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Distrito o sector del tarifario">
                <select
                  value={zone}
                  required
                  className={styles.input}
                  onChange={(e) => setZone(e.target.value)}
                >
                  <option value="">Seleccionar</option>
                  {applicableRates.map((rate) => (
                    <option
                      key={districtKey(rate.province, rate.district)}
                      value={districtKey(rate.province, rate.district)}
                    >
                      {rate.district} · {rate.province}
                    </option>
                  ))}
                </select>
              </Field>
              {applicableRates.length === 0 && (
                <p className={styles.helpText}>
                  Esta dirección no tiene cobertura tarifada. Puedes elegir otra dirección o
                  modalidad.
                </p>
              )}
              {!savedAddress && (
                <>
                  <Field label="Calle, avenida o jirón">
                    <input
                      required
                      maxLength={220}
                      autoComplete="address-line1"
                      className={styles.input}
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                    />
                  </Field>
                  <Field label="Número">
                    <input
                      required
                      maxLength={30}
                      className={styles.input}
                      value={number}
                      onChange={(e) => setNumber(e.target.value)}
                    />
                  </Field>
                  <Field label="Departamento, interior o piso (opcional)">
                    <input
                      maxLength={100}
                      autoComplete="address-line2"
                      className={styles.input}
                      value={apartment}
                      onChange={(e) => setApartment(e.target.value)}
                    />
                  </Field>
                  <Field label="Referencia de entrega">
                    <input
                      required
                      maxLength={300}
                      className={styles.input}
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                    />
                  </Field>
                </>
              )}
              <p className={styles.helpText}>
                Entrega a puerta calle. En zonas restringidas se coordina un punto de encuentro o se
                consulta disponibilidad.
              </p>
              {query && selectedRate && (
                <>
                  <button
                    type="button"
                    className={styles.continueShoppingButton}
                    aria-expanded={verification?.key === addressKey}
                    onClick={() => setVerification({ key: addressKey, confirmed: false })}
                  >
                    Revisar ubicación
                  </button>
                  {verification?.key === addressKey && (
                    <>
                      <iframe
                        title="Mapa de la dirección de entrega"
                        className={styles.deliveryMap}
                        loading="lazy"
                        referrerPolicy="strict-origin-when-cross-origin"
                        sandbox="allow-same-origin allow-scripts"
                        src={
                          embedKey
                            ? `https://www.google.com/maps/embed/v1/place?key=${encodeURIComponent(embedKey)}&q=${encodeURIComponent(query)}`
                            : `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed`
                        }
                      />
                      <p className={styles.helpText}>
                        Si el mapa no carga o no ubica tu dirección, puedes revisar los datos y
                        confirmarlos manualmente o{" "}
                        <a href={googleMapsLink(query)} target="_blank" rel="noreferrer">
                          consultar Google Maps en otra pestaña
                        </a>
                        .
                      </p>
                      <label>
                        <input
                          type="checkbox"
                          checked={checkedAddress}
                          onChange={(e) =>
                            setVerification({ key: addressKey, confirmed: e.target.checked })
                          }
                        />{" "}
                        Confirmo que la dirección indicada corresponde a mi entrega.
                      </label>
                    </>
                  )}
                </>
              )}
            </Section>
          )}
          {modality === "PROVINCES" && (
            <Section title="Destino y agencia">
              <Field label="Departamento">
                <select
                  required
                  className={styles.input}
                  value={destination.department}
                  onChange={(e) =>
                    setDestination({
                      ...destination,
                      department: e.target.value,
                      province: "",
                      district: "",
                    })
                  }
                >
                  <option value="">Seleccionar</option>
                  {PERU_DEPARTMENTS.map((dept) => (
                    <option key={dept}>{dept}</option>
                  ))}
                </select>
              </Field>
              <Field label="Provincia">
                <input
                  required
                  maxLength={100}
                  list="gp-order-provinces"
                  value={destination.province}
                  className={styles.input}
                  onChange={(e) =>
                    setDestination({ ...destination, province: e.target.value, district: "" })
                  }
                />
              </Field>
              <datalist id="gp-order-provinces">
                {provinceSuggestions(destination.department).map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
              <Field label="Distrito">
                <input
                  required
                  maxLength={100}
                  list="gp-order-districts"
                  value={destination.district}
                  className={styles.input}
                  onChange={(e) => setDestination({ ...destination, district: e.target.value })}
                />
              </Field>
              <datalist id="gp-order-districts">
                {districtSuggestions(destination.department, destination.province).map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
              <Field label="Agencia de preferencia">
                <select
                  className={styles.input}
                  value={destination.agency}
                  onChange={(e) => setDestination({ ...destination, agency: e.target.value })}
                >
                  {AGENCIES.map((agency) => (
                    <option key={agency}>{agency}</option>
                  ))}
                </select>
              </Field>
              <p className={styles.helpText}>
                Si la agencia requiere DNI u otros datos, te los solicitaremos durante la
                coordinación.
              </p>
            </Section>
          )}
          <Section title="Método de pago">
            {methods.length ? (
              <div className={styles.optionsList}>
                {methods.map((code) => (
                  <label
                    key={code}
                    className={`${styles.optionCard} ${selectedPayment === code ? styles.optionCardSelected : ""}`}
                  >
                    <input
                      type="radio"
                      name="payment"
                      value={code}
                      required
                      checked={selectedPayment === code}
                      onChange={() => setPayment(code)}
                      className={styles.radioInput}
                    />
                    {PAYMENT_NAMES[code]}
                  </label>
                ))}
              </div>
            ) : (
              <p className={styles.helpText}>
                Completa la entrega para ver los métodos disponibles.
              </p>
            )}
          </Section>
        </div>
        <aside className={styles.summaryColumn}>
          <section className={styles.stickySummary} aria-labelledby="gp-summary-title">
            <h2 id="gp-summary-title" className={styles.summaryHeading}>
              Resumen del pedido
            </h2>
            <dl className={styles.pricingRows} aria-live="polite">
              <Summary label="Subtotal de productos" value={money(subtotal)} />
              <Summary
                label={modality === "PROVINCES" ? "Flete a provincias" : "Entrega"}
                value={
                  quote
                    ? quote.shippingCents === null
                      ? "Por cotizar"
                      : money(quote.shippingCents)
                    : "Por seleccionar"
                }
              />
              {quote && modality === "PROVINCES" && (
                <Summary
                  label="Traslado hasta la agencia"
                  value={money(quote.agencyTransferCents)}
                />
              )}
              {quote?.estimatedDate && (
                <Summary
                  label="Reparto estimado"
                  value={new Intl.DateTimeFormat("es-PE", {
                    dateStyle: "full",
                    timeZone: "UTC",
                  }).format(new Date(quote.estimatedDate))}
                />
              )}
              {quote?.conditions && <Summary label="Condiciones" value={quote.conditions} />}
              {amounts && (
                <>
                  <Summary
                    label={
                      selectedPayment === "CASH_ON_DELIVERY"
                        ? "Delivery a pagar por adelantado"
                        : "Adelanto requerido"
                    }
                    value={money(amounts.advance)}
                  />
                  <Summary
                    label={
                      selectedPayment === "CASH_ON_DELIVERY"
                        ? "Solo productos a pagar a Dinsides al recibir"
                        : "Saldo pendiente"
                    }
                    value={money(amounts.balance)}
                  />
                </>
              )}
              <Summary
                label="Total"
                value={
                  quote
                    ? `${money(subtotal + (quote.shippingCents ?? quote.agencyTransferCents))}${quote.shippingCents === null ? " + flete por cotizar" : ""}`
                    : money(subtotal)
                }
              />
            </dl>
            {error && (
              <p role="alert" className={styles.errorAlert}>
                {error}
              </p>
            )}
            <button
              className={styles.submitButton}
              type="submit"
              disabled={pending}
              aria-busy={pending}
            >
              {pending ? preparingOrderLabel : "Finalizar pedido por WhatsApp"}
            </button>
            <p role="status" className={styles.visuallyHidden}>
              {pending ? preparingOrderLabel : ""}
            </p>
            <p className={styles.helpText}>
              {selectedPayment === "CASH_ON_DELIVERY"
                ? "Adelanta a Gamer Perú el delivery completo. Si hay stock al verificarlo, confirmaremos el pedido. A Dinsides le pagas solo los productos al recibirlos."
                : selectedPayment === "PAY_ON_PICKUP"
                  ? "Coordina por WhatsApp. Confirma la disponibilidad antes de acudir al recojo y pagar."
                  : "La solicitud queda pendiente. Si hay stock al verificar el pago completo, confirmaremos el pedido y asignaremos los productos."}
            </p>
          </section>
        </aside>
      </form>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${styles.sectionCard} ${styles.formGrid}`}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className={styles.formGroup}>
      <span className={styles.label}>{label}</span>
      {children}
    </label>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.priceRow}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
