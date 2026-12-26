import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { tidyInviteCode } from "../../shared/hq";
import { canBePassword, PASSWORD_PROBLEM } from "../../shared/password";
import { ApiError, api } from "../api";
import { finishLogin } from "../finishLogin";
import { useMe } from "../me";
import { KeyIcon, MailIcon } from "../components/Icons";
import { CheckEmail, EmailField, ForgotPassword, HaveAccount, NewPasswordField, SendForm, TextButton } from "../components/LoginParts";
import ScenePage from "../components/ScenePage";
import { useBoxes } from "../components/useBoxes";
import { useNewViewFocus } from "../components/useNewViewFocus";
import { useSend } from "../components/useSend";
import type { LoginState } from "./WelcomePage";

const LINK_ENDED = "This link has ended";

/** The two pages that links in emails open. */
const PAGES = {
  "/confirm": {
    title: "Finish signing up",
    line: "Type the password you want to use.",
    label: "Password",
    action: "Finish signing up",
    toDo: "finish signing up",
    icon: <MailIcon />,
    use: (token: string, password: string) => api.auth.confirm(token, password),
  },
  "/new-password": {
    title: "Choose a new password",
    line: "",
    label: "New password",
    action: "Save and log in",
    toDo: "save your new password",
    icon: <KeyIcon />,
    use: (token: string, password: string) => api.auth.reset(token, password),
  },
};

/** What the link carries is a key to someone's login: it goes to our own site, when the button is pressed, and nowhere else. */
function EmailLink({ path, search }: { path: keyof typeof PAGES; search: string }) {
  const page = PAGES[path];
  const params = new URLSearchParams(search);
  const token = params.get("token_hash");
  const join = tidyInviteCode(params.get("join") ?? "") ?? undefined;
  const to = join ? `/join/${join}` : "/";

  const [view, setView] = useState<"password" | "ended" | "usedUp" | "check" | "forgot">(token ? "password" : "ended");
  const boxes = useBoxes();
  const { email } = boxes.typed;
  /** An earlier press may have reached the site and used the link, whatever came back. */
  const [mayBeUsedUp, setMayBeUsedUp] = useState(false);
  const sending = useSend();
  const navigate = useNavigate();
  const { is } = useMe().state;
  // Someone logged in, as whoever, has no login form to go to.
  const toLogIn = is === "out" ? (typed: string) => navigate(to, { state: { email: typed } satisfies LoginState }) : undefined;
  useNewViewFocus(view);

  function finish(form: HTMLFormElement) {
    const { password } = boxes.read(form);
    if (!canBePassword(password)) return sending.refuse(PASSWORD_PROBLEM);
    // Then nothing leaves the phone, and the link is as good as before.
    const noSignal = !navigator.onLine;
    void sending.send({
      toDo: page.toDo,
      work: async () => {
        await page.use(token!, password);
        return finishLogin(to);
      },
      explain: (e) => {
        if (!(e instanceof ApiError)) return undefined;
        if (e.code === "link-ended") {
          setView(mayBeUsedUp ? "usedUp" : "ended");
          return null;
        }
        const answerLost = e.status === 0 && !noSignal;
        if (answerLost || e.status >= 500) setMayBeUsedUp(true);
        if (e.status < 500) return undefined;
        return "Something went wrong, and this link may be used up. If it fails again, use \"Forgot password?\" below to get a new one.";
      },
    });
  }

  if (view === "forgot") return <ForgotPassword onBack={toLogIn} />;
  if (path === "/new-password" && view !== "password") return <ForgotPassword title={LINK_ENDED} onBack={toLogIn} />;
  // Signed up already, as far as anyone can tell: another link to finish that would never come.
  if (view === "usedUp") {
    return (
      <ForgotPassword
        title={LINK_ENDED}
        line="You may already be signed up. Enter your email and we'll send a link to set your password."
        onBack={toLogIn}
      />
    );
  }
  if (is === "in" && view !== "password") {
    return (
      <ScenePage title={LINK_ENDED} inRing={<MailIcon />}>
        <p>You're already logged in.</p>
        <div className="actions">
          <Link className="btn primary" to={to}>
            Open the site
          </Link>
        </div>
      </ScenePage>
    );
  }
  if (view === "check") {
    return <CheckEmail email={email} join={join} onOtherEmail={() => setView("ended")} onLogIn={toLogIn && (() => toLogIn(email))} />;
  }
  if (view === "ended") {
    return (
      <ScenePage title={LINK_ENDED} inRing={<MailIcon />}>
        <p className="muted">Enter your email and we'll send a new one.</p>
        <SendForm
          sending={sending}
          action="Send the link"
          onSend={(form) => {
            const typed = boxes.read(form);
            void sending.send({
              toDo: "send the link",
              work: async () => {
                await api.auth.resend(typed.email, join);
                setView("check");
              },
            });
          }}
        >
          <EmailField boxes={boxes} />
        </SendForm>
        {toLogIn && (
          <div className="scene-last">
            <HaveAccount disabled={sending.busy} onLogIn={() => toLogIn(email)} />
          </div>
        )}
      </ScenePage>
    );
  }
  return (
    <ScenePage title={page.title} inRing={page.icon}>
      {page.line && <p>{page.line}</p>}
      <SendForm sending={sending} action={page.action} onSend={finish}>
        <NewPasswordField boxes={boxes} label={page.label} />
      </SendForm>
      {mayBeUsedUp && (
        <div className="scene-last">
          <TextButton disabled={sending.busy} onClick={() => setView("forgot")}>Forgot password?</TextButton>
        </div>
      )}
    </ScenePage>
  );
}

export default function EmailLinkPage() {
  const { pathname, search } = useLocation();
  const path = pathname === "/confirm" ? pathname : "/new-password";
  return <EmailLink key={path} path={path} search={search} />;
}
