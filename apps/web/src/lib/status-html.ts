/**
 * Self-contained status page the proxy answers with (503): the maintenance
 * switch and the API-down state. Plain HTML, because Next serves a rewrite
 * to a prerendered page with 200 whatever status the rewrite asks for, which
 * caches and monitors would take for a healthy page. The in-app versions are
 * `/maintenance` and the error boundaries' API-down screen
 * (components/core/api-down-screen.tsx), with the same copy.
 *
 * Looks like the site: its colour tokens (light, and dark by default like
 * the site's theme setting), the Titan mark and name linking home on top,
 * where to follow along (Discord, Steam group) and the footer's help and
 * rules links, so the chrome stays usable while the API is down.
 */
import { FOLLOW_LINKS } from "./api-down-copy";
import { markSvg } from "./brand-mark";
import { statusPageScript, THEME_SCRIPT } from "./status-page-script";

const HTML_ESCAPES: Record<string, string> = {
	'"': "&quot;",
	"&": "&amp;",
	"'": "&#39;",
	"<": "&lt;",
	">": "&gt;",
};
const HTML_SPECIAL = /[&<>"']/g;

export const escapeHtml = (text: string): string =>
	text.replace(HTML_SPECIAL, (char) => HTML_ESCAPES[char] ?? char);

/** The footer's links (the site footer's help and rules columns, short). */
const FOOTER_LINKS: { href: string; title: string }[] = [
	{ href: "/help", title: "Help" },
	{ href: "/support", title: "Support" },
	{ href: "/rules", title: "Rules" },
	{ href: "/terms", title: "Terms" },
	{ href: "/privacy", title: "Privacy" },
];

/** The API-down parts: the second line's time and the re-check line. */
export interface StatusRecheck {
	/** Seconds between two asks of `/readyz`. */
	everySeconds: number;
	/** The page's CSP nonce (the scripts need it). */
	nonce: string;
	/** The SGT time ("16:30 SGT") and its ISO moment, when a time is ahead. */
	time: { iso: string; sgt: string } | null;
}

const STYLE = `:root{color-scheme:dark;--bg:oklch(0 0 0);--fg:oklch(0.965 0.008 245);--muted:oklch(0.72 0.02 245);--card:oklch(0.17 0.008 245)}
:root.light{color-scheme:light;--bg:oklch(1 0 0);--fg:oklch(0.21 0.02 245);--muted:oklch(0.47 0.02 245);--card:oklch(0.971 0.005 245)}
*{box-sizing:border-box}
body{margin:0;min-height:100svh;display:flex;flex-direction:column;background:var(--bg);color:var(--fg);font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;border-radius:4px;text-decoration:none}
a:hover{text-decoration:underline}
a:focus-visible{outline:2px solid var(--muted);outline-offset:2px}
header{display:flex;align-items:center;height:48px;padding:0 16px}
.brand{display:flex;align-items:center;gap:6px;font-weight:900;font-size:1.125rem;line-height:1;letter-spacing:-0.01em;text-transform:uppercase}
.brand:hover{text-decoration:none}
.mark{display:block;width:28px;height:28px;padding:1px}
main{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:64px 16px;text-align:center}
.icon{color:var(--muted);width:40px;height:40px}
h1{font-size:1.25rem;line-height:1.75rem;font-weight:600;letter-spacing:-0.025em;margin:0;text-wrap:balance}
p{margin:0}
.line{max-width:28rem;color:var(--muted);font-size:.875rem;line-height:1.25rem;text-wrap:balance}
.line.timed{min-height:2.5rem}
.follow a{color:var(--fg);text-decoration:underline;text-underline-offset:3px}
.recheck{color:var(--muted);font-size:.75rem;line-height:1rem;min-height:1rem;font-variant-numeric:tabular-nums}
footer{padding:24px 16px 32px;color:var(--muted);font-size:.75rem;line-height:1rem;text-align:center}
footer .owner{color:var(--fg);font-size:.875rem;font-weight:600}
footer nav{display:flex;flex-wrap:wrap;justify-content:center;gap:6px 16px;margin-bottom:12px;font-size:.875rem}`;

/** lucide "database" (the icon of the API-down screen), static: no spinner. */
const ICON = `<svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/></svg>`;

function secondLine(description: string, recheck?: StatusRecheck): string {
	if (!recheck?.time) {
		return `<p class="line" id="back">${escapeHtml(description)}</p>`;
	}
	const { iso, sgt } = recheck.time;
	return `<p class="line timed" id="back" data-until="${escapeHtml(iso)}">Back about ${escapeHtml(sgt)}<span id="local"></span>.</p>`;
}

/** "Updates on Discord and the Steam group." with the real links. */
const followLine = (): string => {
	const [discord, steam] = FOLLOW_LINKS.map(
		(link) =>
			`<a href="${escapeHtml(link.href)}" rel="noopener">${escapeHtml(link.label)}</a>`
	);
	return `<p class="line follow">Updates on ${discord} and the ${steam}.</p>`;
};

const footer = (year: number, links: string) =>
	`<footer><nav aria-label="Help and legal">${links}</nav><p><span class="owner">© ${year} Titan</span> · Not affiliated with Valve Corporation or Steam.</p></footer>`;

const script = (nonce: string, code: string) =>
	`<script nonce="${escapeHtml(nonce)}">${code}</script>`;

export function statusPageHtml({
	description,
	detail,
	nonce,
	recheck,
	title,
}: {
	/** The time line ("Back soon.", "Back about 16:30 SGT."). */
	description: string;
	/** A line between the headline and the time (what an import is), or none. */
	detail?: string | null;
	/** The page's CSP nonce without a re-check: the theme script still runs. */
	nonce?: string;
	/** Set on the API-down page: re-checks `/readyz` and reloads when the API is back. */
	recheck?: StatusRecheck;
	title: string;
}): string {
	const year = new Date().getFullYear();
	const links = FOOTER_LINKS.map(
		(link) => `<a href="${link.href}">${escapeHtml(link.title)}</a>`
	).join("");
	const pageNonce = recheck?.nonce ?? nonce;
	const head = pageNonce ? script(pageNonce, THEME_SCRIPT) : "";
	const detailHtml = detail
		? `<p class="line">${escapeHtml(detail)}</p>\n`
		: "";
	const tail = recheck
		? `<p class="recheck" id="recheck" aria-live="polite">Checking again in ${recheck.everySeconds} s.</p>
</main>
${footer(year, links)}
${script(recheck.nonce, statusPageScript(recheck.everySeconds))}`
		: `</main>
${footer(year, links)}`;
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
${head}
</head>
<body>
<header><a class="brand" href="/" aria-label="Titan home">${markSvg("mark")}<span aria-hidden="true">Titan</span></a></header>
<main data-status-page="">
${ICON}
<h1>${escapeHtml(title)}</h1>
${detailHtml}${secondLine(description, recheck)}
${followLine()}
${tail}
</body>
</html>
`;
}
