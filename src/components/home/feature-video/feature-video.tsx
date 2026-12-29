"use client";

import React, { useEffect, useRef, useState } from "react";
import { m, type Variants } from "framer-motion";
import { Pause, Play } from "lucide-react";
import { DomeLink, Icon, usePrefersReducedMotion } from "@/components/ui";
import { useAutoplayAllowed, type HomeVideoSource } from "../home-video";
import styles from "./feature-video.module.css";

const YOUTUBE_ORIGIN = "https://www.youtube-nocookie.com";
const YOUTUBE_READY_POLL_MS = 250;
const YOUTUBE_READY_TIMEOUT_MS = 10_000;

/** Chromeless background playback, with the JS API on for the play control. */
export function buildFeatureEmbedSrc(videoId: string): string {
  const params = new URLSearchParams({
    autoplay: "1",
    mute: "1",
    loop: "1",
    playlist: videoId,
    controls: "0",
    playsinline: "1",
    rel: "0",
    modestbranding: "1",
    disablekb: "1",
    iv_load_policy: "3",
    fs: "0",
    enablejsapi: "1",
  });
  return `${YOUTUBE_ORIGIN}/embed/${videoId}?${params.toString()}`;
}

const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as const;

// The block rises into place the first time it is scrolled into view.
const SECTION_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 50 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.7, ease: EASE_OUT_EXPO, staggerChildren: 0.12, delayChildren: 0.15 },
  },
};

const OVERLAY_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE_OUT_EXPO } },
};

export interface FeatureVideoProps {
  video: HomeVideoSource;
  eyebrow: string;
  /** Rendered as outlined display type. */
  title: string;
  subtitle: string;
  cta: { label: string; href: string };
}

/**
 * Full-bleed product film with an outlined headline over the bottom-left
 * corner and its own play control.
 */
export function FeatureVideo({ video, eyebrow, title, subtitle, cta }: FeatureVideoProps) {
  const autoStart = usePrefersReducedMotion() === false;
  const autoplayAllowed = useAutoplayAllowed();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const fileRef = useRef<HTMLVideoElement>(null);
  // Until the visitor uses the control, playback follows the motion preference. It is unknown on
  // the server and during hydration, so the embed is never part of the server HTML and
  // reduced-motion visitors get a still stage until they start it themselves.
  const [choice, setChoice] = useState<{ mounted: boolean; playing: boolean } | null>(null);
  const [frameLoads, setFrameLoads] = useState(0);
  const isMounted = choice?.mounted ?? autoStart;
  const isPlaying =
    choice?.playing ?? (video.kind === "upload" ? autoStart && autoplayAllowed : autoStart);

  // The file follows the state instead of the autoplay attribute, which only applies on load.
  useEffect(() => {
    const file = fileRef.current;
    if (video.kind !== "upload" || !file) return;
    if (isPlaying) {
      Promise.resolve(file.play()).catch(() => setChoice({ mounted: true, playing: false }));
    } else {
      file.pause();
    }
  }, [isPlaying, video.kind]);

  useEffect(() => {
    const frame = frameRef.current;
    if (video.kind !== "youtube" || !choice || !frame) return;

    const playerId = "home-feature-video";
    const send = (message: object) => {
      frame.contentWindow?.postMessage(JSON.stringify(message), YOUTUBE_ORIGIN);
    };
    const applyChoice = () => {
      send({ event: "command", func: choice.playing ? "playVideo" : "pauseVideo", args: [] });
    };
    const askForReady = () => send({ event: "listening", id: playerId });
    const stopWaiting = () => {
      window.clearInterval(poll);
      window.clearTimeout(timeout);
      window.removeEventListener("message", onMessage);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_ORIGIN || event.source !== frame.contentWindow) return;
      if (typeof event.data !== "string") return;

      try {
        const reply = JSON.parse(event.data);
        if (reply?.id !== playerId || reply.event !== "onReady") return;
      } catch {
        return;
      }

      applyChoice();
      stopWaiting();
    };

    // The embedded player can discard a command sent before it is ready. Reapply the latest
    // explicit choice on readiness, with a bounded wait for blocked or unreachable players.
    window.addEventListener("message", onMessage);
    const poll = window.setInterval(askForReady, YOUTUBE_READY_POLL_MS);
    const timeout = window.setTimeout(stopWaiting, YOUTUBE_READY_TIMEOUT_MS);
    applyChoice();
    askForReady();
    return stopWaiting;
  }, [choice, frameLoads, video]);

  const togglePlayback = () => {
    if (!isMounted) {
      setChoice({ mounted: true, playing: true });
      return;
    }
    setChoice({ mounted: true, playing: !isPlaying });
  };

  return (
    <m.section
      className={styles.section}
      aria-label={title}
      variants={SECTION_VARIANTS}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.2 }}
      data-testid="feature-video"
    >
      <div className={styles.stage}>
        <div className={styles.videoFrame} aria-hidden="true">
          {video.kind === "upload" && (
            <video
              ref={fileRef}
              className={styles.videoFile}
              src={video.src ?? undefined}
              poster={video.posterSrc ?? undefined}
              muted
              loop
              playsInline
              preload="metadata"
              tabIndex={-1}
              data-testid="feature-video-file"
            />
          )}
          {video.kind === "youtube" && isMounted && (
            <iframe
              ref={frameRef}
              className={styles.video}
              src={buildFeatureEmbedSrc(video.videoId)}
              title={title}
              allow="autoplay; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
              tabIndex={-1}
              onLoad={() => {
                if (choice) setFrameLoads((loads) => loads + 1);
              }}
              data-testid="feature-video-frame"
            />
          )}
        </div>
        <div className={styles.scrim} aria-hidden="true" />

        <m.div className={styles.overlay} variants={OVERLAY_VARIANTS}>
          <p className={styles.eyebrow}>{eyebrow}</p>
          <h2 className={styles.title}>{title}</h2>
          <p className={styles.subtitle}>{subtitle}</p>
          <DomeLink href={cta.href} tone="light" className={styles.cta}>
            {cta.label}
          </DomeLink>
        </m.div>

        <m.button
          type="button"
          className={styles.playToggle}
          onClick={togglePlayback}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: "spring", stiffness: 420, damping: 24 }}
          aria-label={isPlaying ? "Pausar el video" : "Reproducir el video"}
          aria-pressed={isPlaying}
          data-testid="feature-video-toggle"
        >
          <Icon icon={isPlaying ? Pause : Play} size="sm" aria-hidden="true" />
        </m.button>
      </div>
    </m.section>
  );
}
