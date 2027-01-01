import { Fragment, useEffect, useState } from "react";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { can, hqChoices, type HqSummary } from "../../shared/hq";
import { setlistOf, songIdsOf } from "../../shared/setlist";
import { hasListen, keyIsUnknown, songTempo } from "../../shared/song";
import { keyText, type Spelling } from "../../shared/transpose";
import type { Gig, SetlistItem, SongSummary } from "../../shared/types";
import { webLinkFrom } from "../../shared/webLink";
import { monthWeeks } from "../calendarItems";
import { capoText, chordsText, metronomeText, speedText, spellingText } from "../songTools";
import { formatGigDate } from "../formatDate";
import { photoButtons } from "./GigCover";
import { useLeadPhotoSize } from "./GigLead";
import { songCountText } from "./gigSongs";
import { GigTimePlaceLine } from "./GigTimePlace";
import HqPhoto, { PHOTO_HINT } from "./HqPhoto";
import { shownBandKey } from "./useSpelling";

/** How long a page waits before showing its skeleton, so a fast load never flashes it. */
export const SKELETON_DELAY_MS = 200;

function useWaitedLong(): boolean {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return waited;
}

/** Shapes for a part of a page. Hidden from screen readers: they say nothing read aloud. */
function Shapes({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return useWaitedLong() ? <div className={`skeleton ${className}`} aria-hidden="true" {...rest} /> : null;
}

/**
 * Shapes laid out like the page that is loading, with "Loading..." for screen readers. The page takes it away as soon as
 * its content (or an error) is there. The shapes use the page's own elements and classes, with a Bone or Words where the
 * content goes, so nothing jumps when it comes: tests/browser/loading.test.ts compares the two, and
 * playlist.test.ts there those of a playlist.
 */
export function Skeleton({ className, children }: { className?: string; children: ReactNode }) {
  const waited = useWaitedLong();
  return (
    <>
      {/* There from the start: a screen reader says what comes into a status. */}
      <span className="sr-only" role="status">{waited && "Loading..."}</span>
      <Shapes className={className} data-testid="skeleton">{children}</Shapes>
    </>
  );
}

interface BoneProps {
  /** px, or any CSS size. Without a width it has that of its class. */
  w?: number | string;
  /** Without a height it has that of its class. */
  h?: number | string;
  /** A real element's class, for its shape and place (e.g. gig-cover). */
  className?: string;
  /** Instead of a width: the words the real element has, for one that is as wide as its words. They don't show. */
  like?: string;
  /** More of those words, in bold. */
  bold?: string;
  /** What the real element has beside those words, in px. */
  beside?: number;
}

function Bone({ w, h, className = "", like, bold, beside = 0 }: BoneProps) {
  return <span className={`${className} bone`} data-like={like} data-bold={bold} style={{ width: w, height: h, "--beside": `${beside}px` } as CSSProperties} />;
}

/** Stands in for words, in an element that has them on the page: as high as its letters, on a line as high as its lines. */
function Words({ w }: { w: number | string }) {
  return <span className="bone words" style={{ width: w }} />;
}

// Uneven widths, so the shapes read as titles and lyrics rather than a table. None of them is real content.
const TITLES = ["52%", "38%", "61%", "45%", "56%", "34%", "48%"];
const VERSE = ["48%", "72%", "40%", "66%", "52%", "78%"];

function TwoLines({ w }: { w: string }) {
  return (
    <span className="grow">
      <strong className="block"><Words w={w} /></strong>
      <span className="block"><Words w="32%" /></span>
    </span>
  );
}

/** In place of words this phone knows already: their own lines, however many. */
const KnownWords = ({ children }: { children: ReactNode }) => <span className="bone known-words">{children}</span>;

/** The small arrow at the end of a row, in the 20 px the real one takes. */
const Chevron = () => <span className="bone-icon"><Bone w={8} h={14} /></span>;

/** What an icon of 18 px takes beside a button's words. */
const ICON_BESIDE = 26;

const KeyBone = () => <Bone w={40} h={29} className="key-chip" />;

/** A row that is one link or button, in the list item it has on the page. */
function Row({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <div>
      <div className={`list-row ${className}`}>{children}</div>
    </div>
  );
}

function Field({ h = 48 }: { h?: number | string }) {
  return (
    <div className="field">
      <Words w={84} />
      <Bone w="100%" h={h} className="input" />
    </div>
  );
}

function FieldRow() {
  return (
    <div className="field-row">
      <Field />
      <Field />
    </div>
  );
}

export function GigsSkeleton() {
  return (
    <Skeleton>
      <div className="next-gig">
        <Bone className="gig-cover wide" />
        <div className="next-gig-text">
          <div className="next-gig-name">
            <h2><Words w={64} /></h2>
            <h3><Words w="80%" /></h3>
          </div>
          <Bone className="ring" />
          <div className="next-gig-when"><Words w={180} /></div>
        </div>
        <div className="next-gig-actions">
          <Bone className="btn" like="Open setlist" />
          <Bone className="btn" like="Stage mode" beside={ICON_BESIDE} />
        </div>
      </div>
      <div className="gigs-section">
        <h2><Words w={96} /></h2>
        <div className="list gig-list cards">
          {TITLES.slice(0, 3).map((w) => (
            <Row key={w}>
              <Bone w="var(--photo, 56px)" h="var(--photo, 56px)" className="gig-cover" />
              <TwoLines w={w} />
              <Chevron />
            </Row>
          ))}
        </div>
      </div>
    </Skeleton>
  );
}

/** `month`: the one it will open at, whose number of weeks says how high its days are. */
export function CalendarSkeleton({ month }: { month: string }) {
  const weeks = monthWeeks(month).length;
  return (
    <Skeleton className="cal-views">
      <div className="cal-tools">
        <Bone h={52} className="seg cal-switch" />
        <div className="cal-nav">
          <h2><Words w={150} /></h2>
          <Bone w={76} h={44} className="btn" />
          <Bone w={44} h={44} className="icon-btn" />
          <Bone w={44} h={44} className="icon-btn" />
        </div>
      </div>
      <div className="cal-month">
        <div className="cal-weekdays">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}><Words w={22} /></span>
          ))}
        </div>
        <div className="cal-weeks" style={{ "--rows": weeks } as CSSProperties}>
          {Array.from({ length: weeks * 7 }, (_, i) => (
            <span key={i} className="cal-day">
              <span className="cal-num"><Words w={18} /></span>
            </span>
          ))}
        </div>
      </div>
      <div className="cal-legend">
        <ul>
          {[44, 86, 86].map((w, i) => (
            <li key={i}><Words w={w} /></li>
          ))}
        </ul>
        <Bone className="btn" like="Edit categories" />
      </div>
    </Skeleton>
  );
}

