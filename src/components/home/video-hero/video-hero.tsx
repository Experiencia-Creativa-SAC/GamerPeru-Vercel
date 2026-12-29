"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import Image, { type StaticImageData } from "next/image";
import {
  m,
  useMotionValueEvent,
  useScroll,
  useTransform,
  type PanInfo,
  type Variants,
} from "framer-motion";
import { ChevronDown } from "lucide-react";
import { Icon, useCanHover, usePrefersReducedMotion } from "@/components/ui";
import { useAutoplayAllowed, type HomeVideoSource } from "../home-video";
import styles from "./video-hero.module.css";
import { TwitchLive } from "./twitch-live";
import type { HomeSectionContentMap } from "@/lib/home/section-schemas";

const YOUTUBE_ORIGIN = "https://www.youtube-nocookie.com";
const HERO_PLAYER_ID = "home-hero";
const HERO_POSTER_TIME = 1;

/** Background playback: muted, looping, chromeless, and privacy-enhanced host. */
export function buildHeroEmbedSrc(videoId: string, observePlayback = false): string {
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
  });
  if (observePlayback) params.set("enablejsapi", "1");
  return `${YOUTUBE_ORIGIN}/embed/${videoId}?${params.toString()}`;
}

function HeroYouTubeFrame({ videoId, hasPoster }: { videoId: string; hasPoster: boolean }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [hasPicture, setHasPicture] = useState(false);

  useEffect(() => {
    const frame = frameRef.current;
    if (!hasPoster || !frame) return;

    let playing = false;
    let ready = false;
    let showingVideo = false;
    let poll: number | undefined;
    let timeout: number | undefined;
    const send = (message: object) => {
      frame.contentWindow?.postMessage(JSON.stringify(message), YOUTUBE_ORIGIN);
    };
    const listen = () => send({ event: "listening", id: HERO_PLAYER_ID });
    const stopPolling = () => {
      window.clearInterval(poll);
      window.clearTimeout(timeout);
    };
    const waitForPlayer = () => {
      if (ready) return;
      stopPolling();
      listen();
      poll = window.setInterval(listen, 250);
      timeout = window.setTimeout(stopPolling, 12_000);
    };
    const onMessage = (message: MessageEvent) => {
      if (message.origin !== YOUTUBE_ORIGIN || message.source !== frame.contentWindow) return;
      if (typeof message.data !== "string") return;

      let update: {
        event?: string;
        id?: string;
        info?: { playerState?: number; currentTime?: number };
      } | null;
      try {
        update = JSON.parse(message.data);
      } catch {
        return;
      }
      if (update?.id !== HERO_PLAYER_ID) return;

      if (update.event === "onReady") {
        if (ready) return;
        ready = true;
        stopPolling();
        for (const event of ["onError", "onAutoplayBlocked"]) {
          send({ event: "command", func: "addEventListener", args: [event] });
        }
      } else if (update.event === "onError" || update.event === "onAutoplayBlocked") {
        playing = false;
        if (showingVideo) {
          showingVideo = false;
          setHasPicture(false);
        }
      } else if (update.event === "initialDelivery" || update.event === "infoDelivery") {
        const progress = update.info;
        if (!progress) return;
        if (typeof progress.playerState === "number") playing = progress.playerState === 1;
        // Match the approved still at 00:01 before revealing the moving picture.
        if (
          playing &&
          !showingVideo &&
          typeof progress.currentTime === "number" &&
          progress.currentTime >= HERO_POSTER_TIME
        ) {
          showingVideo = true;
          setHasPicture(true);
        }
      }
    };

    window.addEventListener("message", onMessage);
    frame.addEventListener("load", waitForPlayer);
    waitForPlayer();
    return () => {
      stopPolling();
      frame.removeEventListener("load", waitForPlayer);
      window.removeEventListener("message", onMessage);
    };
  }, [hasPoster, videoId]);

  return (
    <iframe
      ref={frameRef}
      className={styles.video}
      data-poster-transition={hasPoster ? "" : undefined}
      data-waiting-for-picture={hasPoster && !hasPicture ? "" : undefined}
      src={buildHeroEmbedSrc(videoId, hasPoster)}
      title="Video de portada de Gamer Perú"
      allow="autoplay; encrypted-media"
      referrerPolicy="strict-origin-when-cross-origin"
      tabIndex={-1}
      data-testid="video-hero-frame"
    />
  );
}

// Past either threshold the curtain opens instead of springing back.
// The chevron under "Desliza" flashes brand red while the curtain is held, confirming the grab.
const HINT_TINT_VARIANTS: Variants = {
  idle: { color: "var(--color-text-dark-primary)", transition: { duration: 0.3 } },
  held: { color: "var(--color-brand-red)", transition: { duration: 0.12 } },
};

const DRAG_DISTANCE_THRESHOLD = 90;
const DRAG_VELOCITY_THRESHOLD = -450;

export interface VideoHeroProps {
  /** Heading kept for SEO and screen readers; the stage itself stays wordless. */
  heading: string;
  /** Label of the control that reveals the store. */
  scrollHintLabel: string;
  video: HomeVideoSource;
  /** A still from the configured YouTube hero, shown until playback produces a picture. */
  youtubePoster?: StaticImageData;
  /** Element scrolled to when the hero is swiped or the chevron is used. */
  revealTargetId: string;
  twitch?: HomeSectionContentMap["video_hero"]["twitch"];
}

