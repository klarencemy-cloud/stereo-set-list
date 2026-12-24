import { Link } from "react-router-dom";
import type { Me } from "../../shared/hq";
import BoxPage from "../components/BoxPage";
import ChoiceLink from "../components/ChoiceLink";
import { ChevronRightIcon, KeyIcon, PlusIcon, SlidersIcon } from "../components/Icons";

/** For someone in no HQ. */
export default function NoHqPage({ me }: { me: Me }) {
  return (
    <BoxPage title={`Hi ${me.displayName}. Where's your band?`}>
      <p className="muted">An HQ is your band's own space for gigs, songs and recordings. Only its members can see inside.</p>
      <div className="choice-cards">
        <ChoiceLink to="/hq/new" icon={<PlusIcon />} title="Create an HQ" line="Start a private space for your band" end={<ChevronRightIcon />} />
        <ChoiceLink to="/join" icon={<KeyIcon />} title="Join with a code" line="A bandmate can send you one" end={<ChevronRightIcon />} />
      </div>
      <Link className="text-button icon-link" to="/tools">
        <SlidersIcon size={18} />
        Just use the tuner and metronome
      </Link>
    </BoxPage>
  );
}
