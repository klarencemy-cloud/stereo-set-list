import { Fragment, useEffect, useState } from "react";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";
import { can, type HqSummary } from "../../shared/hq";
import { monthWeeks } from "../calendarItems";
import HqPhoto from "./HqPhoto";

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
 * content goes, so nothing jumps when it comes: tests/browser/loading.test.ts compares the two.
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
  h: number | string;
  /** A real element's class, for its shape and place (e.g. gig-cover). */
  className?: string;
}

function Bone({ w, h, className = "" }: BoneProps) {
  return <span className={`${className} bone`} style={{ width: w, height: h }} />;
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

/** The small arrow at the end of a row, in the 20 px the real one takes. */
const Chevron = () => <span className="bone-icon"><Bone w={8} h={14} /></span>;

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
      <div className="gigs-section">
        <h2 className="section-label"><Words w={76} /></h2>
        <div className="card next-gig">
          <div className="next-gig-main">
            <Bone w="100%" h={140} className="gig-cover wide" />
            <span className="next-gig-text">
              <Bone w={76} h={24} />
              <h3><Words w="100%" /></h3>
              <span><Words w="100%" /></span>
            </span>
          </div>
          <div className="next-gig-actions">
            <Bone w="100%" h={44} />
            <Bone w="100%" h={44} />
          </div>
        </div>
      </div>
      <div className="gigs-section">
        <h2 className="section-label"><Words w={96} /></h2>
        <div className="list">
          {TITLES.slice(0, 3).map((w) => (
            <Row key={w}>
              <Bone w={56} h={56} className="gig-cover" />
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
    <Skeleton>
      <div className="cal-tools">
        <Bone h={52} className="seg cal-switch" />
        <div className="cal-nav">
          <h2><Words w={150} /></h2>
          <Bone w={76} h={44} />
          <Bone w={44} h={44} />
          <Bone w={44} h={44} />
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

export function EventFormSkeleton() {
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
          <EventRow w={48} end={76} />
          <EventRow w={40} end={76} />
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
          <TwoLines w={w} />
          <KeyBone />
          <Chevron />
        </Row>
      ))}
    </Skeleton>
  );
}

export function TracksSkeleton() {
  return (
    <Skeleton className="list">
      {TITLES.slice(0, 5).map((w) => (
        <div key={w} className="list-row track-card">
          <Bone w={44} h={44} className="track-play" />
          <span className="grow track-title">
            <strong><Words w={w} /></strong>
          </span>
          <span className="icon-btn">
            <Bone w={20} h={20} />
          </span>
          <span className="icon-btn track-more-btn">
            <Bone w={20} h={20} />
          </span>
          <div className="track-menu">
            <Bone w={97} h={44} />
            <Bone w={84} h={44} />
          </div>
        </div>
      ))}
    </Skeleton>
  );
}

export function GigSkeleton() {
  return (
    <Skeleton className="gig-skeleton">
      <div className="gig-main">
        <div className="gig-head">
          <Bone w={84} h={84} className="gig-cover" />
          <div className="grow">
            <h1><Words w="70%" /></h1>
            <p><Words w="50%" /></p>
          </div>
        </div>
        <div className="gig-primary">
          <Bone w="100%" h={44} />
          <Bone w="100%" h={44} />
        </div>
        <div className="setlist-head">
          <h2><Words w={72} /></h2>
          <Bone w={106} h={44} />
        </div>
        <div className="list">
          {TITLES.map((w) => (
            <Row key={w} className="setlist-row">
              <span className="grow">
                <span className="setlist-line">
                  <span className="setlist-num"><Words w={14} /></span>
                  <span className="setlist-title"><Words w={w} /></span>
                  <KeyBone />
                </span>
              </span>
            </Row>
          ))}
        </div>
      </div>
      {/* Gig, Setlist, and Delete gig. */}
      <div className="gig-actions">
        {[3, 4].map((actions) => (
          <div key={actions} className="action-group">
            <h2><Words w={70} /></h2>
            {TITLES.slice(0, actions).map((w) => (
              <span key={w} className="action"><Words w={w} /></span>
            ))}
          </div>
        ))}
        <div className="action-group">
          <span className="action"><Words w="34%" /></span>
        </div>
      </div>
    </Skeleton>
  );
}

