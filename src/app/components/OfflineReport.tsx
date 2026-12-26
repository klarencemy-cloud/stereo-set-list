import type { OfflineSaveReport } from "../offline";
import Note, { Said } from "./Note";

/** How a Save for offline went, beside its button; nothing is shown while `report` is null. Always there, as Said is. */
export default function OfflineReport({ report }: { report: OfflineSaveReport | null }) {
  const failed = report?.kind === "bad";
  return (
    <>
      <Note kind="bad">{failed && report.text}</Note>
      <Said kind={report?.kind === "plain" ? "plain" : "good"}>{!failed && report?.text}</Said>
    </>
  );
}
