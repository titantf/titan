// Design tokens for every titan.tf email (Designer 2, 12 Dec 2026 spec:
// Shared/design/titan-email-spec-1212.md). Titan blue always carries ink
// text, never white. Every value that reaches the HTML goes through `esc`.
import { escapeHtml } from "../../../lib/sanitize";
import { absoluteSiteUrl } from "../../../lib/site";

export const COLORS = {
	blue: "#4bdeff",
	body: "#2a3441",
	ink: "#111921",
	muted: "#5b6676",
	page: "#ffffff",
	surface: "#f1f4f7",
} as const;

export const DARK = {
	body: "#d3dae3",
	ink: "#f1f5f9",
	muted: "#9aa7b8",
	page: "#000000",
	surface: "#12171d",
} as const;

/** Kicker pill tones. Red is for bans only; there is no orange. */
export const TONES = {
	blue: { bg: COLORS.blue, fg: COLORS.ink },
	green: { bg: "#729e42", fg: COLORS.ink },
	red: { bg: "#b8383b", fg: "#ffffff" },
	yellow: { bg: "#e7b53c", fg: COLORS.ink },
} as const;
export type Tone = keyof typeof TONES;

export const TEXT_FONT =
	"'Hanken Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif";
export const DISPLAY_FONT =
	"'Mona Sans','Hanken Grotesk','Helvetica Neue',Helvetica,Arial,sans-serif";

/** Stable font URLs (apps/web/public/fonts/email), not hashed build names. */
export const FONT_BASE = absoluteSiteUrl("/fonts/email");
export const LOCKUP = {
	dark: absoluteSiteUrl("/brand/kit/lockup/titan-lockup-white.png"),
	light: absoluteSiteUrl("/brand/kit/lockup/titan-lockup-ink.png"),
} as const;

const NOT_WORD = /[^a-z0-9]+/g;
const EDGE_DASH = /^-|-$/g;

/** A stable class name from a label ("Collector's" → "collector-s"). */
export const slug = (value: string): string =>
	value.toLowerCase().replace(NOT_WORD, "-").replace(EDGE_DASH, "");

export const esc = (value: unknown): string => escapeHtml(String(value ?? ""));

const SAFE_URL = /^https?:\/\//i;

/** An absolute http(s) URL, or the site URL of a path. Anything else becomes the site root. */
export function linkUrl(target: string): string {
	if (SAFE_URL.test(target)) {
		return target;
	}
	return absoluteSiteUrl(target.startsWith("/") ? target : "/");
}

const HTTPS_URL = /^https:\/\//i;
const MAIL_IMAGE = /\.(png|jpe?g|gif)$/i;

/**
 * An image every mail client shows: PNG, JPG or GIF (no SVG or webp, Outlook
 * shows neither), on https or a site path. Anything else is null, and the
 * block that wanted it drops the picture rather than show a broken one.
 */
export function mailImageUrl(src: string | null | undefined): string | null {
	const value = (src ?? "").trim();
	if (!value) {
		return null;
	}
	let url: URL;
	try {
		url = new URL(value, absoluteSiteUrl("/"));
	} catch {
		return null;
	}
	const site = new URL(absoluteSiteUrl("/")).origin;
	const absolute =
		HTTPS_URL.test(value) || value.startsWith("/") || url.origin === site;
	if (!(absolute && MAIL_IMAGE.test(url.pathname))) {
		return null;
	}
	return value.startsWith("/") ? absoluteSiteUrl(value) : url.toString();
}

/** Static email art (apps/web/public/email): stable URLs, PNG only. */
export const emailArt = (file: string): string =>
	absoluteSiteUrl(`/email/${file}`);

/** Team colours used by the season rank hero. */
export const TEAM = { red: "#b8383b", yellow: "#e7b53c" } as const;
