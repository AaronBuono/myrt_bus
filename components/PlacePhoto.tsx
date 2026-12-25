"use client";

import PhotoPauseButton from "@/components/PhotoPauseButton";
import { useRotation } from "@/components/useRotation";
import { PLACE_PHOTOS, type Place } from "@/lib/photos";

/** The photo at the top of a "Where to go" box. A place with several photos shows them in turn. */
export default function PlacePhoto({ place }: { place: Place }) {
  const photos = PLACE_PHOTOS[place];
  const { index, ready, playing, toggle } = useRotation(photos.length);

  return (
    <div className="home-place">
      {photos.map((p, i) =>
        i === 0 || ready ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={p.src} src={p.src} alt={p.alt} loading="lazy" className={i === index ? "on" : undefined} aria-hidden={i !== index} />
        ) : null,
      )}
      {ready && <PhotoPauseButton playing={playing} onClick={toggle} />}
    </div>
  );
}
