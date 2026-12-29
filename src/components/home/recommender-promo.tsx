import Image from "next/image";
import { ArrowRight } from "lucide-react";
import Link from "@/components/app-link";
import { GRIP_PHOTOS } from "@/components/mouse-recommender/grip-photos";
import type { NavLink } from "@/components/navigation/types";
import { Container } from "@/components/ui";
import styles from "./recommender-promo.module.css";

export function RecommenderPromo({ link }: { link: NavLink }) {
  return (
    <Container>
      <section className={styles.promo} aria-labelledby="home-recommender">
        <div className={styles.copy}>
          <h2 id="home-recommender">{link.label}</h2>
          {link.description && <p>{link.description}</p>}
          <Link href={link.href} className={styles.cta} prefetch={false}>
            Usar el recomendador <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
        <div className={styles.photos} aria-hidden="true">
          {Object.values(GRIP_PHOTOS).map((src) => (
            <Image key={src} src={src} alt="" width={320} height={180} unoptimized />
          ))}
        </div>
      </section>
    </Container>
  );
}
