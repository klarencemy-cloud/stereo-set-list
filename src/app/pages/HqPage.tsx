import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { INVITE_TIME, RESTORE_TIME, ROLE_NAMES, can, canRemove, hqChoices, type HqChoice, type HqDetails, type Role } from "../../shared/hq";
import { LIMITS } from "../../shared/types";
import { ApiError, api } from "../api";
import ActionSheet from "../components/ActionSheet";
import { ChoiceButton } from "../components/ChoiceLink";
import { CoverButtons } from "../components/GigCover";
import HqPhoto, { PHOTO_HINT } from "../components/HqPhoto";
import { CopyIcon } from "../components/Icons";
import { Field, TextButton } from "../components/LoginParts";
import Outcome from "../components/Outcome";
import { HqSkeleton } from "../components/Skeleton";
import { useBoxes } from "../components/useBoxes";
import { useOnline } from "../components/useOnline";
import { usePageTitle } from "../components/usePageTitle";
import { usePageSend } from "../components/usePageSend";
import { usePickedPhoto } from "../components/usePickedPhoto";
import { useSend, type Sending } from "../components/useSend";
import { asUs, lookAtMe, mayHaveWorked, useSure } from "../components/useSure";
import { Told, explain } from "../noSignal";
import { firstLetter } from "../firstLetter";
import { formatSoon, nextMidnight } from "../formatDate";
import { currentHqId } from "../hq";
import { hqChanged, hqEnded, useOpenHq } from "../me";
import Note from "../components/Note";
import OfflineNote from "../components/OfflineNote";

type Member = HqDetails["members"][number];
type Invite = NonNullable<HqDetails["invite"]>;
/** The part of the page an action belongs to: how it went is said there. */
type Part = "photo" | "invite" | "members" | "hq";
type Sheet = { asks: "invite" | HqChoice } | { asks: "manage" | "remove"; id: string };

interface Change {
  part: Part;
  /** After "You need a connection to". */
  toDo: string;
  work: () => Promise<HqDetails>;
  /** Whether the HQ is as this change makes it, for when its answer is lost. */
  done: (now: HqDetails) => boolean;
  says?: string;
}

function choicesFor(role: Role, member: Member) {
  const others = !member.isYou && member.role !== "owner";
  return {
    makeAdmin: others && member.role === "member" && can(role, "makeAdmin"),
    takeAdmin: others && member.role === "admin" && can(role, "takeAdmin"),
    remove: others && canRemove(role, member.role),
  };
}
const canManage = (role: Role, member: Member) => Object.values(choicesFor(role, member)).some(Boolean);

const workingInvite = (invite: Invite | null, now: number) => (invite && Date.parse(invite.expiresAt) > now ? invite : null);

/** Whether a sheet still has something to ask, with the HQ as it is now. */
function stillAsks(sheet: Sheet, { role, members, invite }: HqDetails): boolean {
  switch (sheet.asks) {
    case "invite":
      return !!workingInvite(invite, Date.now());
    case "rename":
    case "handOver":
    case "leave":
    case "delete":
      return hqChoices(role).includes(sheet.asks);
    default: {
      const member = members.find((m) => m.id === sheet.id);
      return !!member && (sheet.asks === "remove" ? choicesFor(role, member).remove : canManage(role, member));
    }
  }
}

/** The time now, drawn again when `ends` comes and when a day begins. */
function useNowUntil(ends: string | undefined): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!ends) return;
    const look = () => setNow(Date.now());
    const wait = Math.min(Date.parse(ends), nextMidnight(Date.now())) - Date.now();
    const timer = wait >= 0 ? setTimeout(look, wait + 1) : undefined;
    // A phone that slept can be behind with its timers.
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [ends, now]);
  return now;
}

