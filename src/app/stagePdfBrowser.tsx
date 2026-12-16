import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { shownSheet } from "../shared/song";
import type { Song } from "../shared/types";
import { readSpelling } from "./components/useSpelling";
import { cutStage, measureBox, shownStageNotes, viewFontSize } from "./components/stageCut";
import type { StageBox, StageView } from "./components/stageCut";
import StageSlide, { StageCount, StageScreen } from "./components/StageSlide";
import { phoneIsDark, readSongStageSettings, shownBackground, stageColourVars } from "./components/stageSettings";
import type { SongStageSettings } from "./components/stageSettings";
import { makeStagePdf } from "./stagePdf";
import { pictureOf, savePdf } from "./stagePdfFile";
import type { StagePdfJob, StagePdfOptions, StagePdfResult } from "./stagePdf";

/*
 * The browser half of the stage PDF: each screen is drawn under the stage that is showing, with the same markup and
 * styles stage uses and at the size of this screen, then pictured and put on a page of its own (stagePdfFile.ts).
 */

/** One stage screen as the PDF shows it: stage without its buttons, with the slide counter where the toolbar keeps it. */
function PdfScreen(props: { title: string; view: StageView; at: number; of: number; settings: SongStageSettings; fontSize: number; dark: boolean }) {
  const { title, view, at, of, settings, fontSize, dark } = props;
  const scheme = shownBackground(settings.colours.background, dark);
  return (
    <StageScreen scheme={scheme} style={stageColourVars(settings.colours[scheme])} title={title} toolbar={<StageCount at={at} of={of} />}>
      <StageSlide view={view} mode={settings.mode} fontSize={fontSize} />
    </StageScreen>
  );
}

/** A song as the PDF needs it: the sheet as read on this device, and its stage settings. */
interface PdfSong {
  id: string;
  /** As the loaded song has it, which stage shows (the setlist's copy of the title may be older). */
  title: string;
  content: string;
  settings: SongStageSettings;
}

export interface StagePdfSource {
  job: StagePdfJob;
  /** The gig the PDF is made from (each song's Lyrics/Both/Chords is chosen per gig); null for a song on its own. */
  gigId: string | null;
  loadSong: (id: string) => Promise<Song>;
  saveForOffline?: () => Promise<boolean>;
}

/** Makes the stage PDF of `source` on this screen and downloads it. */
export async function downloadStagePdf(source: StagePdfSource, opts: StagePdfOptions): Promise<StagePdfResult> {
  const size = { width: window.innerWidth, height: window.innerHeight };
  const dark = phoneIsDark();
  const host = document.createElement("div");
  // Under the stage showing (z-index 40), so the reader never sees the pages being drawn. Contained, so the stage screen
  // drawn in it (position:fixed, sized by its container) keeps this size even if the phone turns while the PDF is made.
  host.style.cssText = `position:fixed;left:0;top:0;width:${size.width}px;height:${size.height}px;z-index:0;pointer-events:none;overflow:hidden;contain:strict`;
  host.setAttribute("aria-hidden", "true");
  document.body.appendChild(host);
  // Once cancelled (stage left, say), a screen still being drawn must not show over the site until it is done.
  opts.signal?.addEventListener("abort", () => (host.style.visibility = "hidden"), { once: true });
  const root: Root = createRoot(host);
  const show = (screen: JSX.Element): HTMLElement => {
    flushSync(() => root.render(screen));
    return host.firstElementChild as HTMLElement;
  };
  /** The slide area per song, measured with its own title, which may wrap onto two lines. */
  const boxes = new Map<string, StageBox>();
  try {
    return await makeStagePdf<PdfSong, string>(
      source.job,
      {
        saveForOffline: source.saveForOffline,
        loadSong: async (id) => {
          const song = await source.loadSong(id);
          return { id, title: song.title, content: shownSheet(song, readSpelling(id)).content, settings: readSongStageSettings(id, source.gigId) };
        },
        cut: (song, breaks) => {
          const { settings } = song;
          const el = show(
            <PdfScreen title={song.title} view={{ kind: "empty" }} at={1} of={1} settings={settings} fontSize={0} dark={dark} />,
          );
          const box = measureBox(el.querySelector<HTMLElement>(".stage-body")!);
          boxes.set(song.id, box);
          const notes = shownStageNotes(settings.notes, null);
          return cutStage({ content: song.content, missing: false, breaks, mode: settings.mode, columns: settings.columns, notes, textSize: settings.textSize, box });
        },
        draw: async ({ song, view, at, of }) => {
          const fontSize = viewFontSize(view, song.settings.textSize, boxes.get(song.id)!);
          const el = show(<PdfScreen title={song.title} view={view} at={at} of={of} settings={song.settings} fontSize={fontSize} dark={dark} />);
          return pictureOf(el, size);
        },
        save: (pictures, fileName) => savePdf(pictures, size, fileName),
      },
      opts,
    );
  } finally {
    root.unmount();
    host.remove();
  }
}
