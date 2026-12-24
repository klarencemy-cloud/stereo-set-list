import { useEffect, useState } from "react";

/** A photo picked on this phone and not sent yet, with an address to preview it from. */
export interface PickedPhoto {
  blob: Blob;
  url: string;
}

/** `reading` while a picked photo is still being read (give `setReading` to CoverButtons): nothing is sent without it then. */
export function usePickedPhoto() {
  const [reading, setReading] = useState(false);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  // The preview is freed once the photo is replaced, removed or the page closes.
  useEffect(() => (photo ? () => URL.revokeObjectURL(photo.url) : undefined), [photo]);
  return { photo, reading, setReading, pick: (blob: Blob) => setPhoto({ blob, url: URL.createObjectURL(blob) }), remove: () => setPhoto(null) };
}
