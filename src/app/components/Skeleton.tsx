import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

/** How long a page waits before showing its skeleton, so a fast load never flashes it. */
export const SKELETON_DELAY_MS = 200;

/**
 * Grey shapes laid out like the page that is loading. Hidden from screen readers: the shapes say nothing read aloud.
 * The page takes it away as soon as its content (or an error) is there.
 */
export function Skeleton({ className = "", children }: { className?: string; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  return (
    <div className={`skeleton ${className}`} aria-hidden="true" data-testid="skeleton">
      {children}
    </div>
  );
}

interface BoneProps {
  /** px, or any CSS width. */
  w: number | string;
  h: number;
  /** A real element's class, for its shape and place (e.g. gig-cover). */
  className?: string;
  style?: CSSProperties;
}

/** One grey block, standing in for a line of text, a picture or a button. */
function Bone({ w, h, className = "", style }: BoneProps) {
  return <span className={`${className} bone`} style={{ width: w, height: h, ...style }} />;
}

/** A title with a smaller line under it, as in the rows of a list. */
function TwoLines({ w }: { w: string }) {
  return (
    <span className="grow">
      <Bone w={w} h={16} style={{ margin: "3px 0 9px" }} />
      <Bone w="32%" h={13} style={{ marginBottom: 4 }} />
    </span>
  );
}

/** The small arrow at the end of a row, in the 20 px the real one takes. */
function Chevron() {
  return <Bone w={8} h={14} style={{ margin: "0 6px" }} />;
}

/** A form field: its label, then its box. */
function Field() {
  return (
    <div className="field">
      <Bone w={84} h={15} style={{ margin: "4px 0 8px" }} />
      <Bone w="100%" h={44} />
    </div>
  );
}

// Uneven widths, so the shapes read as titles and lyrics rather than a table. None of them is real content.
const TITLES = ["52%", "38%", "61%", "45%", "56%", "34%", "48%"];
const LINES = ["22%", "48%", "72%", "40%", "66%", "", "20%", "52%", "78%", "44%", "70%"];

/** The Gigs page: the next gig's card, then a few rows. */
export function GigsSkeleton() {
  return (
    <Skeleton>
      <div className="gigs-section">
        <Bone w={64} h={12} style={{ marginBottom: 12 }} />
        <div className="card next-gig">
          <div className="next-gig-main">
            <Bone w="100%" h={140} className="gig-cover wide" />
            <span className="next-gig-text">
              <Bone w={76} h={22} />
              <Bone w="60%" h={26} style={{ margin: "2px 0 3px" }} />
              <Bone w="45%" h={16} style={{ margin: "3px 0" }} />
            </span>
          </div>
          <div className="next-gig-actions">
            <Bone w="100%" h={44} />
            <Bone w="100%" h={44} />
          </div>
        </div>
      </div>
      <div className="gigs-section">
        <Bone w={78} h={12} style={{ marginBottom: 12 }} />
        <div className="gig-rows">
          {TITLES.slice(0, 3).map((w) => (
            <div key={w} className="gig-row">
              <Bone w={56} h={56} className="gig-cover" />
              <TwoLines w={w} />
              <Chevron />
            </div>
          ))}
        </div>
      </div>
    </Skeleton>
  );
}

/** The Songs page's rows: title and artist, with the key and an arrow at the end. */
export function SongsSkeleton() {
  return (
    <Skeleton className="list">
      {TITLES.map((w) => (
        <div key={w} className="list-row song-row">
          <TwoLines w={w} />
          <Bone w={38} h={24} />
          <Chevron />
        </div>
      ))}
    </Skeleton>
  );
}

/** The Original Songs page's cards: the round play button, the title, then Download and More (Rename and Delete on wide screens). */
export function TracksSkeleton() {
  return (
    <Skeleton className="track-list">
      {TITLES.slice(0, 5).map((w) => (
        <div key={w} className="track-card card">
          <Bone w={44} h={44} className="track-play" />
          <span className="grow track-title">
            <Bone w={w} h={16} />
          </span>
          <span className="icon-btn">
            <Bone w={20} h={20} />
          </span>
          <span className="icon-btn track-more-btn">
            <Bone w={20} h={20} />
          </span>
          <div className="track-menu">
            <Bone w={78} h={40} />
            <Bone w={70} h={40} />
          </div>
        </div>
      ))}
    </Skeleton>
  );
}

/** The gig page, under its back link: cover, name and date, the main buttons, the setlist, and the side column on wide screens. */
export function GigSkeleton() {
  return (
    <Skeleton className="gig-skeleton">
      <div className="gig-main">
        <div className="gig-head">
          <Bone w={84} h={84} className="gig-cover" />
          <div className="grow">
            <Bone w="70%" h={26} style={{ marginBottom: 10 }} />
            <Bone w="50%" h={16} />
          </div>
        </div>
        <div className="gig-primary">
          <Bone w="100%" h={44} />
          <Bone w="100%" h={44} />
        </div>
        <div className="setlist-head">
          <Bone w={72} h={20} />
          <Bone w={96} h={40} />
        </div>
        <div className="list">
          {TITLES.map((w) => (
            <div key={w} className="list-row setlist-row">
              <span className="grow">
                <span className="setlist-line">
                  <span className="setlist-num">
                    <Bone w={14} h={13} style={{ marginLeft: "auto" }} />
                  </span>
                  <span className="setlist-title">
                    <Bone w={w} h={16} />
                  </span>
                  <Bone w={38} h={24} />
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="gig-actions">
        <Bone w="100%" h={220} />
      </div>
    </Skeleton>
  );
}

/** The song page, under its back link: title, artist, key and capo, the tool row, then the chord sheet's lines. */
export function SongSkeleton() {
  return (
    <Skeleton>
      <Bone w="65%" h={28} style={{ margin: "6px 0 10px" }} />
      <Bone w="35%" h={16} style={{ marginBottom: 14 }} />
      <div className="song-info">
        <Bone w={62} h={27} />
        <Bone w={70} h={27} />
      </div>
      <div className="tool-scroll">
        <div className="tool-row">
          {[108, 96, 130, 84].map((w) => (
            <Bone key={w} w={w} h={44} />
          ))}
        </div>
      </div>
      <div className="sheet sheet-full">
        {LINES.map((w, i) => (
          <div key={i} className="sheet-line">
            {w && <Bone w={w} h={13} />}
          </div>
        ))}
      </div>
    </Skeleton>
  );
}

/** Edit song, under its Cancel / Save bar: the tabs and Details on phones, every panel on wide screens. */
export function SongFormSkeleton() {
  return (
    <Skeleton>
      <div className="form-tabs">
        {["Details", "Chords", "Links"].map((tab) => (
          <Bone key={tab} w={56} h={16} />
        ))}
      </div>
      <div className="song-form-grid">
        <div className="form-panel panel-details active">
          <Field />
          <Field />
          <div className="field-row">
            <Field />
            <Field />
          </div>
          <div className="field-row">
            <Field />
            <Field />
          </div>
          <p className="danger-zone">
            <Bone w={118} h={44} />
          </p>
        </div>
        <div className="form-panel panel-links">
          <Field />
          <Field />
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
          <Bone w="100%" h={420} />
          <Bone w="100%" h={420} />
        </div>
      </div>
    </Skeleton>
  );
}
