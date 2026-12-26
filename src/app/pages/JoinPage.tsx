import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { INVITE_TIME, tidyInviteCode, type HqSummary, type InviteView } from "../../shared/hq";
import { ApiError, api, saysLoggedOut } from "../api";
import { InvitePhoto, type OpenInvite } from "../components/HqPhoto";
import { OfflineIcon, PeopleIcon, TicketIcon } from "../components/Icons";
import { Field, SendForm } from "../components/LoginParts";
import Scene from "../components/Scene";
import ScenePage from "../components/ScenePage";
import { InviteSkeleton } from "../components/Skeleton";
import { useBoxes } from "../components/useBoxes";
import { useNewViewFocus } from "../components/useNewViewFocus";
import { useSend } from "../components/useSend";
import { asUs } from "../components/useSure";
import { enterHq } from "../enterHq";
import { CANT_SWITCH, currentHqId } from "../hq";
import { addHq, checkedMe, memoryMe, useLoss, useMe } from "../me";
import { firstLetter } from "../firstLetter";
import { explain, failureOf, noConnection } from "../noSignal";
import WelcomePage, { type LoginState } from "./WelcomePage";
import Note from "../components/Note";

function EnterCode() {
  const boxes = useBoxes();
  const sending = useSend();
  const navigate = useNavigate();
  function send(form: HTMLFormElement) {
    const code = tidyInviteCode(boxes.read(form).code);
    if (!code) return sending.refuse("That isn't an invite code. A code is 8 letters and numbers, like K7QM-42XP.");
    navigate(`/join/${code}`);
  }
  return (
    <ScenePage title="Enter your invite code" inRing={<TicketIcon />}>
      <p className="muted">Ask anyone in the band for it. Codes last {INVITE_TIME}.</p>
      <SendForm sending={sending} action="Continue" onSend={send}>
        <Field boxes={boxes} name="code" label="Invite code" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
      </SendForm>
    </ScenePage>
  );
}

type Found = { is: "loading" } | { is: "ended" } | { is: "failed"; says: string; offline: boolean } | { is: "open"; invite: InviteView };

const saysEnded = (e: unknown) => e instanceof ApiError && e.code === "invite-ended";

/** The band's photo where the scene is, or its letter in the ring, also until the photo is there or if it can't be. */
const bandScene = (invite: OpenInvite) => ({
  inRing: <span>{firstLetter(invite.hqName)}</span>,
  over: invite.hasCover && <InvitePhoto invite={invite} shape="full" />,
  className: "joining",
});

