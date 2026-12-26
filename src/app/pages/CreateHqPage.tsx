import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { HqSummary } from "../../shared/hq";
import { LIMITS } from "../../shared/types";
import { api } from "../api";
import BoxPage from "../components/BoxPage";
import { CoverButtons } from "../components/GigCover";
import HqPhoto from "../components/HqPhoto";
import { Field, SendForm } from "../components/LoginParts";
import { useBoxes } from "../components/useBoxes";
import { useHere } from "../components/useHere";
import { useNewViewFocus } from "../components/useNewViewFocus";
import { usePickedPhoto } from "../components/usePickedPhoto";
import { useSend } from "../components/useSend";
import { asUs, lookAtMe, useSure } from "../components/useSure";
import { Told, explain } from "../noSignal";
import { enterHq } from "../enterHq";
import { CANT_SWITCH } from "../hq";
import { addHq, memoryMe } from "../me";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

const NOT_CREATED = "Your HQ wasn't created. Try again.";
const CANT_TELL = "We can't tell if your HQ was created. Check again when you have a connection.";

export default function CreateHqPage() {
  const boxes = useBoxes();
  const { photo, pick, remove, reading, setReading } = usePickedPhoto();
  const [photoError, setPhotoError] = useState("");
  const sending = useSend();
  /** The HQ, once the site has it: it is never asked for a second one. */
  const [made, setMade] = useState<HqSummary | null>(null);
  const sure = useSure({ cantTell: CANT_TELL, notDone: NOT_CREATED });
  /** The last try: the name it had, and the HQs this person was in before it. */
  const tried = useRef<{ name: string; before: string[] } | null>(null);
  const [cantTell, setCantTell] = useState(false);
  const here = useHere();
  useNewViewFocus(made ? "made" : "form");

  /** The HQ that the last try made after all, or null when it made none. */
  async function findTried(): Promise<HqSummary | null> {
    try {
      const { hqs } = await lookAtMe();
      setCantTell(false);
      const { name, before } = tried.current!;
      return hqs.find((hq) => hq.name === name && hq.role === "owner" && !hq.deleted && !before.includes(hq.id)) ?? null;
    } catch (e) {
      setCantTell(true);
      throw e;
    }
  }

  const create = (name: string): Promise<HqSummary> =>
    sure(async () => {
      // "Check again" only looks.
      if (cantTell) throw new Told(NOT_CREATED);
      tried.current = { name, before: memoryMe()?.hqs.map((hq) => hq.id) ?? [] };
      return api.hq.create(name);
    }, findTried);

  function open(hq: HqSummary): "leaving" {
    // Whoever left this page meanwhile stays where they are.
    if (!here.current) {
      addHq(hq);
      return "leaving";
    }
    if (enterHq(hq)) return "leaving";
    setMade(hq);
    throw new Told(CANT_SWITCH);
  }

  async function addPhoto(hq: HqSummary, blob: Blob): Promise<HqSummary> {
    try {
      const cover = await asUs(() => api.uploadCover(blob, hq.id));
      const withPhoto = await asUs(() => api.hq.update(hq.id, { cover }));
      setMade((was) => was && withPhoto);
      return withPhoto;
    } catch (e) {
      setMade(hq);
      throw e instanceof Told ? e : new Told("Your HQ was created, but its photo couldn't be added.");
    }
  }

  function send(form: HTMLFormElement) {
    const name = boxes.read(form).hqName.trim();
    if (!name) return sending.refuse("Enter a name for your HQ.");
    void sending.send({
      toDo: "create an HQ",
      work: async () => {
        const hq = await create(name);
        addHq(hq);
        return open(photo ? await addPhoto(hq, photo.blob) : hq);
      },
      explain,
    });
  }

  const preview = photo && <HqPhoto hq={{ name: boxes.typed.hqName, cover: "" }} shape="banner" src={photo.url} />;

  if (made) {
    const photoMissing = photo && !made.cover ? photo : null;
    return (
      <BoxPage title={`${made.name} is ready`}>
        <OfflineNote loaded={false} />
        {preview}
        <Note kind="bad">{sending.error}</Note>
        <div className="actions">
          {photoMissing && (
            <button
              type="button"
              className="btn primary"
              disabled={sending.busy}
              onClick={() => void sending.send({ toDo: "add the photo", work: async () => open(await addPhoto(made, photoMissing.blob)), explain })}
            >
              Try the photo again
            </button>
          )}
          <button
            type="button"
            className={photoMissing ? "btn" : "btn primary"}
            disabled={sending.busy}
            onClick={() => void sending.send({ toDo: "open it", work: async () => open(made), explain })}
          >
            Open {made.name}
          </button>
        </div>
      </BoxPage>
    );
  }

  return (
    <BoxPage title="Name your HQ">
      <p className="muted">Usually your band's name. You can change it later.</p>
      <OfflineNote loaded={false} />
      <SendForm sending={sending} action={cantTell ? "Check again" : "Create HQ"} waits={reading} onSend={send}>
        <Field boxes={boxes} name="hqName" label="HQ name" maxLength={LIMITS.hqName} autoComplete="off" />
        <div className="field" role="group" aria-labelledby="hq-photo-label">
          <span className="field-label" id="hq-photo-label">Band cover photo (optional)</span>
          {preview}
          <div className="photo-row">
            <CoverButtons hasPhoto={!!photo} busy={sending.busy} onPicked={pick} onRemove={remove} onReading={setReading} onError={setPhotoError} />
            {!photo && <span className="muted">A photo of your band</span>}
          </div>
          <Note kind="bad">{photoError}</Note>
        </div>
        <small className="muted">You'll be its owner. Invite the others next.</small>
      </SendForm>
      <Link className="btn" to="/">
        Cancel
      </Link>
    </BoxPage>
  );
}