function InviteBlock({ invite, now, sending, onSend, onNew, onCancel, children }: {
  invite: Invite | null;
  now: number;
  sending: Sending;
  onSend: Sending["send"];
  onNew: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const link = useRef<HTMLParagraphElement>(null);
  const code = useRef<HTMLParagraphElement>(null);

  if (!invite) {
    return (
      <>
        <p>An invite is a link and a code that work for {INVITE_TIME}.</p>
        <button type="button" className="btn primary big" disabled={sending.busy} onClick={onNew}>
          Create an invite
        </button>
        {children}
      </>
    );
  }

  const address = `${location.origin}/join/${invite.code}`;
  const copy = (what: "link" | "code") => {
    const [text, shown] = what === "link" ? [address, link] : [invite.code, code];
    void onSend({
      toDo: "copy it",
      work: async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          if (shown.current) getSelection()?.selectAllChildren(shown.current);
          throw new Told(
            what === "link"
              ? "Copying is blocked here. The link is selected, so you can copy it by hand."
              : "Copying is blocked here. The code is selected, so you can copy it by hand.",
          );
        }
      },
      says: what === "link" ? "Link copied" : "Code copied",
      explain,
    });
  };
  return (
    <>
      <p>Send the link or the code. Anyone who has it can join until {formatSoon(invite.expiresAt, now)}.</p>
      <div className="invite-copy">
        <p className="invite-link" ref={link}>{address}</p>
        <button type="button" className="btn primary" disabled={sending.busy} onClick={() => copy("link")}>
          <CopyIcon size={18} />
          Copy link
        </button>
        <p className="invite-code" ref={code}>{invite.code}</p>
        <button type="button" className="btn" disabled={sending.busy} onClick={() => copy("code")}>
          Copy code
        </button>
      </div>
      {children}
      <div className="invite-other">
        <TextButton disabled={sending.busy} onClick={onNew}>New invite</TextButton>
        <TextButton disabled={sending.busy} onClick={onCancel}>Cancel invite</TextButton>
      </div>
    </>
  );
}

function Person({ member }: { member: Member }) {
  const role = ROLE_NAMES[member.role];
  return (
    <>
      <span className="choice-icon" aria-hidden="true">{firstLetter(member.name)}</span>
      <span className="choice-text">
        <b>{member.name}</b> <small>{member.isYou ? `You, ${role.toLowerCase()}` : role}</small>
      </span>
    </>
  );
}

function RenameSheet({ name, sending, onSave, onClose }: { name: string; sending: Sending; onSave: (name: string) => void; onClose: () => void }) {
  const boxes = useBoxes({ hqName: name });
  const typed = boxes.typed.hqName.trim();
  return (
    <ActionSheet title="Rename HQ" sending={sending} action={{ label: "Save", waits: !typed || typed === name, onSend: () => onSave(typed) }} onClose={onClose}>
      <Field boxes={boxes} name="hqName" label="HQ name" maxLength={LIMITS.hqName} autoComplete="off" />
    </ActionSheet>
  );
}

/** A name as it is shown: the page draws a run of spaces as one. */
const asShown = (name: string) => name.trim().replace(/\s+/g, " ");

function DeleteSheet({ hq, sending, onDelete, onClose }: { hq: HqDetails; sending: Sending; onDelete: () => void; onClose: () => void }) {
  const boxes = useBoxes();
  const same = asShown(boxes.typed.hqName) === asShown(hq.name);
  const who = hq.members.length > 1 ? `All ${hq.members.length} members lose` : "You lose";
  return (
    <ActionSheet
      title={`Delete ${hq.name}?`}
      text={`${who} its gigs, songs and recordings. The owner or an admin can bring it back for ${RESTORE_TIME}.`}
      sending={sending}
      action={{ label: "Delete HQ", danger: true, waits: !same, onSend: onDelete }}
      onClose={onClose}
    >
      <Field boxes={boxes} name="hqName" label={`Type ${hq.name} to delete it`} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
    </ActionSheet>
  );
}

