import { useEffect } from "react";
import { SITE_NAME } from "../config";

/**
 * Names the page in the browser's tab, its history and a screen reader's announcement of a new page. Without a name
 * yet (a song still loading), it is the site's.
 */
export function usePageTitle(name: string | null | undefined): void {
  useEffect(() => {
    document.title = name ? `${name} · ${SITE_NAME}` : SITE_NAME;
  }, [name]);
}
