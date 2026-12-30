import { fakeSwitch } from "./media";

/** A stand-in for the phone's light/dark setting until the test ends, which the test can switch while stage is open. */
export const fakeDarkMode = (dark: boolean) => fakeSwitch("(prefers-color-scheme: dark)", dark);
