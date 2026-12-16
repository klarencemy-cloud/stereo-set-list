import { useState } from "react";
import { canSaveOffline, offlineSaveReport, saveGigForOffline } from "../offline";
import type { OfflineSaveReport } from "../offline";
import { loadPdfTools } from "../stagePdfFile";

/**
 * A gig's Save for offline button: whether this device can save for offline at all (no button when it can't), the
 * save, and what it says after. The gig page and stage's Download panel both use it, so the two buttons behave the same.
 */
export function useSaveForOffline(gigId: string | null) {
  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState<OfflineSaveReport | null>(null);

  async function save() {
    if (!gigId || saving) return;
    setSaving(true);
    setReport(null);
    try {
      const saved = await saveGigForOffline(gigId);
      // The stage PDF's code too, so a stage PDF can be made with no signal. Nothing else needs it, so a failure doesn't count.
      await loadPdfTools().catch(() => {});
      setReport(offlineSaveReport(saved));
    } catch (error) {
      setReport(offlineSaveReport({ error }));
    } finally {
      setSaving(false);
    }
  }

  return { available: canSaveOffline(), saving, report, save };
}