/**
 * Full-viewport video stage. It behaves like a curtain: dragging it up (or
 * scrolling) lifts it away and reveals the store underneath.
 */
export function VideoHero({
  heading,
  scrollHintLabel,
  video,
  youtubePoster,
  revealTargetId,
  twitch,
}: VideoHeroProps) {
  const sectionRef = useRef<HTMLElement>(null);
  // Unknown on the server and during hydration: the embed and the drag gesture start once the
  // preference is known, so both renders produce the same tree.
  const allowMotion = usePrefersReducedMotion() === false;
  const autoplayAllowed = useAutoplayAllowed();
  const [posterFailed, setPosterFailed] = useState(false);
  const [twitchOnline, setTwitchOnline] = useState(false);
  // Touch screens scroll the curtain away natively: a drag gesture would fight the page scroll,
  // and a scroll-linked dim costs a paint per frame on the devices least able to afford it.
  const isTouch = !useCanHover();
  const isLite = !allowMotion || isTouch;

  // The stage is pinned (sticky) while the store slides over it, so scroll is
  // measured against the page, not against the element's own box.
  const [heroHeight, setHeroHeight] = useState(1);
  const { scrollY } = useScroll();
  // The stage recedes by dimming, not by shrinking: no gaps around the video.
  const dim = useTransform(scrollY, [0, heroHeight], [0, 0.6]);

  // While it is fully covered the embed is unmounted: nothing decodes offscreen.
  const [isCovered, setIsCovered] = useState(false);
  useMotionValueEvent(scrollY, "change", (value) => {
    setIsCovered(value > heroHeight * 1.05);
  });

  useLayoutEffect(() => {
    const measure = () => {
      const height = sectionRef.current?.offsetHeight;
      if (height && height > 0) setHeroHeight(height);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  const reveal = () => {
    const target = document.getElementById(revealTargetId);
    target?.scrollIntoView({
      behavior: allowMotion ? "smooth" : "auto",
      block: "start",
    });
  };

  const handleDragEnd = (_event: unknown, info: PanInfo) => {
    if (info.offset.y < -DRAG_DISTANCE_THRESHOLD || info.velocity.y < DRAG_VELOCITY_THRESHOLD) {
      reveal();
    }
  };

  return (
    <m.section
      ref={sectionRef}
      className={styles.hero}
      aria-label="Portada principal de Gamer Perú"
      data-video-hero=""
      data-testid="video-hero"
    >
      <m.div
        className={styles.curtain}
        drag={isLite || twitchOnline ? false : "y"}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: 0.4, bottom: 0 }}
        dragMomentum={false}
        onDragEnd={handleDragEnd}
        initial="idle"
        animate="idle"
        whileDrag="held"
      >
        {/*
          The stage is decorative: no audio, no controls and no pointer events,
          so a click never pauses it and the video stays out of the tab order.
          Reduced-motion visitors get the still stage instead of the loop.
        */}
        <div className={styles.videoFrame} aria-hidden="true">
          {video.kind === "youtube" && !isCovered && (
            <>
              {youtubePoster && !posterFailed && (
                <Image
                  src={youtubePoster}
                  alt=""
                  className={`${styles.video} ${styles.youtubePoster}`}
                  unoptimized
                  loading="eager"
                  fetchPriority="high"
                  onError={() => setPosterFailed(true)}
                  data-testid="video-hero-poster"
                />
              )}
              {allowMotion && (
                <HeroYouTubeFrame
                  key={video.videoId}
                  videoId={video.videoId}
                  hasPoster={!!youtubePoster && !posterFailed}
                />
              )}
            </>
          )}
          {video.kind === "upload" && (
            // The poster is the first paint; the file only plays while the stage is uncovered.
            <video
              key={autoplayAllowed && !isCovered ? "playing" : "still"}
              className={styles.videoFile}
              src={autoplayAllowed && !isCovered ? (video.src ?? undefined) : undefined}
              poster={video.posterSrc ?? undefined}
              autoPlay={autoplayAllowed}
              muted
              loop
              playsInline
              preload="metadata"
              tabIndex={-1}
              data-testid="video-hero-file"
            />
          )}
        </div>
        <div className={styles.scrim} aria-hidden="true" />
        <m.div
          className={styles.dim}
          style={isLite ? undefined : { opacity: dim }}
          aria-hidden="true"
        />
        {twitch?.enabled && twitch.channel && (
          <TwitchLive
            channel={twitch.channel}
            linkLabel={twitch.linkLabel}
            onLiveChange={setTwitchOnline}
            autoplay={autoplayAllowed}
          />
        )}

        {/* The page still needs its H1; the stage itself stays wordless. */}
        <h1 className={styles.heading}>{heading}</h1>

        <m.button
          type="button"
          className={styles.scrollHint}
          onClick={reveal}
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: "spring", stiffness: 420, damping: 26 }}
          data-testid="video-hero-scroll-hint"
        >
          <span className={styles.scrollHintLabel}>{scrollHintLabel}</span>
          <m.span className={styles.scrollHintTint} variants={HINT_TINT_VARIANTS}>
            <m.span
              className={styles.scrollHintIcon}
              animate={allowMotion ? { y: [0, 8, 0] } : undefined}
              transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
            >
              <Icon icon={ChevronDown} size="md" aria-hidden="true" />
            </m.span>
          </m.span>
        </m.button>
      </m.div>
    </m.section>
  );
}
