// Photos of the bus for the home page and /photos. Files in /public are resized WebP copies, never the originals.

export const PHOTOS_PATH = "/photos";

/** Home page slides, in order. `wide` fills the computer layout (bus right of centre, clear of the heading card); `phone` is a closer 3:2 crop. */
export type HeroPhoto = { wide: string; phone: string; alt: string };

export const HERO_PHOTOS: readonly HeroPhoto[] = [
  {
    wide: "/bus/road-home-wide.webp",
    phone: "/bus/road-home-phone.webp",
    alt: "The blue and white Alpine Community Bus parked on a gravel road, with pine trees and hills behind it",
  },
  {
    wide: "/bus/valley-home-wide.webp",
    phone: "/bus/valley-home-phone.webp",
    alt: "The bus on a hilltop lookout, with a wide green valley and mountains behind it",
  },
  {
    wide: "/bus/front-home-wide.webp",
    phone: "/bus/front-home-phone.webp",
    alt: "The front of the bus, with a pine forest and hills behind it",
  },
  {
    wide: "/bus/mountains-home-wide.webp",
    phone: "/bus/mountains-home-phone.webp",
    alt: "The side of the bus on a hilltop, with mountains and blue sky behind it",
  },
];

/** How long each changing photo on the home page stays up (AJ, 23 Dec 2026). */
export const PHOTO_SECONDS = 4;

/** Every file is 3:2. `src` is the enlarged photo; the grid uses the `-small` copy next to it. */
export type GalleryPhoto = { src: string; small: string; title: string; alt: string };

const photo = (name: string, title: string, alt: string): GalleryPhoto => ({
  src: `/bus/${name}.webp`,
  small: `/bus/${name}-small.webp`,
  title,
  alt,
});

export const GALLERY: readonly GalleryPhoto[] = [
  photo("front-passenger-side", "Front and passenger side", "The bus from the front, showing the passenger side"),
  photo("front", "Front", "The bus from straight in front"),
  photo("front-driver-side", "Front and driver's side", "The bus from the front, showing the driver's side"),
  photo("passenger-side", "Passenger side", "The full length of the bus from the passenger side"),
  photo("side-door-open", "Side door open", "The sliding side door open, showing the step, grab rails and a seat inside"),
  photo("back-passenger-side", "Back and passenger side", "The bus from behind, showing the passenger side"),
  photo("back", "Back", "The bus from straight behind"),
  photo("back-driver-side", "Back and driver's side", "The bus from behind, showing the driver's side"),
];

/**
 * Photos in the home page's "Where to go" boxes, in /public/places. Every file is 5:4 (1200x960),
 * so the whole parking sign fits. A place with several photos shows them in turn.
 */
export type Place = "bank" | "bus" | "keySlot";

export const PLACE_PHOTOS: Record<Place, readonly { src: string; alt: string }[]> = {
  bank: [{ src: "/places/waw-entrance.webp", alt: "The glass entry doors at WAW, with the key slot in the wall to the right" }],
  bus: [
    { src: "/places/bus-parking-sign.webp", alt: "The Alpine Health sign that says Community Bus Parking Only" },
    { src: "/places/bus-at-sign.webp", alt: "The blue Alpine Community Bus parked beside the Community Bus Parking Only sign" },
    { src: "/places/bus-parking-far.webp", alt: "The Community Bus Parking Only sign on its post, with the road and trees behind it" },
  ],
  keySlot: [{ src: "/places/key-slot.webp", alt: "The key slot, a narrow opening in a metal panel in the wall" }],
};
