import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { ROLE_NAMES, type HqSummary, type Me } from "../../shared/hq";
import { SITE_NAME } from "../config";
import { firstLetter } from "../firstLetter";
import { CANT_SWITCH, goToHq } from "../hq";
import { chooseHq, takeChosenHq } from "../hqChoice";
import { useMe, useOpenHq } from "../me";
import { isOpenPage } from "../openPages";
import ChoiceLink from "./ChoiceLink";
import HqPhoto from "./HqPhoto";
import { CalendarIcon, CheckIcon, ChevronDownIcon, DiscIcon, KeyIcon, NoteIcon, PeopleIcon, PlusIcon, SlidersIcon, TicketIcon } from "./Icons";
import SheetTitle from "./SheetTitle";
import { usePanelFocus } from "./usePanelFocus";
import Note from "./Note";

/** Between logging in and Tools, which needs no login. */
function LoggedOutLink() {
  return isOpenPage(useLocation().pathname) ? (
    <Link className="btn topbar-end" to="/">
      Log in
    </Link>
  ) : (
    <Link className="text-button topbar-end" to="/tools">
      <SlidersIcon size={18} />
      Tools
    </Link>
  );
}

/** One Main menu: a tab bar fixed to the bottom on phones, the top menu beside the HQ on wide screens. */
function MainMenu() {
  return (
    <nav className="bottom-nav" aria-label="Main">
      <NavLink to="/" end>
        <TicketIcon />
        <span>Gigs</span>
      </NavLink>
      <NavLink to="/calendar">
        <CalendarIcon />
        <span>Calendar</span>
      </NavLink>
      <NavLink to="/songs">
        <NoteIcon />
        <span>Songs</span>
      </NavLink>
      <NavLink to="/tracks">
        <DiscIcon />
        <span className="nav-short">Originals</span>
        <span className="nav-long">Original Songs</span>
      </NavLink>
      <NavLink to="/tools">
        <SlidersIcon />
        <span>Tools</span>
      </NavLink>
    </nav>
  );
}

function HqList({ me, open, error, onChoose, onClose }: { me: Me; open: HqSummary; error: string; onChoose: (hq: HqSummary) => void; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  usePanelFocus(panel, true, onClose);
  // A deleted one is of use only to who can bring it back.
  const listed = me.hqs.filter((hq) => !hq.deleted || hq.deleted.canRestore);
  return (
    <>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className="bottom-sheet hq-list" ref={panel} role="dialog" aria-modal="true" aria-label="Switch HQ" tabIndex={-1}>
        <SheetTitle title="Switch HQ" onClose={onClose} />
        <Note kind="bad">{error}</Note>
        <div className="choices">
          {listed.map((hq) => (
            <button key={hq.id} type="button" className="choice" aria-current={hq.id === open.id ? "true" : undefined} onClick={() => onChoose(hq)}>
              <HqPhoto hq={hq} shape="square" />
              <span className="choice-text">
                <b>{hq.name}</b>
                <small>{hq.deleted ? "Deleted" : ROLE_NAMES[hq.role]}</small>
              </span>
              {hq.id === open.id && <CheckIcon />}
            </button>
          ))}
        </div>
        <div className="choices">
          <ChoiceLink to="/hq/new" icon={<PlusIcon />} title="Create an HQ" onClick={onClose} />
          <ChoiceLink to="/join" icon={<KeyIcon />} title="Join with a code" onClick={onClose} />
          <ChoiceLink to="/hq" icon={<PeopleIcon />} title="Members and invite" line={open.name} onClick={onClose} />
        </div>
      </div>
    </>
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
        <HqPhoto hq={hq} shape="square" />
        <span className="hq-button-name">{hq.name}</span>
        <ChevronDownIcon size={18} />
      </button>
      {listOpen && <HqList me={me} open={hq} error={error} onChoose={choose} onClose={() => setListOpen(false)} />}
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
          <img className="topbar-logo" src="/logo-64.png" alt="Stereobloc" width={32} height={32} />
          <span>{SITE_NAME}</span>
        </div>
      )}
      {me && (
        <Link className="account-link topbar-end" to="/account" aria-label="Account">
          {firstLetter(me.displayName)}
        </Link>
      )}
      {state.is === "out" && <LoggedOutLink />}
    </header>
  );
}
