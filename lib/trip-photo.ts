import "server-only";

/** Photos are shrunk in the browser to ~1280px JPEG (about 150-250 KB); this is the hard cap. */
export const MAX_TRIP_PHOTO_BYTES = 4 * 1024 * 1024;

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Checks the file is a real JPEG/PNG/WebP by its first bytes, not just its declared type. */
export function sniffImageType(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export type PhotoCheck = { ok: true; contentType: string; data: Buffer } | { ok: false; error: string };

export async function readUploadedPhoto(file: FormDataEntryValue | null): Promise<PhotoCheck> {
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "No photo was received. Please take the photo again." };
  if (file.size > MAX_TRIP_PHOTO_BYTES) return { ok: false, error: "That photo is too large. Please take it again." };
  const data = Buffer.from(await file.arrayBuffer());
  const contentType = sniffImageType(data);
  if (!contentType || !ALLOWED.has(contentType)) return { ok: false, error: "That file isn't a photo. Please use your camera." };
  return { ok: true, contentType, data };
}