function EventRow({ w, end = 0 }: { w: number; end?: number }) {
  return (
    <div className="event-row">
      <Words w={w} />
      {end > 0 && <Bone w={end} h={44} />}
    </div>
  );
}

export function EventFormSkeleton({ allDay }: { allDay: boolean }) {
  return (
    <Skeleton>
      <div className="event-main">
        <div className="event-card">
          <span className="event-text event-title"><Words w="52%" /></span>
        </div>
        <div className="event-card">
          <EventRow w={76} end={130} />
        </div>
        <div className="event-card">
          <EventRow w={40} end={130} />
          <EventRow w={56} end={52} />
          {!allDay && <EventRow w={48} end={76} />}
          {!allDay && <EventRow w={40} end={76} />}
        </div>
      </div>
      <span className="section-label"><Words w={72} /></span>
      <div className="event-card">
        <span className="event-text"><Words w="45%" /></span>
      </div>
      <span className="section-label"><Words w={48} /></span>
      <div className="event-card">
        <span className="event-text notes"><Words w="61%" /></span>
      </div>
    </Skeleton>
  );
}

export function CategoriesSkeleton() {
  return (
    <Skeleton className="list">
      {TITLES.slice(0, 2).map((w) => (
        <Row key={w} className="category-row">
          <span className="cal-dot bone" />
          <span className="category-name">
            <b><Words w={w} /></b>
            <small><Words w="32%" /></small>
          </span>
          <Bone w={20} h={20} />
        </Row>
      ))}
    </Skeleton>
  );
}

export function SongsSkeleton() {
  return (
    <Skeleton className="list">
      {TITLES.map((w) => (
        <Row key={w} className="song-row">
          <span className="grow song-text">
            <strong><Words w={w} /></strong>
            <span className="song-under">
              <span className="song-who">
                <span className="grow"><Words w="32%" /></span>
              </span>
            </span>
          </span>
          <KeyBone />
          <Chevron />
        </Row>
      ))}
    </Skeleton>
  );
}

