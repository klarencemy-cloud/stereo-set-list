import { useId, useRef, type InputHTMLAttributes, type ReactNode } from "react";
import { LIMITS, PASSWORD } from "../../shared/types";
import { api } from "../api";
import Note from "./Note";
import Outcome from "./Outcome";
import { KeyIcon, MailIcon } from "./Icons";
import ScenePage from "./ScenePage";
import { useBoxes, type Boxes, type Typed } from "./useBoxes";
import { useSend, type Sending } from "./useSend";

/* What the login screens (WelcomePage, EmailLinkPage, NamePage) are made of. */

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "name" | "id"> & {
  /** What is typed in every box of the screen, and which of it this one holds. */
  boxes: Boxes;
  name: keyof Typed;
  hint?: string;
  /** A box without a label is named by one elsewhere, which needs its `id`. */
} & ({ label: string; id?: string } | { label?: undefined; id: string });

export function Field({ boxes, name, label, hint, ...input }: FieldProps) {
  const own = useId();
  const id = input.id ?? own;
  return (
    <div className="field">
      {label && <label htmlFor={id}>{label}</label>}
      <input
        {...input}
        id={id}
        name={name}
        className="input"
        required
        aria-describedby={hint && `${id}-hint`}
        value={boxes.typed[name]}
        onChange={(e) => boxes.set({ [name]: e.target.value })}
      />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

/** "username": what a password manager keeps the password under. */
export function EmailField({ boxes }: { boxes: Boxes }) {
  return <Field boxes={boxes} name="email" label="Email" type="email" autoComplete="username" maxLength={LIMITS.email} />;
}

export function NewPasswordField({ boxes, label = "Password" }: { boxes: Boxes; label?: string }) {
  return <Field boxes={boxes} name="password" label={label} hint={`At least ${PASSWORD.min} characters.`} type="password" autoComplete="new-password" />;
}

/** A form with one button that sends it, and what came of that. */
export function SendForm({ sending, onSend, action, quiet, danger, waits = false, saidBelow, children }: {
  sending: Sending;
  /** Given the form, whose boxes `boxes.read` reads. */
  onSend: (form: HTMLFormElement) => void;
  action: string;
  /** Not the main thing to do here. */
  quiet?: boolean;
  /** It takes something away for good, or from others. */
  danger?: boolean;
  /** Something in the form isn't ready to be sent yet. */
  waits?: boolean;
  /** How it went is said under the button, not over it. */
  saidBelow?: boolean;
  children?: ReactNode;
}) {
  const errorId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const outcome = <Outcome sending={sending} errorId={errorId} under={saidBelow ? undefined : button} />;
  return (
    <form
      aria-describedby={sending.error ? errorId : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        if (!waits) onSend(e.currentTarget);
      }}
    >
      {children}
      {!saidBelow && outcome}
      <button ref={button} type="submit" className={danger ? "btn danger full" : quiet ? "btn" : "btn primary"} disabled={sending.busy || waits}>
        {action}
      </button>
      {saidBelow && outcome}
    </form>
  );
}

/** Something else to do here, that looks like a link. */
export function TextButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: string }) {
  return (
    <button type="button" className="text-button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  );
}

/** For someone who asked for an email that never comes: an address with an account gets none. */
export function HaveAccount({ onLogIn, disabled }: { onLogIn: () => void; disabled: boolean }) {
  return (
    <p>
      Already have an account? <TextButton disabled={disabled} onClick={onLogIn}>Log in</TextButton>
    </p>
  );
}

/** After signing up, or asking for a new link: `join` is the invite the link leads back to. */
export function CheckEmail({ email, join, onOtherEmail, onLogIn }: { email: string; join?: string; onOtherEmail: () => void; onLogIn?: () => void }) {
  const sending = useSend();
  return (
    <ScenePage
      title="Check your email"
      inRing={<MailIcon />}
      last={
        <>
          <TextButton disabled={sending.busy} onClick={onOtherEmail}>Use a different email</TextButton>
          {onLogIn && <HaveAccount disabled={sending.busy} onLogIn={onLogIn} />}
        </>
      }
    >
      <p>
        We sent a link to <strong>{email}</strong>. Open it to finish signing up.
      </p>
      <Note icon={<MailIcon />}>Nothing there? Look in Spam, or send it again.</Note>
      <SendForm
        quiet
        sending={sending}
        action="Send it again"
        onSend={() => void sending.send({ toDo: "send it again", work: () => api.auth.resend(email, join), says: "Sent again." })}
      />
    </ScenePage>
  );
}

/** Asks for a link to choose a new password. `title` and `line` say why, when it isn't that they forgot it. */
export function ForgotPassword({
  title = "Forgot your password?",
  line = "Enter your email and we'll send a link to choose a new one.",
  startEmail = "",
  onBack,
}: {
  title?: string;
  line?: string;
  startEmail?: string;
  onBack?: (email: string) => void;
}) {
  const boxes = useBoxes({ email: startEmail });
  const sending = useSend();
  return (
    <ScenePage
      title={title}
      inRing={<KeyIcon />}
      last={onBack && <TextButton disabled={sending.busy} onClick={() => onBack(boxes.typed.email)}>Back to log in</TextButton>}
    >
      <p className="muted">{line}</p>
      <SendForm
        sending={sending}
        action="Send the link"
        onSend={(form) => {
          const { email } = boxes.read(form);
          // The same words with or without an account: nobody can find out here who has one.
          void sending.send({ toDo: "send the link", work: () => api.auth.forgot(email), says: "If that email has an account, a link is on its way." });
        }}
      >
        <EmailField boxes={boxes} />
      </SendForm>
    </ScenePage>
  );
}
