import { usePhone } from "./coveredPhone";
import { GIGS_AND_SONGS, noButtonLosesTheFocus } from "./focusPages";

// Apart from focus.test.ts, so they run at the same time.

usePhone();
noButtonLosesTheFocus(GIGS_AND_SONGS);
