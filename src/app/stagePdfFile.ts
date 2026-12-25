/*
 * The two steps of the stage PDF that only a real browser can do: picturing a drawn screen, and writing the pictures
 * into a PDF file and downloading it. Both libraries load only when a PDF is made (docs/adr/0004).
 */

/** Sharper than the screen on a high-density display costs file size for nothing a reader would see. */
const MAX_PIXEL_RATIO = 2;
const JPEG_QUALITY = 0.85;

/**
 * Loads the libraries a stage PDF needs. Saving a gig for offline loads them too, so the service worker keeps a copy
 * and a PDF can still be made at a venue with no signal.
 */
export function loadPdfTools() {
  return Promise.all([import("html-to-image"), import("jspdf")]);
}

/** A JPEG picture (as a data URL) of `el`, drawn by the browser itself, so it looks exactly as it does on screen. */
export async function pictureOf(el: HTMLElement, size: { width: number; height: number }): Promise<string> {
  const [{ toJpeg }] = await loadPdfTools();
  return toJpeg(el, {
    ...size,
    pixelRatio: Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1),
    quality: JPEG_QUALITY,
    backgroundColor: getComputedStyle(el).backgroundColor,
    // What the PDF shows of Stage is in the device's own fonts: nothing to fetch, which also keeps it working offline.
    skipFonts: true,
  });
}

/** Writes the pictures into a PDF, one to a page the shape and size of the screen, and downloads it. */
export async function savePdf(pictures: string[], size: { width: number; height: number }, fileName: string): Promise<void> {
  const [, { jsPDF }] = await loadPdfTools();
  // Points, at 3/4 of a CSS pixel.
  const w = size.width * 0.75;
  const h = size.height * 0.75;
  const orientation = w > h ? "landscape" : "portrait";
  const doc = new jsPDF({ orientation, unit: "pt", format: [w, h], compress: true });
  pictures.forEach((picture, i) => {
    if (i > 0) doc.addPage([w, h], orientation);
    doc.addImage(picture, "JPEG", 0, 0, w, h);
  });
  doc.save(fileName);
}
