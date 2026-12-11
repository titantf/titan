/**
 * The compact launcher strip on /servers can be closed. The choice is a
 * cookie, not localStorage, so the server leaves the strip out of the page
 * for a visitor who closed it: no flash and no jump on the next visit.
 */
export const LAUNCHER_STRIP_COOKIE = "titan-launcher-strip";
/** The value that means "closed". */
export const LAUNCHER_STRIP_CLOSED = "off";
/** 180 days, then the strip may show again. */
export const LAUNCHER_STRIP_COOKIE_MAX_AGE = 60 * 60 * 24 * 180;
