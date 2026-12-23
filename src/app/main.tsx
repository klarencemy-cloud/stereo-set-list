import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { MOVE_HASH, receiveMove } from "./moveDevice";
import { registerServiceWorker } from "./offline";

// Before the first render: components read their settings when they first appear.
if (location.hash.startsWith(MOVE_HASH)) {
  try {
    receiveMove(location.hash, localStorage);
  } catch {
    // Storage blocked: even naming localStorage throws then. The app opens without the settings.
  }
  history.replaceState(null, "", location.pathname + location.search);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

registerServiceWorker();
