import { useState } from "react";
import { Link } from "react-router-dom";
import { otherHqs, type HqSummary, type Me } from "../../shared/hq";
import { api } from "../api";
import BoxPage from "../components/BoxPage";
import { useSend } from "../components/useSend";
import { asUs } from "../components/useSure";
import { Told, explain } from "../noSignal";
import { formatDay } from "../formatDate";
import { CANT_SWITCH, currentHqId, goToHq } from "../hq";
import { lostHq, useMe } from "../me";
import OfflineNote from "../components/OfflineNote";
import Note from "../components/Note";

/** Nothing when this person has no other HQ to go to. */
function OtherHqButton({ me, primary }: { me: Me; primary: boolean }) {
  const [stuck, setStuck] = useState(false);
  const [other] = otherHqs(me, currentHqId());
  if (!other) return null;
  return (
    <>
      {stuck && <Note kind="bad">{CANT_SWITCH}</Note>}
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
  const sending = useSend();
  const canRestore = hq.deleted?.canRestore === true;

  const bringBack = () =>
    void sending.send({
      toDo: "bring it back",
      work: async () => {
        await asUs(() => api.hq.restore(hq.id));
        // This phone's list first, or the page that loads would still say it is deleted.
        await reload();
        if (goToHq(hq.id)) return "leaving";
        throw new Told(CANT_SWITCH);
      },
      explain,
    });

  return (
    <BoxPage title={`${hq.name} was deleted`}>
      {canRestore && <OfflineNote loaded={false} />}
      {hq.deleted && <p>{whatNow(hq.deleted)}</p>}
      <Note kind="bad">{sending.error}</Note>
      <div className="actions">
        {canRestore && (
          <button type="button" className="btn primary" disabled={sending.busy} onClick={bringBack}>
            Bring it back
          </button>
        )}
        <OtherHqButton me={me} primary={!canRestore} />
        {otherHqs(me, hq.id).length === 0 && <JoinLink />}
      </div>
    </BoxPage>
  );
}
