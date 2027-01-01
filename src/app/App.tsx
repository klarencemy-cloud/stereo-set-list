import { useState } from "react";
import { RouterProvider, Route, Routes, ScrollRestoration, createBrowserRouter, useLocation } from "react-router-dom";
import AccessBar, { useLeftAfterLoss } from "./components/AccessBar";
import ErrorBoundary from "./components/ErrorBoundary";
import { NowPlayingProvider } from "./components/NowPlaying";
import JoinedNote from "./components/JoinedNote";
import TopBar from "./components/TopBar";
import { otherHqs, type HqSummary, type Me } from "../shared/hq";
import { currentHqId, openFirstHq } from "./hq";
import { useMe } from "./me";
import { isOpenPage } from "./openPages";
import SongsPage from "./pages/SongsPage";
import SongFormPage from "./pages/SongFormPage";
import SongPage from "./pages/SongPage";
import GigsPage from "./pages/GigsPage";
import GigPage from "./pages/GigPage";
import ImportPlaylistPage from "./pages/ImportPlaylistPage";
import CalendarPage from "./pages/CalendarPage";
import CategoriesPage from "./pages/CategoriesPage";
import EventFormPage from "./pages/EventFormPage";
import TracksPage from "./pages/TracksPage";
import ToolsPage from "./pages/ToolsPage";
import PrivacyPage from "./pages/PrivacyPage";
import WelcomePage from "./pages/WelcomePage";
import EmailLinkPage from "./pages/EmailLinkPage";
import NamePage from "./pages/NamePage";
import NoHqPage from "./pages/NoHqPage";
import NotFoundPage from "./pages/NotFoundPage";
import ScenePage from "./components/ScenePage";
import { OfflineIcon } from "./components/Icons";
import CreateHqPage from "./pages/CreateHqPage";
import JoinPage from "./pages/JoinPage";
import HqPage from "./pages/HqPage";
import AccountPage from "./pages/AccountPage";
import { DeletedHqPage, LostHqPage } from "./pages/LostHqPage";

/** Nobody is known on this phone, and the site can't be asked who it is. */
function CantReachSite({ onRetry }: { onRetry: () => Promise<void> }) {
  const [trying, setTrying] = useState(false);
  async function retry() {
    setTrying(true);
    await onRetry();
    setTrying(false);
  }
  return (
    <ScenePage title="Can't reach the site" inRing={<OfflineIcon />}>
      <p>Check your signal and try again.</p>
      <div className="actions">
        <button type="button" className="btn primary" disabled={trying} onClick={() => void retry()}>
          Try again
        </button>
      </div>
    </ScenePage>
  );
}

/**
 * The HQ this person has open: their first one when the page load began with none, null when they have none to open,
 * and "lost" when the one that was open is no longer theirs.
 */
function hqOf(me: Me): HqSummary | "lost" | null {
  if (currentHqId() === null) {
    const [first] = otherHqs(me, null);
    if (!first) return null;
    openFirstHq(first.id);
  }
  return me.hqs.find((hq) => hq.id === currentHqId()) ?? "lost";
}

/** What an address shows when it has no page of its own, for whoever this is. */
function otherwise(me: Me | null, hq: HqSummary | "lost" | null) {
  // The address stays, so the page load after logging in lands there.
  if (!me) return <WelcomePage />;
  if (!me.displayName) return <NamePage me={me} />;
  if (!hq) return <NoHqPage me={me} />;
  if (hq === "lost") return <LostHqPage me={me} />;
  return hq.deleted ? <DeletedHqPage me={me} hq={hq} /> : <NotFoundPage />;
}

export function AppRoutes() {
  const location = useLocation();
  const { state, reload } = useMe();
  if (useLeftAfterLoss()) return null;
  const waits = (state.is === "loading" || state.is === "unreachable") && !isOpenPage(location.pathname);
  const me = state.is === "in" ? state.me : null;
  const named = !!me?.displayName;
  const hq = me && named ? hqOf(me) : null;
  // Every page and part that reads band data draws only with this.
  const hqOpen = hq !== null && hq !== "lost" && !hq.deleted;
  return (
    // The Now playing card sits outside the routes, so a song keeps playing on every tab.
    <NowPlayingProvider hqOpen={hqOpen}>
      <TopBar />
      <AccessBar />
      {hqOpen && <JoinedNote />}
      <ErrorBoundary resetKey={location.pathname}>
        {waits ? (
          state.is === "unreachable" && <CantReachSite onRetry={reload} />
        ) : (
          // One list, so a page that stays open (a name half typed at /hq/new) isn't drawn anew when more of them open.
          <Routes>
            <Route path="/tools" element={<ToolsPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            {/* From a link in an email, which can belong to another login. */}
            <Route path="/confirm" element={<EmailLinkPage />} />
            <Route path="/new-password" element={<EmailLinkPage />} />
            {!me && <Route path="/forgot" element={<WelcomePage />} />}
            {(!me || named) && (
              <>
                <Route path="/join" element={<JoinPage />} />
                <Route path="/join/:code" element={<JoinPage />} />
              </>
            )}
            {named && (
              <>
                <Route path="/hq/new" element={<CreateHqPage />} />
                <Route path="/account" element={<AccountPage />} />
              </>
            )}
            {hqOpen && (
              <>
                <Route path="/" element={<GigsPage />} />
                <Route path="/gigs/:id" element={<GigPage />} />
                <Route path="/gigs/:id/import" element={<ImportPlaylistPage />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/calendar/new" element={<EventFormPage />} />
                <Route path="/calendar/events/:id" element={<EventFormPage />} />
                <Route path="/calendar/categories" element={<CategoriesPage />} />
                <Route path="/songs" element={<SongsPage />} />
                <Route path="/songs/new" element={<SongFormPage />} />
                <Route path="/songs/:id/edit" element={<SongFormPage />} />
                <Route path="/songs/:id" element={<SongPage />} />
                <Route path="/tracks" element={<TracksPage />} />
                <Route path="/hq" element={<HqPage />} />
              </>
            )}
            <Route path="*" element={otherwise(me, hq)} />
          </Routes>
        )}
      </ErrorBoundary>
    </NowPlayingProvider>
  );
}

export default function App() {
  // A data router (rather than <BrowserRouter>) so pages can warn before being left (useBlocker).
  // ScrollRestoration opens a new page at the top, and Back where that page was left.
  const [router] = useState(() => {
    const router = createBrowserRouter([
      {
        path: "*",
        element: (
          <>
            {/* First: the calendar then scrolls to its own place after it. */}
            <ScrollRestoration />
            <AppRoutes />
          </>
        ),
      },
    ]);
    // Once, when ScrollRestoration starts, the router looks up where the first page was left before. RouterProvider doesn't
    // hear it yet, so the page went there at the next change instead: when a form asked about leaving. Now it has looked
    // before anything is there to find. Pages opened after that, and Back, look for their own place.
    router.enableScrollRestoration({}, () => 0)();
    return router;
  });
  return <RouterProvider router={router} />;
}
