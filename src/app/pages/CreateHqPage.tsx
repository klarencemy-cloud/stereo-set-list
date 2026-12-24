import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { HqSummary } from "../../shared/hq";
import { LIMITS } from "../../shared/types";
import { api } from "../api";
import BoxPage from "../components/BoxPage";
import { CoverButtons } from "../components/GigCover";
import HqPhoto from "../components/HqPhoto";
import { Field, SendForm } from "../components/LoginParts";
import { useBoxes } from "../components/useBoxes";
import { useNewViewFocus } from "../components/useNewViewFocus";
import { usePickedPhoto } from "../components/usePickedPhoto";
import { useSend } from "../components/useSend";
import { Told, explain, mayHaveWorked } from "../components/useSure";
import { enterHq } from "../enterHq";
import { CANT_SWITCH } from "../hq";
import { addHq, memoryMe } from "../me";

const NOT_CREATED = "Your HQ wasn't created. Try again.";
const CANT_TELL = "We can't tell if your HQ was created. Check again when you have a connection.";

export default function CreateHqPage() {
  const boxes = useBoxes();
  const { photo, pick, remove, reading, setReading } = usePickedPhoto();
  const [photoError, setPhotoError] = useState("");
  const sending = useSend();
  /** The HQ, once the site has it: it is never asked for a second one. */
  const [made, setMade] = useState<HqSummary | null>(null);
  /** A try whose answer never came: the name it had, and the HQs this person was in before it. */
  const lost = useRef<{ name: string; before: string[] } | null>(null);
  const [cantTell, setCantTell] = useState(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => void (here.current = false);
  }, []);
  useNewViewFocus(made ? "made" : "form");

  /** The HQ that the lost try made after all, or null when it made none. */
  async function findLost(): Promise<HqSummary | null> {
    const { name, before } = lost.current!;
    try {
      const me = await api.me();
      setCantTell(false);
      return me.hqs.find((hq) => hq.name === name && hq.role === "owner" && !hq.deleted && !before.includes(hq.id)) ?? null;
    } catch {
      setCantTell(true);
      throw new Told(CANT_TELL);
    }
  }

  async function create(name: string): Promise<HqSummary> {
    if (lost.current) {
      const found = await findLost();
      if (found) return found;
      // "Check again" only looks.
      if (cantTell) throw new Told(NOT_CREATED);
    }
    const before = memoryMe()?.hqs.map((hq) => hq.id) ?? [];
    // Then nothing leaves the phone.
    const noSignal = !navigator.onLine;
    try {
      const hq = await api.hq.create(name);
      lost.current = null;
      return hq;
    } catch (e) {
      if (noSignal || !mayHaveWorked(e)) throw e;
      lost.current = { name, before };
      const found = await findLost();
      if (found) return found;
      throw new Told(NOT_CREATED);
    }
  }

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
      const withPhoto = await api.hq.update(hq.id, { cover: await api.uploadCover(blob, hq.id) });
      setMade((was) => was && withPhoto);
      return withPhoto;
    } catch {
      setMade(hq);
      throw new Told("Your HQ was created, but its photo couldn't be added.");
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
        {preview}
        {sending.error && <p className="error" role="alert">{sending.error}</p>}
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
      <SendForm sending={sending} action={cantTell ? "Check again" : "Create HQ"} waits={reading} onSend={send}>
        <Field boxes={boxes} name="hqName" label="HQ name" maxLength={LIMITS.hqName} autoComplete="off" />
        <div className="field" role="group" aria-labelledby="hq-photo-label">
          <span className="field-label" id="hq-photo-label">Band cover photo (optional)</span>
          {preview}
          <div className="photo-row">
            <CoverButtons hasPhoto={!!photo} busy={sending.busy} onPicked={pick} onRemove={remove} onReading={setReading} onError={setPhotoError} />
            {!photo && <span className="muted">A photo of your band</span>}
          </div>
          {photoError && <p className="error" role="alert">{photoError}</p>}
        </div>
        <small className="muted">You'll be its owner. Invite the others next.</small>
      </SendForm>
      <Link className="btn" to="/">
        Cancel
      </Link>
    </BoxPage>
  );
}
