import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { keepFocus } from "./keepFocus";
import { MOVE_HASH, newAddress, receiveMove } from "./moveDevice";
import { registerServiceWorker, removeOfflineCopies } from "./offline";
import MovedPage from "./pages/MovedPage";
import "./styles.css";

const movedTo = newAddress();

// Before the first render: components read their settings when they first appear.
if (!movedTo && location.hash.startsWith(MOVE_HASH)) {
  try {
    receiveMove(location.hash, localStorage);
  } catch {
    // Storage blocked: even naming localStorage throws then. The app opens without the settings.
  }
  history.replaceState(null, "", location.pathname + location.search);
}

keepFocus();
createRoot(document.getElementById("root")!).render(<StrictMode>{movedTo ? <MovedPage address={movedTo} /> : <App />}</StrictMode>);

// The old address has no app to open offline any more.
if (movedTo) void removeOfflineCopies();
else registerServiceWorker();