/** Heads a page about a gig this phone doesn't know yet, with the page's own heading, in the room the gig takes. */
export function GigLeadSkeleton({ children }: { children: ReactNode }) {
  const size = useLeadPhotoSize();
  return (
    <div className="gig-lead">
      <div className="gig-lead-photo"><Shapes><Bone w={size} h={size} className="gig-cover" /></Shapes></div>
      <div>
        {children}
        <div className="gig-lead-words">
          <Shapes>
            <p><span className="gig-lead-name"><Words w={110} /></span><Words w={170} /></p>
          </Shapes>
        </div>
      </div>
    </div>
  );
}

export function ImportPlaylistSkeleton() {
  return (
    <Skeleton className="playlist-columns">
      <div className="playlist-import">
        <div className="import-row">
          <div className="grow"><Field /></div>
          <Bone className="btn" like="Load" />
        </div>
        <Bone className="btn" like="Paste track list" beside={ICON_BESIDE} />
      </div>
      <div className="playlist-found"><div className="playlist-wait" /></div>
    </Skeleton>
  );
}

/** A playlist's name, and its songs, each with its box to tick. Whether a picture comes with it isn't known yet. */
export function PlaylistSkeleton() {
  return (
    <Skeleton>
      <div className="playlist-head">
        <div className="grow">
          <h3><Words w="45%" /></h3>
        </div>
      </div>
      <div className="list">
        {TITLES.slice(0, 6).map((w) => (
          <Row key={w} className="playlist-row">
            <Bone w={24} h={24} />
            <TwoLines w={w} />
          </Row>
        ))}
      </div>
    </Skeleton>
  );
}

export function TracksSkeleton() {
  return (
    <Skeleton className="list">
      {TITLES.slice(0, 5).map((w) => (
        <div key={w} className="list-row track-card">
          <Bone className="icon-btn track-play" />
          <span className="grow track-title">
            <Words w={w} />
          </span>
          <span className="icon-btn">
            <Bone w={20} h={20} />
          </span>
          <span className="icon-btn track-more-btn">
            <Bone w={20} h={20} />
          </span>
          <span className="track-changes">
            {["Rename", "Delete"].map((name) => (
              <span key={name} className="text-button">
                <Bone like={name} h={16} />
              </span>
            ))}
          </span>
        </div>
      ))}
    </Skeleton>
  );
}

/** Songs with no note: what a setlist nothing is known of most likely has. */
const SOME_SONGS = TITLES.map((_, i): SetlistItem => ({ type: "song", songId: `${i}` }));

/** `known`: the gig as this phone has it from Gigs, if it does. `offline`: whether this device can save for offline. */
export function GigSkeleton({ known, offline }: { known: Gig | undefined; offline: boolean }) {
  const items = known ? setlistOf(known) : SOME_SONGS;
  const hasSongs = songIdsOf(items).length > 0;
  return (
    <Skeleton className="gig-skeleton">
      <div className="gig-head deep">
        <Bone w={88} h={88} className="gig-cover" />
        <div className="gig-head-text">
          <h1>{known ? <KnownWords>{known.name}</KnownWords> : <Words w="70%" />}</h1>
          <div className="gig-when">
            <p>{known ? <KnownWords>{formatGigDate(known.date)} · {songCountText(songIdsOf(items).length)}</KnownWords> : <Words w={180} />}</p>
            {known && <GigTimePlaceLine gig={known} />}
          </div>
        </div>
        {(hasSongs || offline) && (
          <div className="gig-primary">
            {hasSongs && <Bone className="btn" like="Stage mode" beside={ICON_BESIDE} />}
            {offline && <Bone className="btn" like="Save for offline" beside={ICON_BESIDE} />}
          </div>
        )}
        <span className="ring"><Bone w="100%" h="100%" /></span>
      </div>
      <div className="gig-setlist card">
        <div className="setlist-head">
          <h2><Words w={63} /></h2>
          {items.length > 0 && <Bone className="btn" like="Edit setlist" />}
        </div>
        {!hasSongs && (
          <div className="empty">
            <p><Words w={220} /></p>
            {items.length === 0 && <Bone className="btn" like="Edit setlist" />}
          </div>
        )}
        <div className="list">
          {items.map((item, i) =>
            item.type === "break" ? (
              <div key={i} className="setlist-break"><Words w="30%" /></div>
            ) : (
              <Row key={i} className="setlist-row">
                <span className="setlist-num"><Words w={14} /></span>
                <span className="setlist-text">
                  <span className="setlist-title"><Words w={TITLES[i % TITLES.length]} /></span>
                  {item.note && <span className="setlist-note"><KnownWords>{item.note}</KnownWords></span>}
                </span>
                <KeyBone />
              </Row>
            ),
          )}
        </div>
      </div>
      {/* Gig, Setlist, and Delete gig. */}
      <div className="gig-actions">
        {/* Most gigs start without a photo of their own. */}
        {[1 + photoButtons(!!known?.cover).length, hasSongs ? 4 : 1].map((actions, i) => (
          <div key={i} className="action-group">
            <h2><Words w={70} /></h2>
            {TITLES.slice(0, actions).map((w) => (
              <span key={w} className="action"><Bone w={20} h={20} /><Words w={w} /></span>
            ))}
          </div>
        ))}
        <div className="action-group">
          <span className="action"><Bone w={20} h={20} /><Words w="34%" /></span>
        </div>
      </div>
    </Skeleton>
  );
}

