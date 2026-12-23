"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HERO_PHOTOS, HERO_SECONDS, PHOTOS_PATH } from "@/lib/photos";

/**
 * Home page photos: one at a time, changing every HERO_SECONDS, and the whole photo links to the gallery.
 * Has a pause button, and starts paused for anyone whose device asks for reduced motion.
 */
export default function HeroPhotos() {
  const many = HERO_PHOTOS.length > 1;
  const [index, setIndex] = useState(0);
  // Off until the page has loaded, so the first photo isn't competing with the others for bandwidth.
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!many) return;
    const start = () => {
      setReady(true);
      setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => window.removeEventListener("load", start);
  }, [many]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % HERO_PHOTOS.length), HERO_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [playing]);

  return (
    <div className="home-photo">
      <Link href={PHOTOS_PATH} className="home-photo-link">
        {HERO_PHOTOS.map((p, i) =>
          i === 0 || ready ? (
            <picture key={p.wide} className={i === index ? "on" : undefined} aria-hidden={i !== index}>
              <source media="(min-width: 900px)" srcSet={p.wide} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.phone} alt={p.alt} fetchPriority={i === 0 ? "high" : "low"} />
            </picture>
          ) : null,
        )}
        <span className="home-photo-more">See more photos</span>
      </Link>
      {many && ready && (
        <button
          type="button"
          className="home-photo-pause"
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? "Stop the photos changing" : "Start the photos changing"}
        >
          <svg width="22" height="22" viewBox="0 0 22 22" fill="currentColor" aria-hidden="true">
            {playing ? <path d="M5 3h4v16H5zM13 3h4v16h-4z" /> : <path d="M6 3l13 8-13 8z" />}
          </svg>
        </button>
      )}
    </div>
  );
}
