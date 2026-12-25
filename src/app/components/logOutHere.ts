import { loadPage } from "../loadPage";
import { LOG_OUT_FAILED, logOut } from "../me";
import type { ToSend } from "./useSend";
import { asUs } from "./useSure";
import { Told, explain } from "../noSignal";

/** Logging out on this phone, from any page that offers it. */
export const LOG_OUT_HERE: ToSend = {
  toDo: "log out",
  work: async () => {
    if (!(await asUs(logOut))) throw new Told(LOG_OUT_FAILED);
    loadPage("/", "replace");
    return "leaving";
  },
  explain,
};
