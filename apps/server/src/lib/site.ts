import { ENV } from "../env.server";

const TRAILING_SLASH = /\/+$/;

/** Public web origin used in links (Discord embeds, RSS, notifications). */
export const SITE_ORIGIN = (ENV.PUBLIC_SITE_URL ?? ENV.BETTER_AUTH_URL).replace(
	TRAILING_SLASH,
	""
);

/** Absolute URL of a site path (`/forum/thread/1` → `https://…/forum/thread/1`). */
export const absoluteSiteUrl = (path = ""): string =>
	`${SITE_ORIGIN}${path.startsWith("/") || path === "" ? path : `/${path}`}`;

/** The name players know the site by, for text they read ("Welcome to Titan"). */
export const SITE_NAME = "Titan";

/** Sender named in staff/system notification copy ("Titan Support has …"). */
export const SUPPORT_SENDER = `${SITE_NAME} Support`;
