import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { HqSummary } from "../../shared/hq";
import { LIMITS } from "../../shared/types";
import { api } from "../api";
import { CoverButtons } from "../components/GigCover";
import HqPhoto from "../components/HqPhoto";
import { ImageIcon } from "../components/Icons";
import { Field, SendForm } from "../components/LoginParts";
import { useBoxes } from "../components/useBoxes";
import { useHere } from "../components/useHere";
import { useNewViewFocus } from "../components/useNewViewFocus";
import { usePageTitle } from "../components/usePageTitle";
import { usePickedPhoto } from "../components/usePickedPhoto";
import { useSend } from "../components/useSend";
import { asUs, lookAtMe, useSure } from "../components/useSure";
import { Told, explain, noConnection } from "../noSignal";
import { enterHq } from "../enterHq";
import { CANT_SWITCH } from "../hq";
import { addHq, memoryMe } from "../me";
import OfflineNote from "../components/OfflineNote";
import Outcome from "../components/Outcome";

const NO_NAME = "Enter a name for your HQ.";
const NOT_CREATED = "Your HQ wasn't created. Try again.";
const CANT_TELL = "We can't tell if your HQ was created. Check again when you have a connection.";

export default function CreateHqPage() {
  const boxes = useBoxes();
  const { photo, pick, remove, reading, setReading } = usePickedPhoto();
  /** What is wrong with the photo that was picked. */
  const picking = useSend();
  const openButtons = useRef<HTMLDivElement>(null);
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
      // The first try has to say that the HQ is there. A later one, which couldn't reach the site, gets the usual words.
      if (e instanceof Told || (made && noConnection(e))) throw e;
      throw new Told("Your HQ was created, but its photo couldn't be added.");
    }
  }

  function send(form: HTMLFormElement) {
    const name = boxes.read(form).hqName.trim();
    if (!name) return sending.refuse(NO_NAME);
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

  const title = made ? `${made.name} is ready` : "Name your HQ";
  usePageTitle(title);

  const preview = photo && <HqPhoto hq={{ name: boxes.typed.hqName, cover: "" }} shape="banner" src={photo.url} />;

  if (made) {
    const photoMissing = photo && !made.cover ? photo : null;
    return (
      <main className="page hq-new-page">
        <div className={preview ? "form-box hq-new" : "form-box hq-new bare"}>
          <h1 tabIndex={-1}>{title}</h1>
          <OfflineNote loaded={false} />
          {preview && <div className="hq-new-photo">{preview}</div>}
          <Outcome sending={sending} under={openButtons} />
          <div className="actions" ref={openButtons}>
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
        </div>
      </main>
    );
  }

  return (
    <main className="page hq-new-page">
      <div className="form-box hq-new">
        <h1 tabIndex={-1}>{title}</h1>
        <p className="muted">Usually your band's name. You can change it later.</p>
        <OfflineNote loaded={false} />
        <SendForm sending={sending} action={cantTell ? "Check again" : "Create HQ"} waits={reading} onSend={send}>
          <Field boxes={boxes} name="hqName" label="HQ name" maxLength={LIMITS.hqName} autoComplete="off" aria-invalid={(sending.error === NO_NAME && !boxes.typed.hqName?.trim()) || undefined} />
          <div className="field hq-new-photo" role="group" aria-labelledby="hq-photo-label">
            <span id="hq-photo-label">Band cover photo (optional)</span>
            {/* The buttons keep their place among these, so that picking a photo doesn't draw them anew. */}
            <div className={photo ? "photo-picked" : "photo-frame"}>
              {preview}
              {!photo && <ImageIcon />}
              {!photo && <span className="muted">A photo of your band</span>}
              <CoverButtons hasPhoto={!!photo} busy={sending.busy} onPicked={pick} onRemove={remove} onReading={setReading} onError={picking.refuse} />
            </div>
            <Outcome sending={picking} />
          </div>
          <small className="muted">You'll be its owner. Invite the others next.</small>
        </SendForm>
        <Link className="btn" to="/">
          Cancel
        </Link>
      </div>
    </main>
  );
}
