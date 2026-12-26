import { OfflineIcon } from "./Icons";
import Note from "./Note";
import { useOnline } from "./useOnline";

export const CHANGES_NEED_INTERNET = "Changes need internet.";

/**
 * At the top of every page where something can be changed, for as long as the phone has no internet. `form`: the page
 * has only boxes to fill in, so nothing on it can be old. A page that couldn't load leaves it out: its error says why.
 */
export default function OfflineNote({ form = false }: { form?: boolean }) {
  if (useOnline()) return null;
  return (
    <div className="offline-note">
      <Note icon={<OfflineIcon />}>
        <b>No internet</b>
        <br />
        {!form && "This is what this phone last loaded. "}
        {CHANGES_NEED_INTERNET}
      </Note>
    </div>
  );
}
