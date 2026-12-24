import { matchPath } from "react-router-dom";

/** Pages that need neither a login nor the site: they open for everyone, also with no signal. */
const OPEN_PAGES = ["/tools", "/privacy"];

export const isOpenPage = (pathname: string) => OPEN_PAGES.some((page) => matchPath(page, pathname) !== null);
