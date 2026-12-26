import { LIMITS } from "../../shared/types";
import type { Me } from "../../shared/hq";
import { api } from "../api";
import { firstLetter } from "../firstLetter";
import { LOGGED_OUT, loginIsOurs, nameChanged } from "../me";
import { BoltIcon } from "../components/Icons";
import { Field, SendForm, TextButton } from "../components/LoginParts";
import { LOG_OUT_HERE } from "../components/logOutHere";
import ScenePage from "../components/ScenePage";
import { useBoxes } from "../components/useBoxes";
import { useSend } from "../components/useSend";
import OfflineNote from "../components/OfflineNote";
import { asUs } from "../components/useSure";
import { Told, explain } from "../noSignal";

/** Someone logged in with no display name yet. The address stays, so an invite they opened comes after. */
export default function NamePage({ me }: { me: Me }) {
  const boxes = useBoxes({ displayName: me.suggestedName });
  const sending = useSend();

  async function saveName(typed: string) {
    const { displayName } = await asUs(() => api.saveMe(typed));
    // Someone else can have logged in here while it was on its way.
    if (!loginIsOurs()) throw new Told(LOGGED_OUT);
    nameChanged(displayName);
  }

  function save(form: HTMLFormElement) {
    const { displayName } = boxes.read(form);
    void sending.send({ toDo: "save your name", work: () => saveName(displayName), explain });
  }

  return (
    <ScenePage title="What should your band call you?" inRing={firstLetter(boxes.typed.displayName) || <BoltIcon />}>
      <OfflineNote loaded={false} />
      <SendForm sending={sending} action="Continue" onSend={save}>
        <Field
          boxes={boxes}
          name="displayName"
          label="Display name"
          hint={
            me.suggestedName
              ? "Taken from Google. Change it if you like. Your bandmates never see your email."
              : "Your bandmates see this name, never your email."
          }
          autoComplete="nickname"
          maxLength={LIMITS.displayName}
        />
      </SendForm>
      <div className="scene-last">
        <TextButton disabled={sending.busy} onClick={() => void sending.send(LOG_OUT_HERE)}>Log out</TextButton>
      </div>
    </ScenePage>
  );
}