interface SongSkeletonProps {
  /** The song in this phone's Songs list, if it is there. */
  known: SongSummary | undefined;
  /** Whether the song bar will be there, with Autoscroll and Speed in it. */
  hasBar: boolean;
  /** Whether the setlist has a note for it. */
  hasNote: boolean;
  /** What this phone is set to, for this song or for all. */
  fontSize: number;
  speed: number;
  spelling: Spelling | null;
  showsChords: boolean;
}

export function SongSkeleton({ known, hasBar, hasNote, fontSize, speed, spelling, showsChords }: SongSkeletonProps) {
  const key = known ? keyText(shownBandKey(known)) : "G";
  const bpm = known ? songTempo(known).bpm : null;
  // A tool's icon, with the room beside it.
  const ICON = 22;
  return (
    <Skeleton>
      <h1 className="song-title"><Words w="65%" /></h1>
      {(!known || known.artist) && <p className="song-by"><Words w="35%" /></p>}
      <p className="song-info">
        <Bone className="key-chip" like={`Key: ${key}`} />
        <Bone className="info-chip" like={capoText(known?.capo ?? 0)} />
        {webLinkFrom(known?.sourceUrl ?? "") && <span className="source-link"><Bone className="words" like="Source" /></span>}
      </p>
      {known && keyIsUnknown(known) && <p className="key-note"><Words w={190} /></p>}
      {hasNote && <p className="setlist-note"><Words w="50%" /></p>}
      <div className="tool-scroll">
        <div className="tool-row">
          {!hasBar && <Bone className="tool-btn" like="Autoscroll" beside={ICON} />}
          {!hasBar && <Bone className="tool-btn" like={speedText(speed)} />}
          {/* Beside its label, two buttons of 44 px and two gaps of 6. */}
          <Bone className="tool-group transpose-label" like="Transpose " bold={key} beside={100} h={46} />
          <Bone className="tool-btn" w={96} />
          <Bone className="tool-btn" like={spellingText(spelling)} />
          <Bone className="tool-btn" like={chordsText(showsChords)} />
          {known && hasListen(known) && <Bone className="tool-btn" like="Listen" beside={ICON} />}
          <Bone className="tool-btn" like={metronomeText(bpm)} />
          <Bone className="tool-btn" like="Stage" beside={ICON} />
          <Bone className="tool-btn" like="Print lyrics" />
        </div>
      </div>
      <p className="transpose-note"><Words w={210} /></p>
      {known?.trackId && (
        <div className="track-player">
          <div className="actions">
            <Bone className="btn" like="Play" />
            <Bone className="btn" like="Download" />
          </div>
        </div>
      )}
      <div className="sheet sheet-full" style={{ fontSize }}>
        {[1, 2].map((verse) => (
          <Fragment key={verse}>
            <div className="sheet-line sheet-section"><Words w="22%" /></div>
            {VERSE.map((w) => (
              <div key={w} className="sheet-line"><Words w={w} /></div>
            ))}
          </Fragment>
        ))}
      </div>
      {hasBar && (
        <div className="song-bar">
          <span className="bar-prev"><Words w={70} /></span>
          <span className="bar-middle">
            <Bone className="bar-play" />
            <Bone className="bar-speed" like={speedText(speed)} />
          </span>
          <span className="bar-next"><Words w={84} /></span>
        </div>
      )}
    </Skeleton>
  );
}

