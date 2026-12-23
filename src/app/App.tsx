import { useState } from "react";
import { NavLink, RouterProvider, Route, Routes, ScrollRestoration, createBrowserRouter, useLocation } from "react-router-dom";
import { SITE_NAME } from "./config";
import ErrorBoundary from "./components/ErrorBoundary";
import { usePageTitle } from "./components/usePageTitle";
import NewAddressNotice from "./components/NewAddressNotice";
import { NowPlayingProvider } from "./components/NowPlaying";
import { CalendarIcon, DiscIcon, NoteIcon, SlidersIcon } from "./components/Icons";
import SongsPage from "./pages/SongsPage";
import SongFormPage from "./pages/SongFormPage";
import SongPage from "./pages/SongPage";
import GigsPage from "./pages/GigsPage";
import GigPage from "./pages/GigPage";
import TracksPage from "./pages/TracksPage";
import ToolsPage from "./pages/ToolsPage";
import "./styles.css";

function Placeholder({ title }: { title: string }) {
  usePageTitle(title);
  return (
    <main className="page">
      <h1>{title}</h1>
      <p className="muted">Coming soon.</p>
    </main>
  );
}

export function AppRoutes() {
  const location = useLocation();
  return (
    // The Now playing card sits outside the routes, so a song keeps playing on every tab.
    <NowPlayingProvider>
      <header className="topbar">
        <div className="topbar-brand">
          <img className="topbar-logo" src="/logo-64.png" alt="Stereobloc" width={32} height={32} />
          <span>{SITE_NAME}</span>
        </div>
        {/* One Main menu: a tab bar fixed to the bottom on phones, the top menu beside the logo on wide screens. */}
        <nav className="bottom-nav" aria-label="Main">
          <NavLink to="/" end>
            <CalendarIcon />
            <span>Gigs</span>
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
      </header>
      <NewAddressNotice address={import.meta.env.VITE_NEW_ADDRESS} />
      <ErrorBoundary resetKey={location.pathname}>
        <Routes>
          <Route path="/" element={<GigsPage />} />
          <Route path="/gigs/:id" element={<GigPage />} />
          <Route path="/songs" element={<SongsPage />} />
          <Route path="/songs/new" element={<SongFormPage />} />
          <Route path="/songs/:id/edit" element={<SongFormPage />} />
          <Route path="/songs/:id" element={<SongPage />} />
          <Route path="/tracks" element={<TracksPage />} />
          <Route path="/tools" element={<ToolsPage />} />
          <Route path="*" element={<Placeholder title="Not found" />} />
        </Routes>
      </ErrorBoundary>
    </NowPlayingProvider>
  );
}

export default function App() {
  // A data router (rather than <BrowserRouter>) so pages can warn before being left (useBlocker).
  // ScrollRestoration opens a new page at the top, and Back where that page was left.
  const [router] = useState(() =>
    createBrowserRouter([
      {
        path: "*",
        element: (
          <>
            <AppRoutes />
            <ScrollRestoration />
          </>
        ),
      },
    ]),
  );
  return <RouterProvider router={router} />;
}
