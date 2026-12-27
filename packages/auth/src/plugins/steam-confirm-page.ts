/**
 * The pages a native sign-in (Titan Launcher, the titan.tf app) shows in the
 * browser: the page it stops on before the one-time code goes to the app (see
 * steam.ts: custom-scheme callbacks never redirect silently), and the page it
 * ends on when it is cancelled or fails, so the tab never stays on Steam's
 * page or a blank one (#832).
 *
 * Each is one self-contained document: no script, inline CSS, the Titan mark as
 * inline SVG. The only outside files are the player's Steam avatar (https) and
 * the two site fonts, which the web app serves at a fixed public path; without
 * them the page falls back to the system font and still reads the same.
 */
import { isLoopbackCallback } from "./steam-loopback";

/** The URL's scheme (`titan-desktop:`), lower-cased, or null for relative URLs. */
export function schemeOf(url: string): string | null {
	const index = url.indexOf(":");
	if (index <= 0 || url.startsWith("/")) {
		return null;
	}
	return url.slice(0, index + 1).toLowerCase();
}

/** Names shown on the confirmation page for known native callback schemes. */
export const NATIVE_APP_NAMES: Record<string, string> = {
	"exp:": "Expo Go (development build)",
	"hype:": "the titan.tf app",
	"titan-desktop:": "Titan Launcher",
};

/** Schemes of our own apps: only these get the Titan mark on the app tile. */
const TITAN_APP_SCHEMES = new Set(["hype:", "titan-desktop:"]);

/**
 * The page's own Content-Security-Policy. The API's blanket policy is
 * `default-src 'none'`, which would strip the page's styles and the avatar,
 * so the server keeps this exact value for this one page (apps/server
 * `lib/page-csp.ts`). No script source: the page has no script.
 */
export const NATIVE_CONFIRM_CSP =
	"default-src 'none'; style-src 'unsafe-inline'; img-src https:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

/** Seconds the page stops offering "Continue" before the code really expires. */
const EXPIRY_MARGIN_SECONDS = 5;

const HTML_ESCAPES: Record<string, string> = {
	'"': "&quot;",
	"&": "&amp;",
	"'": "&#39;",
	"<": "&lt;",
	">": "&gt;",
};

export const escapeHtml = (text: string) =>
	text.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);

/**
 * The Titan mark (apps/web `site/logo.tsx`, the cut for sizes under 48px).
 * Every drawing carries its size as attributes, so the page stays readable
 * even if a browser drops its styles.
 */
const titanMark = (height: number) =>
	`<svg aria-hidden="true" width="${Math.round((height * 740) / 1008)}" height="${height}" viewBox="170 28 740 1008"><g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="5"><path d="M532.2 1024.5 451.2 910.8 484 355.8l48.3-11.7z"/><path d="M484 355.8 368.7 331.4l21.5-64.8c.7-2 2.5-3.4 4.6-3.4l142-4.7z"/><path d="M542.2 1024.5V344.1l48.3 11.7 32.8 555z"/><path d="m590.5 355.7-53.7-97.2 142.9 4.7c2.1.1 3.9 1.4 4.6 3.4l21.5 64.8z"/></g><g fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="40"><path d="M493.3 258.5v-144M581.3 258.5v-144" stroke-width="28"/><circle cx="536.8" cy="97.8" r="42.3"/><path d="m613.3 912.6 129.3-23.7c1-.2 1.8-1.2 1.6-2.2l-51.4-420.4c-.1-1 .5-2 1.5-2.2l188-43.2c.9-.2 1.6-1 1.6-1.9V297.2c0-1.3-1.2-2.2-2.4-2l-175.7 36.1-115.3 24.4"/><path d="m456.7 910.8-119.3-21.9c-1-.2-1.8-1.2-1.6-2.2l51.4-420.4c.1-1-.5-2-1.5-2.2l-188-43.2c-.9-.2-1.6-1-1.6-1.9V297.2c0-1.3 1.2-2.2 2.4-2l175.7 36.1L484 355.8"/></g></svg>`;

/** A plain window, for an app that is not one of ours. */
const OTHER_APP_MARK = `<svg aria-hidden="true" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="15" rx="3.5"/><path d="M3 9.5h18"/></svg>`;

const SHIELD = `<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.1 8 7.5 9.5 4.4-1.5 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2.2 2.2 4-4.2"/></svg>`;

const ARROW = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;

/**
 * Colours are the site's own (packages/ui `globals.css`): Titan blue takes
 * dark ink, never white. The page behind the card is one plain colour.
 */