export function SongFormSkeleton() {
  return (
    <Skeleton>
      <div className="form-tabs">
        {["Details", "Chords", "Links"].map((tab) => (
          <Bone key={tab} w={56} h={14} />
        ))}
      </div>
      <div className="song-form-grid">
        <div className="song-left">
          <div className="form-panel panel-details active">
            <h2><Words w={64} /></h2>
            <Field />
            <Field />
            <FieldRow />
            <FieldRow />
          </div>
          <div className="form-panel panel-links">
            <h2><Words w={50} /></h2>
            <Field />
            <fieldset className="field reference-videos-editor">
              <legend><Words w={118} /></legend>
              <Field />
            </fieldset>
          </div>
          <p className="form-panel danger-zone active">
            <Bone className="btn" like="Delete song" />
          </p>
        </div>
        {/* Only what a wide screen shows of it: a phone starts at the details. */}
        <div className="form-panel panel-chords writes">
          <div className="chords-work">
            <div className="chords-switch">
              <h2><Words w={68} /></h2>
              <Bone w={98} h={48} />
            </div>
            <div className="chords-write">
              <div className="field">
                <Bone className="sheet-input" />
              </div>
              <p className="chords-hint"><Words w="50%" /></p>
            </div>
          </div>
          <div className="chords-link">
            <div className="import-row">
              <div className="grow">
                <Field />
              </div>
              <Bone className="btn" like="Import" />
            </div>
          </div>
          <div className="chords-preview">
            <h2><Words w={74} /></h2>
            <Bone h="60vh" />
          </div>
        </div>
      </div>
    </Skeleton>
  );
}

/** An HQ's own page: its photo and name are known, and what this person's role shows there. */
export function HqSkeleton({ hq }: { hq: HqSummary }) {
  return (
    <div className="hq-columns">
      <div>
        <HqPhoto hq={hq} shape="banner" />
        <div className="hq-head">
          <div>
            <h1>{hq.name}</h1>
            <Shapes>
              <p><Words w={90} /></p>
            </Shapes>
          </div>
          {can(hq.role, "changeCover") && (
            <Shapes className="hq-photo-buttons">
              <div className="cover-buttons">
                {photoButtons(!!hq.cover).map((words) => (
                  <Bone key={words} className="btn" like={words} />
                ))}
              </div>
              <small><Bone className="words" like={PHOTO_HINT} /></small>
            </Shapes>
          )}
        </div>
        <Skeleton className="invite deep">
          <h2><Words w={150} /></h2>
          {/* On one line where the words would be. */}
          <p>
            <Words w={320} /> <Words w={240} />
          </p>
          <div className="invite-copy">
            <p className="invite-link"><Words w="90%" /></p>
            <Bone className="btn" />
            <p className="invite-code"><span><Words w={190} /></span></p>
            <Bone className="btn" />
          </div>
          <div className="invite-other">
            <Bone w={86} h={44} />
            <Bone w={100} h={44} />
          </div>
        </Skeleton>
      </div>
      <Shapes>
        <section>
          <h2><Words w={84} /></h2>
          <div className="list">
            {TITLES.slice(0, 5).map((w, i) => (
              <div key={w} className="choice member">
                <Bone className="choice-icon" />
                <span className="choice-text">
                  <b><Words w={w} /></b>
                  <small><Words w={56} /></small>
                </span>
                {/* The owner comes first, and most of the others are members. */}
                {can(hq.role, "makeAdmin") && i > 0 && <Bone className="btn" like="Manage" />}
              </div>
            ))}
          </div>
        </section>
        <section>
          <h2><Words w={76} /></h2>
          <div className="list">
            {hqChoices(hq.role).map((choice, i) => (
              <div key={choice} className="choice">
                <span className="choice-text">
                  <b className="block"><Words w={TITLES[i]} /></b>
                  <small>{choice === "rename" ? <KnownWords>{hq.name}</KnownWords> : <Words w="70%" />}</small>
                </span>
                <Chevron />
              </div>
            ))}
          </div>
        </section>
      </Shapes>
    </div>
  );
}

export function InviteSkeleton() {
  return (
    <Skeleton className="invite-shapes">
      <h1><Words w="80%" /></h1>
      <div className="invited-by">
        <Bone w={28} h={28} />
        <p>
          <b><Words w={130} /></b>
          <small><Words w={80} /></small>
        </p>
      </div>
      <p>
        <Words w="95%" />
        <Words w="70%" />
      </p>
      <div className="actions">
        <Bone w="100%" className="btn" />
        <Bone w="100%" className="btn" />
      </div>
    </Skeleton>
  );
}
