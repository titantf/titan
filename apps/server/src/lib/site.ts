import { ENV } from "../env.server";

const TRAILING_SLASH = /\/+$/u;

/** Public web origin used in links (Discord embeds, RSS, notifications). */
export const SITE_ORIGIN = (ENV.PUBLIC_SITE_URL ?? ENV.BETTER_AUTH_URL).replace(
	TRAILING_SLASH,
	""
);

/** Absolute URL of a site path (`/forum/thread/1` → `https://…/forum/thread/1`). */
export const absoluteSiteUrl = (path = ""): string =>
	`${SITE_ORIGIN}${path.startsWith("/") || path === "" ? path : `/${path}`}`;

/** Product name shown in user-facing copy (the web app's siteName). */
export const SITE_NAME = "Hype";

/** Sender named in staff/system notification copy ("Hype Support has …"). */
export const SUPPORT_SENDER = `${SITE_NAME} Support`;
