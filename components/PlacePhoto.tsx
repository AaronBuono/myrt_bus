import { PLACE_PHOTOS, type Place } from "@/lib/photos";

const DRAWINGS: Record<Place, React.ReactNode> = {
  bank: (
    <>
      <path d="M6 20 24 8l18 12v3H6z" />
      <path d="M11 23v14M20 23v14M28 23v14M37 23v14M6 40h36" />
    </>
  ),
  bus: (
    <>
      <path d="M9 35H4V15a3 3 0 0 1 3-3h27c2 0 3 1 4 3l4 9c1 1 2 2 2 4v7h-6M30 35H18" />
      <path d="M4 24h38M16 12v12M28 12v12" />
      <circle cx="13.5" cy="35" r="4" />
      <circle cx="34" cy="35" r="4" />
    </>
  ),
  keySlot: (
    <>
      <path d="M8 6h32v36H8zM15 15h18" />
      <circle cx="24" cy="25" r="4" />
      <path d="M24 29v9M24 34h4M24 38h4" />
    </>
  ),
};

/** The picture at the top of a "Where to go" box: the real photo, or a drawing until there is one. */
export default function PlacePhoto({ place }: { place: Place }) {
  const { src, alt } = PLACE_PHOTOS[place];
  if (src) {
    return (
      <div className="home-place">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} loading="lazy" />
      </div>
    );
  }
  return (
    <div className="home-place home-place-empty">
      <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {DRAWINGS[place]}
      </svg>
      <span>Photo coming soon</span>
    </div>
  );
}
