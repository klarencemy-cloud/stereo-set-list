import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { canBePassword, PASSWORD_PROBLEM } from "../../shared/password";
import { LIMITS } from "../../shared/types";
import { ApiError, api, googleLoginUrl } from "../api";
import { finishLogin } from "../finishLogin";
import { needConnection } from "../noSignal";
import HqPhoto from "../components/HqPhoto";
import { BoltIcon, GoogleIcon } from "../components/Icons";
import Note from "../components/Note";
import { CheckEmail, EmailField, Field, ForgotPassword, NewPasswordField, SendForm, TextButton } from "../components/LoginParts";
import PrivacyLink from "../components/PrivacyLink";
import ScenePage from "../components/ScenePage";
import { useBoxes } from "../components/useBoxes";
import { useNewViewFocus } from "../components/useNewViewFocus";
import { useSend } from "../components/useSend";

/** What a page that sends someone here to log in passes along, out of the address: the email they just typed. */
export type LoginState = { email: string } | null;

type View = "login" | "signup" | "check" | "forgot";

/** What `?login=` in the address may say: Tools' "Sign up", or the site after Google said no. */
const LOGIN_PARAM = "login";

/**
 * Where logging in leads: the address that is open, which is what they came for, or Tools when they went there while the
 * login request was on its way. Going there later, while finishLogin asks who this is, isn't seen.
 */
function afterLogin(): string {
  const here = new URL(location.href);
  if (here.pathname === "/forgot") return "/";
  // Only then: setting it writes the rest of the address anew.
  if (here.searchParams.has(LOGIN_PARAM)) here.searchParams.delete(LOGIN_PARAM);
  // Whole, or a path that starts with "//" would name another site.
  return here.href;
}

/** The invite that was opened. `photo` is the address of the band's, "" without one. */
interface OpenInvite {
  code: string;
  hqName: string;
  photo: string;
}

/** Log in, sign up, and what goes with them. */
export default function WelcomePage({ invite, start }: { invite?: OpenInvite; start?: "login" | "signup" }) {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const passed = state as LoginState;
  const asked = new URLSearchParams(search).get(LOGIN_PARAM);
  const [view, setView] = useState<View>(() => start ?? (pathname === "/forgot" ? "forgot" : asked === "signup" ? "signup" : "login"));
  const boxes = useBoxes(passed ?? {});
  const sending = useSend(asked === "google-failed" ? "Google login didn't work. Try again, or use your email." : "");

  useNewViewFocus(view);

  // Once it is in its box: the browser keeps it with the address, also for whoever uses this phone next.
  useEffect(() => {
    if (passed) navigate({ pathname, search, hash }, { replace: true, state: null });
  }, [passed]);

  function show(next: View) {
    sending.refuse("");
    setView(next);
  }

  function logIn(form: HTMLFormElement) {
    const { email, password } = boxes.read(form);
    void sending.send({
      toDo: "log in",
      work: async () => {
        await api.auth.login(email, password);
        return finishLogin(afterLogin());
      },
      explain: (e) => {
        if (!(e instanceof ApiError) || e.code !== "unconfirmed") return undefined;
        setView("check");
        return null;
      },
    });
  }

  function signUp(form: HTMLFormElement) {
    const { email, password, displayName } = boxes.read(form);
    if (!canBePassword(password)) return sending.refuse(PASSWORD_PROBLEM);
    void sending.send({
      toDo: "sign up",
      work: async () => {
        await api.auth.signup({ email, password, displayName, join: invite?.code });
        setView("check");
      },
    });
  }

  if (view === "check") {
    return <CheckEmail email={boxes.typed.email} join={invite?.code} onOtherEmail={() => show("signup")} onLogIn={() => show("login")} />;
  }
  if (view === "forgot") {
    return (
      <ForgotPassword
        startEmail={boxes.typed.email}
        onBack={(email) => {
          boxes.set({ email });
          show("login");
        }}
      />
    );
  }

  const signingUp = view === "signup";
  return (
    <ScenePage title={signingUp ? "Sign up" : "Log in"} intro="Your band's gigs, songs and recordings in one place." inRing={<BoltIcon />}>
      {invite && (
        <Note icon={<HqPhoto hq={{ name: invite.hqName, cover: "" }} shape="round" src={invite.photo} />}>
          You're joining <strong>{invite.hqName}</strong>. Log in or sign up and you're in.
        </Note>
      )}
      <div className="seg" role="group" aria-label="Log in or sign up">
        {([["login", "Log in"], ["signup", "Sign up"]] as const).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={view === key} disabled={sending.busy} onClick={() => show(key)}>
            {label}
          </button>
        ))}
      </div>
      <a
        className="btn"
        href={googleLoginUrl(invite?.code)}
        onClick={(e) => {
          if (navigator.onLine) return;
          e.preventDefault();
          sending.refuse(needConnection("log in"));
        }}
      >
        <GoogleIcon />
        Continue with Google
      </a>
      <div className="or">or</div>
      <SendForm key={view} sending={sending} action={signingUp ? "Sign up" : "Log in"} onSend={signingUp ? signUp : logIn}>
        {signingUp && (
          <Field
            boxes={boxes}
            name="displayName"
            label="Display name"
            hint="Your bandmates see this name, never your email."
            autoComplete="nickname"
            maxLength={LIMITS.displayName}
          />
        )}
        <EmailField boxes={boxes} />
        {signingUp ? (
          <NewPasswordField boxes={boxes} />
        ) : (
          <>
            <Field boxes={boxes} name="password" label="Password" type="password" autoComplete="current-password" />
            <TextButton disabled={sending.busy} onClick={() => show("forgot")}>Forgot password?</TextButton>
          </>
        )}
      </SendForm>
      <div className="scene-last">
        <PrivacyLink />
      </div>
    </ScenePage>
  );
}