/** `fontSize`: the chord sheet's, on this phone. */
export function SongSkeleton({ fontSize }: { fontSize: number }) {
  return (
    <Skeleton>
      <h1 className="song-title"><Words w="65%" /></h1>
      <p className="song-by"><Words w="35%" /></p>
      <p className="song-info">
        <Bone w={72} h={29} className="key-chip" />
        <Bone w={76} h={29} className="info-chip" />
      </p>
      <div className="tool-scroll">
        <div className="tool-row">
          {[116, 86, 148, 90, 44, 98].map((w) => (
            <Bone key={w} w={w} h={46} />
          ))}
        </div>
      </div>
      <p className="transpose-note"><Words w={210} /></p>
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
        <div className="form-panel panel-details active">
          <Field />
          <Field />
          <FieldRow />
          <FieldRow />
          <p className="danger-zone">
            <Bone w={118} h={44} />
          </p>
        </div>
        <div className="form-panel panel-links">
          <Field />
          <div className="field reference-videos-editor">
            <Words w={118} />
            <Field />
          </div>
        </div>
        <div className="form-panel panel-chords">
          <div className="chords-tools">
            <div className="import-row">
              <div className="grow">
                <Field />
              </div>
              <Bone w={84} h={44} />
            </div>
            {/* Only the text size buttons: this panel shows on wide screens, where Write / Preview is hidden. */}
            <div className="chords-switch">
              <Bone w={90} h={46} />
            </div>
          </div>
          <div className="chords-write active">
            {/* The text box, with the room its line leaves under it. */}
            <Field h="calc(60vh + 6px)" />
            <p className="chords-hint"><Words w="50%" /></p>
          </div>
          <div className="chords-preview">
            <h2><Words w={60} /></h2>
            <Bone h="70vh" className="sheet" />
          </div>
        </div>
      </div>
    </Skeleton>
  );
}

/** An HQ's own page: its photo and name are known, and what this person's role shows there. */
export function HqSkeleton({ hq }: { hq: HqSummary }) {
  const choices = (["rename", "handOver", "delete"] as const).filter((action) => can(hq.role, action)).length + (hq.role === "owner" ? 0 : 1);
  return (
    <>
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
              <Bone w={130} h={44} />
              {hq.cover && <Bone w={134} h={44} />}
            </div>
            <small><Words w={250} /></small>
          </Shapes>
        )}
      </div>
      <Skeleton className="hq-columns">
        <section>
          <h2 className="section-label"><Words w={130} /></h2>
          <div className="card">
            <p>
              <Words w="95%" />
              <Words w="60%" />
            </p>
            <p className="invite-link"><Words w="90%" /></p>
            <p className="invite-code"><Words w={170} /></p>
            <div className="actions">
              <Bone w="40%" h={44} className="btn" />
              <Bone w="40%" h={44} className="btn" />
            </div>
            <div className="invite-other">
              <Bone w={86} h={44} />
              <Bone w={100} h={44} />
            </div>
          </div>
        </section>
        <div>
          <section>
            <h2 className="section-label"><Words w={84} /></h2>
            <div className="card">
              {TITLES.slice(0, 5).map((w) => (
                <div key={w} className="choice">
                  <Bone w={36} h={36} className="choice-icon" />
                  <span className="choice-text">
                    <b><Words w={w} /></b>
                    <small><Words w={56} /></small>
                  </span>
                </div>
              ))}
            </div>
          </section>
          <section>
            <h2 className="section-label"><Words w={76} /></h2>
            <div className="card">
              {TITLES.slice(0, choices).map((w) => (
                <div key={w} className="choice">
                  <span className="choice-text">
                    <b className="block"><Words w={w} /></b>
                    <small><Words w="70%" /></small>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </Skeleton>
    </>
  );
}

export function InviteSkeleton() {
  return (
    <Skeleton className="box">
      <h1><Words w="80%" /></h1>
      <Bone w="100%" h={140} className="hq-banner" />
      <p className="invited-by">
        <b><Words w="55%" /></b>
        <small><Words w="30%" /></small>
      </p>
      <p>
        <Words w="95%" />
        <Words w="70%" />
      </p>
      <div className="actions">
        <Bone w="100%" h={44} />
        <Bone w="100%" h={44} />
      </div>
    </Skeleton>
  );
}
