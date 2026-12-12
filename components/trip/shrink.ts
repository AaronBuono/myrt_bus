const MAX_EDGE = 1280;

/**
 * Shrinks a phone photo to a ~1280px JPEG (about 150-250 KB) before upload, so it goes up
 * quickly on a weak signal. Falls back to the original file if the browser can't decode it.
 */
export async function shrinkImage(file: File, name = "photo.jpg"): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.7));
    return blob ? new File([blob], name, { type: "image/jpeg" }) : file;
  } catch {
    return file;
  }
}
