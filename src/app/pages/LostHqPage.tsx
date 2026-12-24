import { useState } from "react";
import { Link } from "react-router-dom";
import { otherHqs, type HqSummary, type Me } from "../../shared/hq";
import { api, messageOf } from "../api";
import BoxPage from "../components/BoxPage";
import { formatDay } from "../formatDate";
import { CANT_SWITCH, currentHqId, goToHq } from "../hq";
import { lostHq, useMe } from "../me";

/** Nothing when this person has no other HQ to go to. */
function OtherHqButton({ me, primary }: { me: Me; primary: boolean }) {
  const [stuck, setStuck] = useState(false);
  const [other] = otherHqs(me, currentHqId());
  if (!other) return null;
  return (
    <>
      {stuck && <p role="alert" className="error">{CANT_SWITCH}</p>}
      <button type="button" className={primary ? "btn primary" : "btn"} onClick={() => setStuck(!goToHq(other.id))}>
        Go to another HQ
      </button>
    </>
  );
}

function JoinLink() {
  return (
    <Link className="btn" to="/join">
      Join with a code
    </Link>
  );
}

/** The HQ this phone had open is no longer one of this person's. */
export function LostHqPage({ me }: { me: Me }) {
  const lost = lostHq();
  return (
    <BoxPage title={`You're no longer in ${lost?.id === currentHqId() ? lost.name : "that HQ"}`}>
      <p>Its gigs, songs and recordings were taken off this phone. Everything you added stays with the band.</p>
      <div className="actions">
        <OtherHqButton me={me} primary />
        <JoinLink />
      </div>
    </BoxPage>
  );
}

/** What can still be done about a deleted HQ. `until` may be unknown: then no day is named. */
function whatNow({ until, canRestore }: NonNullable<HqSummary["deleted"]>): string {
  const day = formatDay(until);
  const who = canRestore ? "You" : "Its owner or an admin";
  if (!day) return `${who} can still bring it back.`;
  return `${who} can bring it back until ${day}. After that, its gigs, songs and recordings are gone for good.`;
}

/** The HQ this phone had open was deleted, and can still be brought back. */
export function DeletedHqPage({ me, hq }: { me: Me; hq: HqSummary }) {
  const { reload } = useMe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const canRestore = hq.deleted?.canRestore === true;

  async function bringBack() {
    setBusy(true);
    setError("");
    try {
      await api.hq.restore(hq.id);
    } catch (e) {
      setError(messageOf(e, "Could not bring it back."));
      setBusy(false);
      return;
    }
    // This phone's list first, or the page that loads would still say it is deleted.
    await reload();
    if (goToHq(hq.id)) return;
    setError(CANT_SWITCH);
    setBusy(false);
  }

  return (
    <BoxPage title={`${hq.name} was deleted`}>
      {hq.deleted && <p>{whatNow(hq.deleted)}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions">
        {canRestore && (
          <button type="button" className="btn primary" disabled={busy} onClick={() => void bringBack()}>
            Bring it back
          </button>
        )}
        <OtherHqButton me={me} primary={!canRestore} />
        {/* Never a dead end. */}
        {otherHqs(me, hq.id).length === 0 && <JoinLink />}
      </div>
    </BoxPage>
  );
}
