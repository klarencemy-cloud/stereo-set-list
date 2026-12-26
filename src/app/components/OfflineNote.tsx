import { OfflineIcon } from "./Icons";
import Note from "./Note";
import { useOnline } from "./useOnline";

export const CHANGES_NEED_INTERNET = "Changes need internet.";

/**
 * At the top of every page where something can be changed, for as long as the phone has no internet: also beside an
 * error, and while the page loads. `loaded`: whether the page shows something from the server, which can be old by now.
 */
export default function OfflineNote({ loaded = true }: { loaded?: boolean }) {
  const online = useOnline();
  return (
    // There from the start: a screen reader says what comes into a status.
    <div className="offline-note" role="status">
      {!online && (
        <Note icon={<OfflineIcon />}>
          <b>No internet</b>
          <br />
          {loaded && "This is what this phone last loaded. "}
          {CHANGES_NEED_INTERNET}
        </Note>
      )}
    </div>
  );
}