const STYLE = `
@font-face{font-family:"Hanken Grotesk";src:url(/fonts/email/HankenGrotesk-Variable.woff2) format("woff2");font-weight:100 900;font-display:swap}
@font-face{font-family:"Mona Sans";src:url(/fonts/email/MonaSans-Variable.woff2) format("woff2");font-weight:200 900;font-stretch:75% 125%;font-display:swap}
:root{color-scheme:dark;--bg:oklch(0.13 0.012 245);--card:oklch(0.185 0.006 245);--well:oklch(0.245 0.008 245);--ink:oklch(0.965 0.008 245);--soft:oklch(0.72 0.02 245);--brand:oklch(0.837 0.129 216.1);--brand-ink:oklch(0.21 0.02 245);--accent:var(--brand);--shade:rgb(0 0 0/.4)}
@media (prefers-color-scheme:light){:root{color-scheme:light;--bg:oklch(0.94 0.02 232);--card:oklch(1 0 0);--well:oklch(0.955 0.008 245);--ink:oklch(0.21 0.02 245);--soft:oklch(0.47 0.02 245);--accent:oklch(0.5 0.09 224);--shade:rgb(15 23 42/.1)}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;padding:32px 16px;background:var(--bg);color:var(--ink);font:16px/1.5 "Hanken Grotesk",system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased;overflow-x:hidden}
svg{display:block}
.brand{display:flex;align-items:center;gap:10px;font:800 15px/1 "Mona Sans","Hanken Grotesk",system-ui,sans-serif;font-stretch:120%;letter-spacing:.04em;text-transform:uppercase}
main{width:100%;max-width:432px;padding:36px 32px 28px;border-radius:28px;background:var(--card);box-shadow:0 1px 3px var(--shade);text-align:center}
.pair{display:flex;align-items:center;justify-content:center;gap:14px}
.who,.app{position:relative;flex:none;display:grid;place-items:center;width:72px;height:72px;overflow:hidden}
.who{border-radius:50%;background:var(--well);color:var(--soft);font:800 28px/1 "Mona Sans","Hanken Grotesk",system-ui,sans-serif;text-transform:uppercase}
.who img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.app{border-radius:22px;background:var(--brand);color:var(--brand-ink)}
.app.other{background:var(--well);color:var(--soft)}
.dots{display:flex;gap:6px}
.dots i{width:6px;height:6px;border-radius:50%;background:var(--accent);animation:hop 1.6s ease-in-out infinite both}
.dots i:nth-child(2){animation-delay:.2s}
.dots i:nth-child(3){animation-delay:.4s}
.dots.still i{animation:none;opacity:.28}
.sign{flex:none;display:grid;place-items:center;width:72px;height:72px;border-radius:50%;background:var(--well);color:var(--soft)}
@keyframes hop{0%,70%,100%{opacity:.28;transform:none}35%{opacity:1;transform:scale(1.35)}}
h1{margin:26px 0 0;font:800 26px/1.12 "Mona Sans","Hanken Grotesk",system-ui,sans-serif;font-stretch:120%;word-spacing:.12em;text-transform:uppercase;text-wrap:balance;overflow-wrap:anywhere}
.as{margin:14px 0 0;font-size:17px;color:var(--soft);overflow-wrap:anywhere}
.as strong{color:var(--ink);font-weight:700}
.warn{display:flex;gap:12px;margin:24px 0 0;padding:14px 16px;border-radius:16px;background:var(--well);color:var(--soft);font-size:14px;line-height:1.45;text-align:left}
.warn svg{flex:none;margin-top:1px;color:var(--accent)}
.act{position:relative;display:grid;gap:10px;margin-top:20px}
.go,.no,.late{display:flex;align-items:center;justify-content:center;gap:8px;min-height:54px;padding:8px 16px;border-radius:16px;font-weight:700;font-size:16px;text-decoration:none}
.go{background:var(--brand);color:var(--brand-ink);transition:filter .15s,transform .15s;animation:gone 0s linear var(--ttl) forwards}
.go:hover{filter:brightness(1.07)}
.go:active{transform:scale(.985)}
.no{background:var(--well);color:var(--ink);transition:filter .15s}
.no:hover{filter:brightness(1.08)}
a:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.late{position:absolute;inset:0 0 auto;margin:0;background:var(--well);color:var(--ink);font-weight:600;font-size:15px;line-height:1.3;visibility:hidden;animation:shown 0s linear var(--ttl) forwards}
.note{position:relative;margin:18px 0 0;font-size:13px;color:var(--soft);text-wrap:balance}
.live{animation:gone 0s linear var(--ttl) forwards}
.dead{display:block;position:absolute;inset:0;visibility:hidden;animation:shown 0s linear var(--ttl) forwards}
@keyframes gone{to{visibility:hidden}}
@keyframes shown{to{visibility:visible}}
@media (max-width:420px){main{padding:30px 22px 24px;border-radius:24px}h1{font-size:23px}}
@media (prefers-reduced-motion:reduce){.dots i{animation:none}}
`;

