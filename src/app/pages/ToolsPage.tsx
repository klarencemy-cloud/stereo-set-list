import { useState } from "react";
import { Link } from "react-router-dom";
import { BoltIcon } from "../components/Icons";
import Metronome from "../components/Metronome";
import { usePageTitle } from "../components/usePageTitle";
import Tuner from "../components/Tuner";
import { useMe } from "../me";

const TOOLS = [
  { key: "tuner", label: "Tuner" },
  { key: "metronome", label: "Metronome" },
] as const;

export default function ToolsPage() {
  usePageTitle("Tools");
  const loggedOut = useMe().state.is === "out";
  // Phones show one tool at a time; both stay mounted, so switching never stops the microphone or the click.
  // Wide screens show both side by side.
  const [tool, setTool] = useState<"tuner" | "metronome">("tuner");
  return (
    <main className="page wide-page tools-page">
      <h1>Tools</h1>
      <div className="seg tool-tabs" role="tablist" aria-label="Tool">
        {TOOLS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`tool-tab-${t.key}`}
            aria-selected={tool === t.key}
            aria-controls={`tool-panel-${t.key}`}
            onClick={() => setTool(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="tool-panels">
        <div id="tool-panel-tuner" role="tabpanel" aria-label="Tuner panel" className={tool === "tuner" ? "tool-panel active" : "tool-panel"}>
          <Tuner />
        </div>
        <div
          id="tool-panel-metronome"
          role="tabpanel"
          aria-label="Metronome panel"
          className={tool === "metronome" ? "tool-panel active" : "tool-panel"}
        >
          <Metronome />
        </div>
      </div>
      {loggedOut && (
        <section className="card tools-sign-up" aria-label="Sign up">
          <span className="logo-circle" aria-hidden="true"><BoltIcon size={44} /></span>
          <div className="tools-sign-up-words">
            <p>
              <strong>Playing in a band?</strong>
            </p>
            <p className="muted">Log in to see your gigs, songs and recordings.</p>
          </div>
          <Link className="btn" to="/?login=signup">
            Sign up
          </Link>
        </section>
      )}
    </main>
  );
}