function HandOverSheet({ hq, sending, onHandOver, onClose }: { hq: HqDetails; sending: Sending; onHandOver: (to: Member) => void; onClose: () => void }) {
  const others = hq.members.filter((m) => !m.isYou);
  const [picked, setPicked] = useState(others.length === 1 ? others[0].id : "");
  const to = others.find((m) => m.id === picked);
  const title = `Hand over ${hq.name}`;
  if (others.length === 0) {
    // The same question with nobody to choose, so it keeps its Cancel.
    return (
      <ActionSheet title={title} text="Nobody else is in this HQ yet." sending={sending} onClose={onClose} />
    );
  }
  return (
    <ActionSheet
      title={title}
      text="The new owner has the final say on admins and can hand the HQ over. You stay as an admin."
      sending={sending}
      action={{ label: "Hand over", waits: !to, onSend: () => to && onHandOver(to) }}
      onClose={onClose}
    >
      <div className="choice-list" role="radiogroup" aria-label="New owner">
        {others.map((member) => (
          <label key={member.id} className="choice">
            <Person member={member} />
            <input type="radio" name="newOwner" checked={member.id === picked} onChange={() => setPicked(member.id)} />
          </label>
        ))}
      </div>
    </ActionSheet>
  );
}

function ManageSheet({ member, role, sending, onRole, onRemove, onClose }: {
  member: Member;
  role: Role;
  sending: Sending;
  onRole: (role: "admin" | "member") => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { makeAdmin, takeAdmin, remove } = choicesFor(role, member);
  const choice = makeAdmin
    ? {
        text: "Admins can rename and delete the HQ, change its cover photo, remove members and add other admins.",
        action: { label: "Make admin", onSend: () => onRole("admin") },
      }
    : takeAdmin
      ? {
          text: `If you take admin away, ${member.name} stays in the HQ as a member.`,
          action: { label: "Take admin away", quiet: true, onSend: () => onRole("member") },
        }
      : {};
  return (
    <ActionSheet
      title={member.name}
      heading={<h2 className="choice"><Person member={member} /></h2>}
      {...choice}
      sending={sending}
      more={
        remove && (
          <button type="button" className="btn danger" disabled={sending.busy} onClick={onRemove}>
            Remove from HQ
          </button>
        )
      }
      onClose={onClose}
    />
  );
}

export default function HqPage() {
  const id = currentHqId()!;
  const known = useOpenHq();
  const [hq, setHq] = useState<HqDetails | null>(null);
  usePageTitle(hq?.name ?? known?.name);
  const reading = useSend();
  const { photo, reading: readingPhoto, pick, setReading } = usePickedPhoto();
  /** The picked photo shows in place of the stored one while it is sent. */
  const [previews, setPreviews] = useState(false);
  // A photo being read is sent as soon as it is ready: nothing else may be on its way then.
  const page = usePageSend<Part, Sheet>({
    waiting: readingPhoto,
    // One that asks for something this person can't do any more closes, and the page says why.
    stillAsks: (open) => !!hq && stillAsks(open, hq),
  });
  const { sending, sheet, ask, closeSheet, heading } = page;
  const sure = useSure();
  const online = useOnline();
  const now = useNowUntil(hq?.invite?.expiresAt);
  const invite = workingInvite(hq?.invite ?? null, now);

  /** Counts the reads and the answers to changes. A read that isn't the latest of them says nothing new. */
  const latest = useRef(0);
  const show = useCallback((next: HqDetails) => {
    latest.current++;
    setHq(next);
    hqChanged(next);
  }, []);
  const read = useCallback(async () => {
    const mine = ++latest.current;
    const next = await api.hq.get(id);
    if (mine === latest.current) show(next);
    return next;
  }, [id, show]);

  const load = () => void reading.send({ toDo: "see your HQ", work: async () => void (await read()) });
  const loadLatest = useRef(load);
  loadLatest.current = load;
  // Again by itself once the signal is back.
  useEffect(() => {
    if (!hq) loadLatest.current();
  }, [online, hq]);

  /** Says in `where` how `work` went. After a refusal the HQ is read again: it isn't as this page had it. */
  async function send(where: Part, what: Parameters<Sending["send"]>[0]): Promise<void> {
    await page.send(where, {
      explain,
      ...what,
      work: async () => {
        try {
          return await what.work();
        } catch (e) {
          if (e instanceof ApiError && !mayHaveWorked(e)) void read().catch(() => {});
          throw e;
        }
      },
    });
  }

  async function change({ part: where, toDo, work, done, says }: Change): Promise<void> {
    await send(where, {
      toDo,
      says,
      work: async () => {
        const next = await sure(work, async () => {
          const seen = await read();
          return done(seen) ? seen : null;
        });
        show(next);
      },
    });
  }

  function end(how: "left" | "deleted", toDo: string, work: () => Promise<void>) {
    void send("hq", {
      toDo,
      work: async () => {
        await sure(
          () => work().then(() => true),
          async () => {
            const mine = (await lookAtMe()).hqs.find((one) => one.id === id);
            // Deleted by someone else meanwhile, it has ended for who was leaving too.
            return !mine || !!mine.deleted || null;
          },
        );
        hqEnded(id, how);
        return "leaving";
      },
    });
  }

  if (!hq) {
    return (
      <main className="page wide-page hq-page">
        <OfflineNote loaded={!reading.error} />
        {known && !reading.error ? (
          <HqSkeleton hq={known} />
        ) : (
          <>
            <h1>{known?.name ?? "HQ"}</h1>
            <Note kind="bad" action={<button type="button" className="btn" onClick={load}>Try again</button>}>
              {reading.error}
            </Note>
          </>
        )}
      </main>
    );
  }

  const member = sheet && "id" in sheet ? hq.members.find((m) => m.id === sheet.id) : undefined;
  const choices: Record<HqChoice, { title: string; line: string; danger?: boolean }> = {
    rename: { title: "Rename HQ", line: hq.name },
    handOver: { title: "Hand over", line: "Make another member the owner" },
    leave: { title: "Leave this HQ", line: "What you added stays with the band", danger: true },
    delete: { title: "Delete HQ", line: `You can bring it back for ${RESTORE_TIME}`, danger: true },
  };
  const outcome = (where: Part) => <Outcome sending={page.at(where)} />;

  const newInvite = () => {
    const before = hq.invite?.code;
    void change({
      part: "invite",
      toDo: "make an invite",
      work: () => api.hq.newInvite(id),
      done: (next) => !!next.invite && next.invite.code !== before,
      says: "New invite ready",
    });
  };
  const cancelInvite = () =>
    void change({
      part: "invite",
      toDo: "cancel the invite",
      work: () => api.hq.endInvite(id),
      done: (next) => !next.invite,
      says: "Invite cancelled. The link and code no longer work.",
    });
  const rename = (name: string) =>
    void change({ part: "hq", toDo: "rename the HQ", work: () => api.hq.update(id, { name }), done: (next) => next.name === name, says: "Saved" });
  const setCover = async (blob: Blob | null) => {
    let cover = "";
    if (blob) {
      pick(blob);
      setPreviews(true);
    }
    await change({
      part: "photo",
      toDo: "change the photo",
      work: async () => {
        if (blob) cover = await api.uploadCover(blob, id);
        return asUs(() => api.hq.update(id, { cover }));
      },
      done: (next) => (blob ? cover !== "" && next.cover === cover : !next.cover),
      says: blob ? "Photo saved" : "Photo removed",
    });
    // The stored one shows once it is there: the new one, or the old one when it couldn't be changed. The picked photo
    // isn't removed, which would take its address away while the banner still draws it.
    setPreviews(false);
  };
  const setRole = ({ id: personId, name }: Member, role: "admin" | "member") =>
    void change({
      part: "members",
      toDo: "change that",
      work: () => api.hq.setRole(id, personId, role),
      done: (next) => next.members.some((m) => m.id === personId && m.role === role),
      says: role === "admin" ? `${name} is now an admin` : `${name} is now a member`,
    });
  const removeMember = ({ id: personId, name }: Member) =>
    void change({
      part: "members",
      toDo: `remove ${name}`,
      work: () => api.hq.removeMember(id, personId),
      done: (next) => !next.members.some((m) => m.id === personId),
      says: `${name} was removed`,
    });
  const handOver = ({ id: personId, name }: Member) =>
    void change({
      part: "hq",
      toDo: "hand over the HQ",
      work: () => api.hq.makeOwner(id, personId),
      done: (next) => next.members.some((m) => m.id === personId && m.role === "owner"),
      says: `${name} is now the owner`,
    });

  return (
    <main className="page wide-page hq-page">
      <OfflineNote />
      <div className="hq-columns">
        <div>
          <HqPhoto hq={hq} shape="banner" src={previews ? photo?.url : undefined} />
          <div className="hq-head">
            <div>
              <h1 ref={heading} tabIndex={-1}>{hq.name}</h1>
              <p className="muted">{hq.members.length === 1 ? "1 member" : `${hq.members.length} members`}</p>
            </div>
            {can(hq.role, "changeCover") && (
              <div className="hq-photo-buttons">
                <CoverButtons
                  hasPhoto={!!hq.cover}
                  busy={sending.busy}
                  onPicked={(blob) => void setCover(blob)}
                  onRemove={() => void setCover(null)}
                  onReading={setReading}
                  onError={(problem) => page.refuse("photo", problem)}
                />
                <small className="muted">{PHOTO_HINT}</small>
              </div>
            )}
          </div>
          {outcome("photo")}
          <section className="invite deep">
            <h2>Invite the band</h2>
            <InviteBlock
              invite={invite}
              now={now}
              sending={sending}
              onSend={(what) => send("invite", what)}
              onNew={() => (invite ? ask("invite", { asks: "invite" }) : newInvite())}
              onCancel={cancelInvite}
            >
              {outcome("invite")}
            </InviteBlock>
          </section>
        </div>
        <div>
          <section>
            <h2>Members</h2>
            <div className="list">
              {hq.members.map((m) => (
                <div key={m.id} className="choice member">
                  <Person member={m} />
                  {canManage(hq.role, m) && (
                    <button type="button" className="btn" aria-label={`Manage ${m.name}`} disabled={sending.busy} onClick={() => ask("members", { asks: "manage", id: m.id })}>
                      Manage
                    </button>
                  )}
                </div>
              ))}
            </div>
            {outcome("members")}
          </section>
          <section>
            <h2>This HQ</h2>
            <div className="list">
              {hqChoices(hq.role).map((asks) => (
                <ChoiceButton key={asks} {...choices[asks]} disabled={sending.busy} onClick={() => ask("hq", { asks })} />
              ))}
            </div>
            {outcome("hq")}
          </section>
        </div>
      </div>

      {sheet?.asks === "invite" && (
        <ActionSheet
          title="Make a new invite?"
          text="The current link and code stop working straight away."
          sending={sending}
          action={{ label: "Make a new invite", onSend: newInvite }}
          onClose={closeSheet}
        />
      )}
      {sheet?.asks === "rename" && <RenameSheet name={hq.name} sending={sending} onSave={rename} onClose={closeSheet} />}
      {sheet?.asks === "handOver" && <HandOverSheet hq={hq} sending={sending} onHandOver={handOver} onClose={closeSheet} />}
      {sheet?.asks === "delete" && (
        <DeleteSheet hq={hq} sending={sending} onDelete={() => end("deleted", "delete the HQ", () => api.hq.delete(id, hq.name))} onClose={closeSheet} />
      )}
      {sheet?.asks === "leave" && (
        <ActionSheet
          title={`Leave ${hq.name}?`}
          text="You lose access to its gigs, songs and recordings. What you added stays with the band. To come back, you need a new invite."
          sending={sending}
          action={{ label: "Leave", danger: true, onSend: () => end("left", "leave", () => api.hq.leave(id)) }}
          onClose={closeSheet}
        />
      )}
      {sheet?.asks === "manage" && member && (
        <ManageSheet
          member={member}
          role={hq.role}
          sending={sending}
          onRole={(role) => setRole(member, role)}
          onRemove={() => ask("members", { asks: "remove", id: member.id })}
          onClose={closeSheet}
        />
      )}
      {sheet?.asks === "remove" && member && (
        <ActionSheet
          title={`Remove ${member.name}?`}
          text={`${member.name} loses access to ${hq.name}. What they added stays.${invite ? " The current invite stops working too." : ""}`}
          sending={sending}
          action={{ label: `Remove ${member.name}`, danger: true, onSend: () => removeMember(member) }}
          onClose={closeSheet}
        />
      )}
    </main>
  );
}