/** `code` is null when what was in the address can't be one. */
function Invite({ code }: { code: string | null }) {
  const [found, setFound] = useState<Found>(code ? { is: "loading" } : { is: "ended" });
  const { state } = useMe();
  const loss = useLoss();
  const me = state.is === "in" ? state.me : null;
  /** Who would join: a login that ended or changed while this page is open counts at once. */
  const person = loss ? loss.next : me;
  const location = useLocation();
  const navigate = useNavigate();
  const passed = location.state as LoginState;
  const [form, setForm] = useState<"login" | "signup" | null>(passed ? "login" : null);
  /** In, but this phone couldn't switch to it. */
  const [stuck, setStuck] = useState<{ hq: HqSummary; joined: boolean } | null>(null);
  const sending = useSend();
  /** Joining, or on the way to the HQ. */
  const going = useRef(false);
  /** The latest look, null once this page is left. */
  const looking = useRef<object | null>(null);

  async function look() {
    if (!code) return;
    const mine = (looking.current = {});
    setFound({ is: "loading" });
    let next: Found;
    try {
      next = { is: "open", invite: await api.invites.get(code) };
      // Whether they are in already is for the site to say: this phone's list can be from before.
      if (memoryMe()) await checkedMe();
    } catch (e) {
      next = saysEnded(e) ? { is: "ended" } : { is: "failed", says: failureOf(e, "see this invite"), offline: noConnection(e) };
    }
    if (looking.current === mine) setFound(next);
  }
  useEffect(() => {
    void look();
    return () => void (looking.current = null);
  }, []);

  // WelcomePage takes the email out itself. Where that doesn't show, it must not wait for whoever uses this phone next.
  const formShows = found.is === "loading" || found.is === "open";
  useEffect(() => {
    if (passed && (person || !formShows)) navigate(location, { replace: true, state: null });
  }, [passed, person, formShows]);

  function open(hq: HqSummary, joined: boolean): boolean {
    const opens = enterHq(hq, { joined });
    setStuck(opens ? null : { hq, joined });
    return opens;
  }

  const already = found.is === "open" ? person?.hqs.find((hq) => hq.id === found.invite.hqId && !hq.deleted) : undefined;
  useEffect(() => {
    if (!already || going.current) return;
    going.current = true;
    if (already.id === currentHqId()) navigate("/", { replace: true });
    else open(already, false);
  }, [already]);

  const who = person ? "in" : "out";
  useNewViewFocus(stuck ? "stuck" : found.is === "open" ? `open ${who} ${form}` : found.is);

  function join() {
    void sending.send({
      toDo: "join",
      work: async () => {
        going.current = true;
        try {
          const hq = await asUs(() => api.invites.join(code!));
          // Whoever left this page meanwhile stays where they are.
          if (looking.current === null) return void addHq(hq);
          if (open(hq, true)) return "leaving";
        } catch (e) {
          going.current = false;
          throw e;
        }
      },
      explain: (e) => {
        if (saysEnded(e)) setFound({ is: "ended" });
        return saysEnded(e) || saysLoggedOut(e) ? null : explain(e);
      },
    });
  }

  const invite = found.is === "open" ? { ...found.invite, code: code! } : null;
  if (stuck && invite) {
    return (
      <ScenePage title={`You're in ${stuck.hq.name}`} {...bandScene(invite)}>
        <Note kind="bad">{CANT_SWITCH}</Note>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => open(stuck.hq, stuck.joined)}>
            Open {stuck.hq.name}
          </button>
        </div>
      </ScenePage>
    );
  }
  if (found.is === "ended") {
    return (
      <ScenePage title="This invite has ended" inRing={<TicketIcon />}>
        <p>Invites last {INVITE_TIME}. Ask someone in the band to send you a new one.</p>
        <div className="actions">
          <Link className="btn primary" to="/join">
            Enter another code
          </Link>
          <Link className="btn" to="/">
            {person ? "Back" : "Log in or sign up"}
          </Link>
        </div>
      </ScenePage>
    );
  }
  if (found.is === "failed") {
    return (
      <ScenePage title="Can't open this invite" inRing={found.offline ? <OfflineIcon /> : <TicketIcon />}>
        <Note kind="bad">{found.says}</Note>
        <div className="actions">
          <button type="button" className="btn primary" onClick={() => void look()}>
            Try again
          </button>
        </div>
      </ScenePage>
    );
  }
  if (!invite || (already && !sending.busy)) {
    return (
      <main className="page scene-page joining">
        <Scene inRing={<TicketIcon />} />
        <div className="scene-form">
          <InviteSkeleton />
        </div>
      </main>
    );
  }

  if (!person && form) return <WelcomePage invite={invite} start={form} />;
  return (
    <ScenePage title={`Join ${invite.hqName}?`} {...bandScene(invite)}>
      <div className="invited-by">
        <PeopleIcon size={28} />
        <p>
          <b>{invite.invitedBy ? `${invite.invitedBy} invited you` : "You're invited"}</b>
          <small className="muted">{invite.members === 1 ? "1 member" : `${invite.members} members`}</small>
        </p>
      </div>
      <p>You'll see the band's gigs, songs and recordings, and can add your own.</p>
      {person ? (
        <div className="actions">
          <SendForm sending={sending} action={`Join ${invite.hqName}`} onSend={join} />
          <Link className="btn" to="/">
            Not now
          </Link>
        </div>
      ) : (
        <>
          <div className="actions">
            <button type="button" className="btn primary" onClick={() => setForm("signup")}>
              Sign up to join
            </button>
            <button type="button" className="btn" onClick={() => setForm("login")}>
              Log in to join
            </button>
          </div>
          <Note>Opened this inside Messenger or Facebook? Open it in Chrome or Safari first, or Google login may not work.</Note>
        </>
      )}
    </ScenePage>
  );
}

export default function JoinPage() {
  const { code } = useParams();
  return code === undefined ? <EnterCode /> : <Invite key={code} code={tidyInviteCode(code)} />;
}
