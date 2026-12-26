import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ROLE_NAMES, type HqSummary, type Me } from "../../shared/hq";
import { SITE_NAME } from "../config";
import { firstLetter } from "../firstLetter";
import { CANT_SWITCH, goToHq } from "../hq";
import { chooseHq, takeChosenHq } from "../hqChoice";
import { useMe, useOpenHq } from "../me";
import { isOpenPage } from "../openPages";
import BottomSheet from "./BottomSheet";
import ChoiceLink from "./ChoiceLink";
import HqPhoto from "./HqPhoto";
import { BoltIcon, CalendarIcon, CheckIcon, ChevronDownIcon, DiscIcon, KeyIcon, NoteIcon, PeopleIcon, PlusIcon, SlidersIcon, TicketIcon } from "./Icons";
import Note from "./Note";

/** Between logging in and Tools, which needs no login. */
function LoggedOutLink() {
  return isOpenPage(useLocation().pathname) ? (
    <Link className="btn primary topbar-end" to="/">
      Log in
    </Link>
  ) : (
    <Link className="text-button topbar-end" to="/tools">
      <SlidersIcon size={18} />
      Tools
    </Link>
  );
}

/** One Main menu: fixed to the bottom of a phone, in the top bar on wide screens. */
function MainMenu() {
  return (
    <nav className="bottom-nav" aria-label="Main">
      <NavLink to="/" end>
        <span className="nav-icon">
          <TicketIcon size={21} />
        </span>
        <span>Gigs</span>
      </NavLink>
      <NavLink to="/calendar">
        <span className="nav-icon">
          <CalendarIcon size={21} />
        </span>
        <span>Calendar</span>
      </NavLink>
      <NavLink to="/songs">
        <span className="nav-icon">
          <NoteIcon size={21} />
        </span>
        <span>Songs</span>
      </NavLink>
      <NavLink to="/tracks">
        <span className="nav-icon">
          <DiscIcon size={21} />
        </span>
        <span className="nav-short">Originals</span>
        <span className="nav-long">Original Songs</span>
      </NavLink>
      <NavLink to="/tools">
        <span className="nav-icon">
          <SlidersIcon size={21} />
        </span>
        <span>Tools</span>
      </NavLink>
    </nav>
  );
}

function HqList({ me, open, error, onChoose, onClose }: { me: Me; open: HqSummary; error: string; onChoose: (hq: HqSummary) => void; onClose: () => void }) {
  // A deleted one is of use only to who can bring it back.
  const listed = me.hqs.filter((hq) => !hq.deleted || hq.deleted.canRestore);
  return (
    <BottomSheet title="Switch HQ" className="hq-list" onClose={onClose}>
      <Note kind="bad">{error}</Note>
      <div className="choice-list">
        {listed.map((hq) => (
          <button key={hq.id} type="button" className="choice" aria-current={hq.id === open.id ? "true" : undefined} onClick={() => onChoose(hq)}>
            <HqPhoto hq={hq} shape="round" />
            <span className="choice-text">
              <b>{hq.name}</b>
              <small>{hq.deleted ? "Deleted" : ROLE_NAMES[hq.role]}</small>
            </span>
            {hq.id === open.id && <CheckIcon size={20} />}
          </button>
        ))}
      </div>
      <div className="choice-list">
        <ChoiceLink to="/hq/new" icon={<PlusIcon size={20} />} title="Create an HQ" onClick={onClose} />
        <ChoiceLink to="/join" icon={<KeyIcon size={20} />} title="Join with a code" onClick={onClose} />
        <ChoiceLink to="/hq" icon={<PeopleIcon size={20} />} title="Members and invite" line={open.name} onClick={onClose} />
      </div>
    </BottomSheet>
  );
}

function HqSwitcher({ me, hq }: { me: Me; hq: HqSummary }) {
  const [listOpen, setListOpen] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const { pathname, state } = useLocation();

  function choose({ id }: HqSummary) {
    setListOpen(false);
    if (id === hq.id) return;
    navigate("/", { replace: pathname === "/", state: chooseHq(id) });
  }

  useEffect(() => {
    const id = takeChosenHq(state);
    if (!id || goToHq(id)) return;
    setError(CANT_SWITCH);
    setListOpen(true);
  }, [state]);

  function openList() {
    setError("");
    setListOpen(true);
  }

  return (
    <>
      <button type="button" className="hq-button" aria-label={`${hq.name}. Switch HQ`} aria-haspopup="dialog" aria-expanded={listOpen} onClick={openList}>
        <HqPhoto hq={hq} shape="round" />
        <span className="hq-button-name">{hq.name}</span>
        <ChevronDownIcon size={18} />
      </button>
      {/* Outside the bar: in it, whatever floats over the bar would lie over the sheet too. */}
      {listOpen && createPortal(<HqList me={me} open={hq} error={error} onChoose={choose} onClose={() => setListOpen(false)} />, document.body)}
    </>
  );
}

export default function TopBar() {
  const { state } = useMe();
  const hq = useOpenHq();
  const me = state.is === "in" && state.me.displayName ? state.me : null;
  return (
    <header className="topbar">
      {me && hq ? (
        <>
          <HqSwitcher me={me} hq={hq} />
          <MainMenu />
        </>
      ) : (
        <div className="topbar-brand">
          <span className="topbar-logo" role="img" aria-label="Stereobloc">
            <BoltIcon size={34} />
          </span>
          <span>{SITE_NAME}</span>
        </div>
      )}
      {me && (
        <Link className="account-link topbar-end" to="/account" aria-label="Account">
          <span>{firstLetter(me.displayName)}</span>
        </Link>
      )}
      {state.is === "out" && <LoggedOutLink />}
    </header>
  );
}
