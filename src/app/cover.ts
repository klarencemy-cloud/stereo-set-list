// Gig cover photos on the phone: shrinking a picked photo before it uploads, and where a cover is shown from.
import { COULD_NOT_READ_PHOTO } from "../shared/types";
import { addressIn, hqAddress } from "./hq";

/** Longest side of a shrunk cover photo, in pixels: sharp at the gig page's 120 px on any screen. */
export const COVER_PX = 800;
const JPEG_QUALITY = 0.85;

const coverPath = (id: string) => `/covers/${id}`;

/** Where a cover photo of the open HQ is served from. */
export const coverUrl = (id: string) => hqAddress(coverPath(id));

/** Where the photo of a band this person is in is served from, whether or not its HQ is the open one. */
export const hqCoverUrl = (hqId: string, id: string) => addressIn(hqId, coverPath(id));

/** Where the photo of the band that sent an invite is served from: someone invited can't open its HQ yet. */
export const invitePhotoUrl = (code: string) => `/api/invites/${encodeURIComponent(code)}/photo`;

/** The size that fits within COVER_PX on its longest side, keeping its shape; never enlarged. */
export function fitWithin(width: number, height: number, max = COVER_PX): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Opens a picture the browser can read, of any size. */
async function decode(file: Blob): Promise<{ image: CanvasImageSource; width: number; height: number; done: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      // "from-image" turns phone photos taken sideways the right way up.
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { image: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
    } catch {
      // Some browsers open more kinds of picture through <img>; try that.
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(COULD_NOT_READ_PHOTO));
      img.src = url;
    });
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
  return { image: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
}

/**
 * The photo as an uncropped JPEG of at most COVER_PX on its longest side. Throws an Error with COULD_NOT_READ_PHOTO
 * when the browser can't open it.
 */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  let opened: Awaited<ReturnType<typeof decode>>;
  try {
    opened = await decode(file);
  } catch {
    throw new Error(COULD_NOT_READ_PHOTO);
  }
  try {
    if (!opened.width || !opened.height) throw new Error(COULD_NOT_READ_PHOTO);
    const { width, height } = fitWithin(opened.width, opened.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(COULD_NOT_READ_PHOTO);
    // A transparent PNG would turn black as a JPEG.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(opened.image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
    if (!blob) throw new Error(COULD_NOT_READ_PHOTO);
    return blob;
  } finally {
    opened.done();
  }
}