/** "1 minute", "2 minutes" or "45 seconds". */
function plainDuration(seconds: number): string {
	if (seconds % 60 !== 0) {
		return `${seconds} seconds`;
	}
	const minutes = seconds / 60;
	return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/** The player's picture, or the first letter of their name when there is none. */
function avatar(account: { image?: string | null; name: string }): string {
	const initial = escapeHtml(Array.from(account.name.trim())[0] ?? "");
	const image = account.image?.startsWith("https://")
		? `<img src="${escapeHtml(account.image)}" alt="" width="72" height="72">`
		: "";
	return `<span class="who" aria-hidden="true">${initial}${image}</span>`;
}

/** The headers every page here sends: never cached, framed or sniffed. */
function pageResponse(html: string): Response {
	return new Response(html, {
		headers: {
			"cache-control": "no-store",
			"content-security-policy": NATIVE_CONFIRM_CSP,
			"content-type": "text/html; charset=utf-8",
			pragma: "no-cache",
			"referrer-policy": "no-referrer",
			"x-content-type-options": "nosniff",
			"x-frame-options": "DENY",
		},
		status: 200,
	});
}

/** The document around a page's card. `head` adds tags to the head. */
function pageHtml(input: {
	body: string;
	head?: string;
	style?: string;
	title: string;
}): string {
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark light">
${input.head ?? ""}<title>${input.title}</title>
<style>${input.style ?? ""}${STYLE}</style></head>
<body>
<div class="brand">${titanMark(28)}Titan</div>
<main>
${input.body}
</main></body></html>`;
}

/** The app's name for the page, and the short form used in the small print. */
function appNames(url: string) {
	// The portable launcher's loopback callback is Titan Launcher too.
	const scheme = isLoopbackCallback(url)
		? "titan-desktop:"
		: (schemeOf(url) ?? "");
	const app = escapeHtml(NATIVE_APP_NAMES[scheme] ?? `an app (${scheme}//)`);
	return {
		app,
		appShort: scheme in NATIVE_APP_NAMES ? app : "the app",
		tile: TITAN_APP_SCHEMES.has(scheme)
			? `<span class="app">${titanMark(46)}</span>`
			: `<span class="app other">${OTHER_APP_MARK}</span>`,
	};
}

/**
 * Confirmation page shown before a custom-scheme redirect (RFC 8252 §8.6: a
 * custom scheme is not proof of which app receives the code). Names the
 * account and the app; nothing is handed to the app until the user taps.
 * `expiresInSeconds` is the one-time code's lifetime: the page stops offering
 * "Continue" just before it runs out (a CSS timer; the two `hidden` lines are
 * its "timed out" state, and stay hidden if a browser drops the styles).
 * `cancelURL` is our own page (nativeResultPage, "cancelled"): it voids the
 * code and tells the app, so the tab does not stay on this page.
 */
export function nativeConfirmPage(input: {
	account: { image?: string | null; name: string };
	cancelURL: string;
	continueURL: string;
	expiresInSeconds: number;
}): Response {
	const { app, appShort, tile } = appNames(input.continueURL);
	const ttl = Math.max(1, input.expiresInSeconds - EXPIRY_MARGIN_SECONDS);
	return pageResponse(
		pageHtml({
			body: `<div class="pair">${avatar(input.account)}<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>${tile}</div>
<h1>Sign in to ${app}?</h1>
<p class="as">Signing in as <strong>${escapeHtml(input.account.name)}</strong></p>
<p class="warn">${SHIELD}<span>Only continue if you started this sign-in yourself from ${app} on this device. If you did not, cancel: another app may be trying to sign in to your account.</span></p>
<div class="act">
<a class="go" href="${escapeHtml(input.continueURL)}" rel="noreferrer">Continue${ARROW}</a>
<a class="no" href="${escapeHtml(input.cancelURL)}" rel="noreferrer">Cancel</a>
<p class="late" hidden>This sign-in timed out.</p>
</div>
<p class="note"><span class="live">Once ${appShort} opens you are signed in, and you can close this tab. Nothing happened? Press Continue again: it works for ${plainDuration(input.expiresInSeconds)}.</span><span class="dead" hidden>Start the sign-in again from ${appShort}. You can close this tab.</span></p>`,
			style: `:root{--ttl:${ttl}s}`,
			title: "Continue sign-in",
		})
	);
}

/** How a native sign-in ended, when it did not end in the app. */
export type NativeResult =
	| { kind: "banned"; banURL: string }
	| { kind: "cancelled" }
	| { kind: "ended" }
	| { kind: "failed"; reason: "ours" | "steam" }
	| { kind: "moved" };

const CROSS = `<svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>`;

const BLOCKED = `<svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/></svg>`;

const BACK = `<svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`;

/** The words and the sign of each ending; `app` is already escaped. */
function resultText(result: NativeResult, app: string, appShort: string) {
	switch (result.kind) {
		case "cancelled":
			return {
				heading: "Sign-in cancelled",
				sign: BACK,
				text: `Nothing was shared with ${app}. You can close this tab.`,
				title: "Sign-in cancelled",
			};
		case "ended":
			return {
				heading: "This sign-in has ended",
				sign: BACK,
				text: `It was cancelled or timed out, so nothing was shared. Start a new one from ${appShort}, and close this tab.`,
				title: "Sign-in ended",
			};
		case "banned":
			return {
				heading: "This account is banned",
				sign: BLOCKED,
				text: `This Steam account can't sign in to ${app}. See the ban and how to appeal it below.`,
				title: "Sign-in refused",
			};
		case "moved":
			return {
				heading: "This account was moved",
				sign: CROSS,
				text: `It belongs to another Steam account now, so nothing was shared with ${app}. Press Sign in again in ${appShort} and use that Steam account.`,
				title: "Account moved",
			};
		default:
			return {
				heading: "Sign-in didn't finish",
				sign: CROSS,
				text:
					result.reason === "steam"
						? `Steam could not confirm this sign-in, so nothing was shared with ${app}. Press Sign in again in ${appShort}.`
						: `Something went wrong on our side, so nothing was shared with ${app}. Press Sign in again in ${appShort}; if it keeps failing, tell us on Discord.`,
				title: "Sign-in failed",
			};
	}
}

/**
 * The page a native sign-in ends on when it is cancelled or fails. It hands
 * the error to the app at `appURL` (a custom-scheme link with `?error=`), so
 * the app stops waiting: once by itself a moment after the page shows (meta
 * refresh, no script), and again from the button. Without `appURL` (a cancel
 * link opened twice) it only says the sign-in has ended. A ban goes back by
 * itself only to the installed launcher: the phone app closes its browser and
 * the portable launcher replaces the page, so the ban would be gone at once.
 */
export function nativeResultPage(input: {
	appURL: string | null;
	result: NativeResult;
}): Response {
	const { app, appShort, tile } = input.appURL
		? appNames(input.appURL)
		: { app: "the app", appShort: "the app", tile: "" };
	const words = resultText(input.result, app, appShort);
	const href = input.appURL ? escapeHtml(input.appURL) : null;
	const goesBack =
		input.appURL !== null &&
		(input.result.kind !== "banned" ||
			schemeOf(input.appURL) === "titan-desktop:");
	const links = [
		input.result.kind === "banned"
			? `<a class="go" href="${escapeHtml(input.result.banURL)}" rel="noreferrer">See the ban${ARROW}</a>`
			: null,
		href
			? `<a class="${input.result.kind === "banned" ? "no" : "go"}" href="${href}" rel="noreferrer">Back to ${appShort}${input.result.kind === "banned" ? "" : ARROW}</a>`
			: null,
	].filter(Boolean);
	const pair = tile
		? `<div class="pair"><span class="sign">${words.sign}</span><span class="dots still" aria-hidden="true"><i></i><i></i><i></i></span>${tile}</div>`
		: `<div class="pair"><span class="sign">${words.sign}</span></div>`;
	return pageResponse(
		pageHtml({
			body: `${pair}
<h1>${words.heading}</h1>
<p class="as">${words.text}</p>${links.length > 0 ? `\n<div class="act">\n${links.join("\n")}\n</div>` : ""}${goesBack ? `\n<p class="note">${appShort} should come back by itself. If it doesn't, use the button above.</p>` : ""}`,
			head: goesBack
				? `<meta http-equiv="refresh" content="1;url=${href}">\n`
				: "",
			title: words.title,
		})
	);
}
