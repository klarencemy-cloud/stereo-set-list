import { LIMITS } from "../../shared/types";
import type { Me } from "../../shared/hq";
import { api } from "../api";
import { loadPage } from "../loadPage";
import { LOG_OUT_FAILED, logOut, setPerson } from "../me";
import BoxPage from "../components/BoxPage";
import { Field, SendForm, TextButton } from "../components/LoginParts";
import { useBoxes } from "../components/useBoxes";
import { useSend } from "../components/useSend";

/** Someone logged in with no display name yet. The address stays, so an invite they opened comes after. */
export default function NamePage({ me }: { me: Me }) {
  const boxes = useBoxes({ displayName: me.suggestedName });
  const sending = useSend();

  function save(form: HTMLFormElement) {
    const { displayName } = boxes.read(form);
    void sending.send({ toDo: "save your name", work: async () => setPerson(await api.saveMe(displayName)) });
  }

  function leave() {
    void sending.send({
      toDo: "log out",
      work: async () => {
        if (!(await logOut())) throw new Error(LOG_OUT_FAILED);
        loadPage("/", "replace");
        return "leaving";
      },
      explain: () => LOG_OUT_FAILED,
    });
  }

  return (
    <BoxPage title="What should your band call you?">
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
      <TextButton disabled={sending.busy} onClick={leave}>Log out</TextButton>
    </BoxPage>
  );
}
