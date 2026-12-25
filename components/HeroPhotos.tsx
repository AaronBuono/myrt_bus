"use client";

import Link from "next/link";
import PhotoPauseButton from "@/components/PhotoPauseButton";
import { useRotation } from "@/components/useRotation";
import { HERO_PHOTOS, PHOTOS_PATH } from "@/lib/photos";

/** Home page photos: one at a time, and the whole photo links to the gallery. */
export default function HeroPhotos() {
  const { index, ready, playing, toggle } = useRotation(HERO_PHOTOS.length);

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
      {ready && <PhotoPauseButton playing={playing} onClick={toggle} />}
    </div>
  );
}
