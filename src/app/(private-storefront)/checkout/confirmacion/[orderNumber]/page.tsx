import type { Metadata } from "next";
import React from "react";
import Link from "@/components/app-link";
import { AlertCircle } from "lucide-react";
import { Container, Icon } from "@/components/ui";
import { loadCheckoutConfirmation } from "@/lib/checkout/service";
import { loadAuthorizedPaymentInstructions } from "@/lib/payments/reader";
import { CheckoutConfirmationView } from "@/components/checkout";
import { ManualPaymentCard } from "@/components/checkout/manual-payment-card";
import { DELIVERY_NAMES, PAYMENT_NAMES } from "@/lib/checkout/delivery";
import { formatCurrency } from "@/lib/utils/currency";
import styles from "@/components/checkout/checkout-page-client.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Confirmación de Pedido | Gamer Perú",
  description: "Revisa el estado de tu pedido registrado en Gamer Perú.",
  robots: {
    index: false,
    follow: false,
  },
};

interface ConfirmationPageProps {
  params: Promise<{ orderNumber: string }>;
}

export default async function CheckoutConfirmationPage({
  params,
}: ConfirmationPageProps): Promise<React.JSX.Element> {
  const { orderNumber } = await params;
  const result = await loadCheckoutConfirmation(orderNumber);

  if (!result.success) {
    return (
      <Container size="default">
        <div
          style={{
            textAlign: "center",
            padding: "80px 24px",
            backgroundColor: "var(--color-surface-secondary)",
            border: "1px solid var(--color-border-primary)",
            borderRadius: "var(--radius-lg)",
            margin: "40px auto",
            maxWidth: "600px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "16px",
          }}
          data-testid="confirmation-unauthorized-view"
        >
          <Icon icon={AlertCircle} size="xl" style={{ color: "#ff4d4f" }} aria-hidden="true" />
          <h1
            style={{
              fontFamily: "var(--font-heading)",
              fontSize: "24px",
              fontWeight: 800,
              color: "var(--color-text-primary)",
              margin: 0,
            }}
          >
            Pedido no disponible
          </h1>
          <p
            style={{
              fontFamily: "var(--font-body)",
              fontSize: "14px",
              color: "var(--color-text-secondary)",
              margin: 0,
            }}
          >
            El pedido solicitado no se encuentra disponible para su visualización.
          </p>
          <Link
            href="/categorias/mouses"
            style={{
              marginTop: "16px",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "10px 24px",
              backgroundColor: "var(--color-brand-primary, #ff003b)",
              color: "#ffffff",
              fontFamily: "var(--font-heading)",
              fontSize: "14px",
              fontWeight: 700,
              borderRadius: "var(--radius-md)",
              textDecoration: "none",
            }}
          >
            Ir al catálogo
          </Link>
          <Link href="/checkout/recuperar">Recuperar acceso a mi pedido</Link>
        </div>
      </Container>
    );
  }

  const confirmation = result.confirmation;
  const whatsapp = confirmation.whatsappDetails;
  if (whatsapp) {
    const cashOnDelivery = whatsapp.payment === "CASH_ON_DELIVERY";
    const prepaid = !cashOnDelivery && whatsapp.payment !== "PAY_ON_PICKUP";
    const verifiedPrepayment = prepaid && confirmation.paymentStatus === "PAID";
    const payment =
      prepaid && confirmation.status === "PENDING"
        ? await loadAuthorizedPaymentInstructions(orderNumber)
        : null;
    return (
      <Container size="default">
        <section className={styles.sectionCard}>
          <h1>
            {whatsapp.advanceVerifiedAt ||
            confirmation.status === "CONFIRMED" ||
            confirmation.status === "PROCESSING" ||
            confirmation.status === "FULFILLED"
              ? "Pedido"
              : "Solicitud"}{" "}
            {confirmation.orderNumber}
          </h1>
          {confirmation.status === "PENDING" && (
            <p>
              {cashOnDelivery
                ? "Coordina por WhatsApp el adelanto completo del delivery. Confirmaremos el pedido y asignaremos los productos si hay stock al verificarlo."
                : prepaid
                  ? "Coordina la entrega por WhatsApp y consulta aquí las instrucciones de pago. Confirmaremos el pedido si hay stock al verificar el pago completo."
                  : "Pagarás al recoger. Confirma la disponibilidad, el punto y el horario por WhatsApp antes de acudir."}
            </p>
          )}
          {confirmation.status === "CONFIRMED" && whatsapp.advanceVerifiedAt && (
            <p>
              Verificamos el pago completo del delivery y asignamos tus productos. Pagarás solo los
              productos a Dinsides al recibirlos.
            </p>
          )}
          {confirmation.status === "EXPIRED" && <p>Esta solicitud ha vencido.</p>}
          {confirmation.status === "CANCELLED" && <p>Esta solicitud fue cancelada.</p>}
          <dl className={styles.pricingRows}>
            <div className={styles.priceRow}>
              <dt>Entrega</dt>
              <dd>{DELIVERY_NAMES[whatsapp.modality]}</dd>
            </div>
            <div className={styles.priceRow}>
              <dt>Pago</dt>
              <dd>{PAYMENT_NAMES[whatsapp.payment]}</dd>
            </div>
            <div className={styles.priceRow}>
              <dt>
                {cashOnDelivery
                  ? "Delivery a pagar por adelantado"
                  : verifiedPrepayment
                    ? "Importe del pago"
                    : "Adelanto requerido"}
              </dt>
              <dd>{formatCurrency(whatsapp.advanceCents)}</dd>
            </div>
            <div className={styles.priceRow}>
              <dt>
                {cashOnDelivery
                  ? "Adelanto del delivery verificado"
                  : verifiedPrepayment
                    ? "Estado del pago"
                    : "Adelanto registrado"}
              </dt>
              <dd>
                {cashOnDelivery && !whatsapp.advanceVerifiedAt
                  ? "Pendiente de verificación"
                  : verifiedPrepayment
                    ? "Verificado"
                    : formatCurrency(whatsapp.advanceReceivedCents)}
              </dd>
            </div>
            {cashOnDelivery && (
              <>
                <div className={styles.priceRow}>
                  <dt>Subtotal de productos</dt>
                  <dd>{formatCurrency(confirmation.subtotalCents)}</dd>
                </div>
                <div className={styles.priceRow}>
                  <dt>Solo productos a pagar a Dinsides al recibir</dt>
                  <dd>{formatCurrency(whatsapp.balanceCents)}</dd>
                </div>
              </>
            )}
            <div className={styles.priceRow}>
              <dt>Total</dt>
              <dd>
                {formatCurrency(confirmation.totalCents)}
                {whatsapp.shippingCents === null ? " + transporte por cotizar" : ""}
              </dd>
            </div>
          </dl>
          {confirmation.whatsappHref && (
            <a
              className={styles.continueShoppingButton}
              href={confirmation.whatsappHref}
              target="_blank"
              rel="noreferrer"
            >
              Continuar en WhatsApp
            </a>
          )}
          {payment?.success && payment.instructions.accountIdentifier && (
            <details>
              <summary>Ya coordiné por WhatsApp y quiero enviar mi comprobante</summary>
              <p>
                Registra el importe acordado para esta solicitud. El comprobante queda sujeto a
                verificación.
              </p>
              <ManualPaymentCard instructions={payment.instructions} />
            </details>
          )}
          {confirmation.status !== "PENDING" && <Link href="/productos">Volver al catálogo</Link>}
        </section>
      </Container>
    );
  }

  const instructionsResult = await loadAuthorizedPaymentInstructions(orderNumber);

  return (
    <Container size="default">
      <CheckoutConfirmationView
        confirmation={result.confirmation}
        paymentInstructions={instructionsResult.success ? instructionsResult.instructions : null}
      />
    </Container>
  );
}
