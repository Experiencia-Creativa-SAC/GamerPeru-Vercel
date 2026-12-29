import type { Metadata } from "next";
import Link from "@/components/app-link";
import { MouseRecommenderWizard } from "@/components/mouse-recommender/wizard";
import styles from "@/components/mouse-recommender/mouse-recommender.module.css";
import { APP_CONFIG } from "@/config/app";
import { serializeJsonLd } from "@/lib/catalog/pdp-seo";
import { MOUSE_RECOMMENDER_PATH } from "@/lib/mouse-recommender/model";

const origin = "https://" + APP_CONFIG.canonicalHost;
const canonical = origin + MOUSE_RECOMMENDER_PATH;
const title = "Recomendador de mouses gaming en Perú | GamerPerú";
const description =
  "Compara mouses gaming de GamerPerú por peso, forma, presupuesto y disponibilidad. Aprende a medir tu mano y elige qué modelos revisar.";

export const revalidate = 3600;

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical },
  openGraph: { title, description, url: canonical, locale: "es_PE", type: "website" },
};

export default function MouseRecommenderPage() {
  return (
    <main id="main-content" className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Inicio", item: origin + "/" },
              { "@type": "ListItem", position: 2, name: "Recomendador de mouses", item: canonical },
            ],
          }),
        }}
      />
      <nav aria-label="Ruta de navegación" className={styles.crumb}>
        <Link href="/" prefetch={false}>
          Inicio
        </Link>
        <span aria-hidden="true">›</span>
        <span>Herramientas</span>
        <span aria-hidden="true">›</span>
        <span aria-current="page">Recomendador de mouses</span>
      </nav>
      <header className={styles.hero}>
        <h1>Encuentra tu próximo mouse gaming</h1>
        <p>
          Compara modelos disponibles en GamerPerú según tu forma de jugar, tus preferencias y tu
          presupuesto.
        </p>
      </header>
      <MouseRecommenderWizard />
      <section className={styles.method} aria-labelledby="mouse-method">
        <h2 id="mouse-method">Cómo elegimos las opciones</h2>
        <p>
          Revisamos el precio y el stock de cada variante. Las especificaciones comprobadas ayudan a
          ordenar las opciones. Si falta evidencia sobre el ajuste a tu mano o tu agarre, lo verás
          indicado en el resultado.
        </p>
        <nav aria-label="Más información">
          <Link href="/guia-de-compra/mouses" prefetch={false}>
            Guía de compra de mouses
          </Link>
          <Link href="/categorias/mouses" prefetch={false}>
            Catálogo de mouses gaming
          </Link>
        </nav>
      </section>
      <noscript>
        <p className={styles.copy}>Activa JavaScript para completar el asistente.</p>
      </noscript>
    </main>
  );
}
