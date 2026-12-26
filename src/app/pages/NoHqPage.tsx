import { Link } from "react-router-dom";
import type { Me } from "../../shared/hq";
import ChoiceLink from "../components/ChoiceLink";
import { BoltIcon, ChevronRightIcon, KeyIcon, PlusIcon, SlidersIcon } from "../components/Icons";
import ScenePage from "../components/ScenePage";

export default function NoHqPage({ me }: { me: Me }) {
  return (
    <ScenePage
      title={`Hi ${me.displayName}. Where's your band?`}
      inRing={<BoltIcon />}
      className="no-hq"
      last={
        <Link className="text-button" to="/tools">
          <SlidersIcon size={18} />
          Just use the tuner and metronome
        </Link>
      }
    >
      <p className="muted">An HQ is your band's own space for gigs, songs and recordings. Only its members can see inside.</p>
      <div className="choice-cards">
        <ChoiceLink to="/hq/new" icon={<PlusIcon />} title="Create an HQ" line="Start a private space for your band" end={<ChevronRightIcon />} />
        <ChoiceLink to="/join" icon={<KeyIcon />} title="Join with a code" line="A bandmate can send you one" end={<ChevronRightIcon />} />
      </div>
    </ScenePage>
  );
}
