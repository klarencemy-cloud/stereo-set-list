import { useState } from "react";
import { LIMITS } from "../../shared/types";
import type { Me } from "../../shared/hq";
import { ApiError, api, saysLoggedOut } from "../api";
import ActionSheet from "../components/ActionSheet";
import { ChoiceButton } from "../components/ChoiceLink";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";
import { Field, SendForm, TextButton } from "../components/LoginParts";
import { LOG_OUT_HERE } from "../components/logOutHere";
import Outcome from "../components/Outcome";
import PrivacyLink from "../components/PrivacyLink";
import { useBoxes } from "../components/useBoxes";
import { usePageTitle } from "../components/usePageTitle";
import { usePageSend } from "../components/usePageSend";
import type { Sending } from "../components/useSend";
import { asUs, lookAtMe, useSure } from "../components/useSure";
import { explain } from "../noSignal";
import { CANT_SWITCH, goToHq } from "../hq";
import { loadPage } from "../loadPage";
import { loginIsOurs, nameChanged, setPerson, useMe } from "../me";

type Owned = { id: string; name: string };
/** The part of the page an action belongs to: how it went is said there. */
type Part = "name" | "login" | "phone" | "account";

/** The HQs in the site's refusal to delete the account of someone who owns them, or null when `e` is another failure. */
function ownedIn(e: unknown): Owned[] | null {
  return e instanceof ApiError && e.code === "owner" && Array.isArray(e.details?.hqs) ? (e.details.hqs as Owned[]) : null;
}

function NameForm({ me, sending }: { me: Me; sending: Sending }) {
  const boxes = useBoxes({ displayName: me.displayName });
  const name = boxes.typed.displayName.trim();
  return (
    <SendForm
      sending={sending}
      action="Save"
      waits={!name || name === me.displayName}
      onSend={() =>
        void sending.send({
          toDo: "save your name",
          work: async () => nameChanged((await asUs(() => api.saveMe(name))).displayName),
          says: "Saved",
          explain,
        })
      }
    >
      <Field boxes={boxes} name="displayName" label="Display name" hint="What your bandmates see." maxLength={LIMITS.displayName} autoComplete="nickname" />
    </SendForm>
  );
}

function LogOutSheet({ sending, onLogOut, onClose }: { sending: Sending; onLogOut: () => void; onClose: () => void }) {
  return (
    <ActionSheet
      title="Log out on this phone?"
      text="Songs and recordings saved for offline are taken off this phone. Your stage notes are hidden, and come back when you log in here again."
      sending={sending}
      action={{ label: "Log out", onSend: onLogOut }}
      onClose={onClose}
    />
  );
}

function DeleteAccountSheet({ owned, sending, onDelete, onClose }: { owned: Owned[]; sending: Sending; onDelete: () => void; onClose: () => void }) {
  return (
    <ActionSheet
      title="Delete your account?"
      text="You leave every HQ. What you added stays with each band."
      sending={sending}
      action={owned.length ? undefined : { label: "Delete account", danger: true, onSend: onDelete }}
      more={owned.map((hq, i) => (
        <button
          key={hq.id}
          type="button"
          className={i ? "btn" : "btn primary"}
          disabled={sending.busy}
          onClick={() => goToHq(hq.id, "/hq") || sending.refuse(CANT_SWITCH)}
        >
          Go to {hq.name}
        </button>
      ))}
      onClose={onClose}
    >
      {owned.length > 0 && (
        <Note>
          You own{" "}
          {owned.map((hq, i) => (
            <span key={hq.id}>
              {i > 0 && (i === owned.length - 1 ? " and " : ", ")}
              <b>{hq.name}</b>
            </span>
          ))}
          . {owned.length > 1 ? "Hand them over or delete them first." : "Hand it over or delete it first."}
        </Note>
      )}
    </ActionSheet>
  );
}

function ChangePassword({ email, sending }: { email: string; sending: Sending }) {
  const send = () =>
    void sending.send({
      toDo: "change your password",
      work: () => asUs(() => api.auth.forgot(email)),
      says: `Check your email: we sent a link to ${email}. Open it to choose a new password.`,
      explain,
    });
  return (
    <>
      <ChoiceButton title="Change password" line="We email you a link to choose a new one" disabled={sending.busy} onClick={send} />
      <Outcome sending={sending} />
    </>
  );
}

export default function AccountPage() {
  usePageTitle("Account");
  const { state, reload } = useMe();
  // Kept here and not in the sheets, so closing one forgets nothing of what it sent.
  const { sending, send, at, sheet, ask, closeSheet, heading } = usePageSend<Part, "logout" | "delete">();
  const sure = useSure();
  /** What the site said they own, which this phone may not know yet. */
  const [said, setSaid] = useState<Owned[] | null>(null);
  if (state.is !== "in") return null;
  const { me } = state;

  async function deleteAccount(): Promise<void | "leaving"> {
    try {
      await sure(
        () => api.deleteMe().then(() => true),
        // Gone, the account can't be asked about; there, it wasn't deleted.
        () => lookAtMe().then(() => null, (e: unknown) => {
          if (saysLoggedOut(e)) return true;
          throw e;
        }),
      );
    } catch (e) {
      const hqs = ownedIn(e);
      if (!hqs) throw e;
      setSaid(hqs);
      // The page of one of them opens only once this phone knows it is theirs.
      await reload();
      throw e;
    }
    // Whoever logged in in another tab meanwhile stays.
    if (loginIsOurs()) setPerson(null);
    loadPage("/", "replace");
    return "leaving";
  }

  return (
    <main className="page account-page">
      <h1 ref={heading} tabIndex={-1}>Account</h1>
      <OfflineNote loaded={false} />
      <section className="card">
        <NameForm me={me} sending={at("name")} />
      </section>
      <section>
        <h2 className="section-label">Login</h2>
        <div className="card">
          <div className="choice-text account-email">
            <b>Email</b>
            <span>{me.email}</span>
            <small>Only you can see this.</small>
          </div>
          <ChangePassword email={me.email} sending={at("login")} />
        </div>
      </section>
      <section>
        <h2 className="section-label">This phone</h2>
        <div className="card">
          <ChoiceButton title="Log out" line="Saved songs are taken off this phone" disabled={sending.busy} onClick={() => ask("phone", "logout")} />
          <Outcome sending={at("phone")} />
        </div>
      </section>
      <PrivacyLink />
      <span className="danger">
        <TextButton
          disabled={sending.busy}
          onClick={() => {
            setSaid(null);
            ask("account", "delete");
          }}
        >
          Delete account
        </TextButton>
      </span>
      <Outcome sending={at("account")} />
      {sheet === "logout" && <LogOutSheet sending={sending} onLogOut={() => void send("phone", LOG_OUT_HERE)} onClose={closeSheet} />}
      {sheet === "delete" && (
        <DeleteAccountSheet
          owned={said ?? me.hqs.filter((hq) => hq.role === "owner" && !hq.deleted)}
          sending={sending}
          onDelete={() =>
            void send("account", {
              toDo: "delete your account",
              work: deleteAccount,
              // The sheet shows the HQs they own; once it is closed, the page says why nothing was deleted.
              explain: (e, stillOpen) => (ownedIn(e) && stillOpen ? null : explain(e)),
            })
          }
          onClose={closeSheet}
        />
      )}
    </main>
  );
}
