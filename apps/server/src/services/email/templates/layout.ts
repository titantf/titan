// Shared email layout: a 600 px table with inline styles, the TITAN text mark
// and Titan blue (#4bdeff, ink text on it, never white). No remote fonts,
// images, tracking pixels or click tracking: every link is a plain https link
// to the site. Every value that reaches the HTML goes through `esc`.
import { escapeHtml } from "../../../lib/sanitize";
import { absoluteSiteUrl } from "../../../lib/site";

/** What the pipeline (core) passes to every template. */
export interface EmailContext {
	readonly locale: string;
	readonly name: string;
	/** One-click unsubscribe link for the mail's category; null for required mail. */
	readonly unsubscribeUrl: string | null;
}

export const COLORS = {
	brand: "#4bdeff",
	brandInk: "#0f1720",
	card: "#ffffff",
	ink: "#1b2230",
	line: "#e3e8ef",
	muted: "#5b6676",
	page: "#eef1f5",
} as const;

const FONT =
	"-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export const esc = (value: unknown): string => escapeHtml(String(value ?? ""));

const SAFE_URL = /^https?:\/\//iu;

/** An absolute http(s) URL, or the site URL of a path. Anything else becomes the site root. */
export function linkUrl(target: string): string {
	if (SAFE_URL.test(target)) {
		return target;
	}
	return absoluteSiteUrl(target.startsWith("/") ? target : "/");
}

/** Where players change what we send (the Settings email section). */
export const EMAIL_SETTINGS_PATH = "/settings";

const LINE_BREAKS = /[\r\n\t]+/gu;
const SPACES = / {2,}/gu;
const SUBJECT_MAX = 150;

/** One header-safe line: no CR/LF (header injection), no runs of spaces, capped. */
export function subjectLine(text: string): string {
	const line = text.replace(LINE_BREAKS, " ").replace(SPACES, " ").trim();
	return line.length > SUBJECT_MAX
		? `${line.slice(0, SUBJECT_MAX - 3)}...`
		: line;
}

/** A locale Intl accepts, falling back to English. */
export function safeLocale(locale: string): string {
	try {
		return Intl.getCanonicalLocales(locale)[0] ?? "en";
	} catch {
		return "en";
	}
}

export const formatNumber = (value: number, locale: string): string =>
	new Intl.NumberFormat(safeLocale(locale)).format(Math.round(value));

/** Credits are integer cents, shown as dollars like the site does. */
export const formatCents = (cents: number, locale: string): string =>
	`$${new Intl.NumberFormat(safeLocale(locale), {
		maximumFractionDigits: 2,
		minimumFractionDigits: 2,
	}).format(cents / 100)}`;

/** Seconds as "12 h 5 min" (or "45 min", "less than a minute"). */
export function formatDuration(seconds: number): string {
	const minutes = Math.floor(Math.max(0, seconds) / 60);
	if (minutes < 1) {
		return "less than a minute";
	}
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	if (hours === 0) {
		return `${rest} min`;
	}
	return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatDate(iso: string | Date, locale: string): string {
	const date = iso instanceof Date ? iso : new Date(iso);
	if (Number.isNaN(date.getTime())) {
		return "";
	}
	return new Intl.DateTimeFormat(safeLocale(locale), {
		dateStyle: "long",
		timeZone: "UTC",
	}).format(date);
}

/* -------------------------------------------------------------------------- */
/* Blocks: each returns { html, text } so the text part never drifts.         */
/* -------------------------------------------------------------------------- */

export interface Block {
	readonly html: string;
	readonly text: string;
}

export const paragraph = (text: string): Block => ({
	html: `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${COLORS.ink};">${esc(text)}</p>`,
	text,
});

export const note = (text: string): Block => ({
	html: `<p style="margin:0 0 16px;font-size:14px;line-height:20px;color:${COLORS.muted};">${esc(text)}</p>`,
	text,
});

export const heading = (text: string): Block => ({
	html: `<h2 style="margin:24px 0 12px;font-size:18px;line-height:24px;font-weight:700;color:${COLORS.ink};">${esc(text)}</h2>`,
	text: `\n${text.toUpperCase()}`,
});

/** A big code (verification): monospace, spaced, easy to copy. */
export const codeBlock = (code: string): Block => ({
	html: `<p style="margin:0 0 16px;padding:16px;border:1px solid ${COLORS.line};border-radius:8px;text-align:center;font-family:Menlo,Consolas,monospace;font-size:32px;line-height:40px;letter-spacing:8px;font-weight:700;color:${COLORS.ink};">${esc(code)}</p>`,
	text: `    ${code}`,
});

export const button = (label: string, target: string): Block => {
	const url = linkUrl(target);
	return {
		html: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr><td style="border-radius:8px;background:${COLORS.brand};" class="t-btn"><a href="${esc(url)}" style="display:inline-block;padding:12px 20px;font-size:16px;line-height:20px;font-weight:700;color:${COLORS.brandInk};text-decoration:none;border-radius:8px;">${esc(label)}</a></td></tr></table>`,
		text: `${label}: ${url}`,
	};
};

export interface StatRow {
	readonly hint?: string | null;
	readonly label: string;
	readonly value: string;
}

/** Label / value rows (recaps, receipts). */
export function statTable(rows: readonly StatRow[]): Block {
	if (rows.length === 0) {
		return { html: "", text: "" };
	}
	const cells = rows
		.map(
			(row) =>
				`<tr><td style="padding:10px 0;border-bottom:1px solid ${COLORS.line};font-size:15px;line-height:20px;color:${COLORS.muted};" class="t-muted t-line">${esc(row.label)}</td><td style="padding:10px 0;border-bottom:1px solid ${COLORS.line};font-size:15px;line-height:20px;font-weight:700;color:${COLORS.ink};text-align:right;" class="t-ink t-line">${esc(row.value)}${row.hint ? `<br><span style="font-size:13px;font-weight:400;color:${COLORS.muted};" class="t-muted">${esc(row.hint)}</span>` : ""}</td></tr>`
		)
		.join("");
	return {
		html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px;border-collapse:collapse;">${cells}</table>`,
		text: rows
			.map(
				(row) =>
					`- ${row.label}: ${row.value}${row.hint ? ` (${row.hint})` : ""}`
			)
			.join("\n"),
	};
}

/* -------------------------------------------------------------------------- */
/* Document                                                                   */
/* -------------------------------------------------------------------------- */

export interface LayoutInput {
	readonly blocks: readonly Block[];
	readonly ctx: EmailContext;
	/** Category name in the unsubscribe line ("monthly recap emails"). Null = required mail. */
	readonly optOutLabel: string | null;
	/** Hidden inbox preview line. */
	readonly preheader: string;
	readonly subject: string;
	readonly title: string;
}

/** Dark mode for clients that honour it (Apple Mail, some Outlook builds). */
const DARK_CSS =
	"@media (prefers-color-scheme: dark){.t-page{background:#0b0f14 !important}.t-card{background:#141a22 !important;border-color:#263040 !important}.t-ink,.t-card p,.t-card h1,.t-card h2{color:#e6edf5 !important}.t-muted{color:#9aa7b8 !important}.t-line{border-color:#263040 !important}.t-foot,.t-foot p{color:#9aa7b8 !important}.t-foot a{color:#4bdeff !important}}";

function footer(ctx: EmailContext, optOutLabel: string | null): Block {
	const settingsUrl = linkUrl(EMAIL_SETTINGS_PATH);
	const link = (url: string, label: string) =>
		`<a href="${esc(url)}" style="color:${COLORS.muted};text-decoration:underline;">${esc(label)}</a>`;
	if (optOutLabel === null) {
		const text =
			"This is a required account email, sent to the address you confirmed on titan.tf.";
		return {
			html: `<p style="margin:0 0 8px;">${esc(text)}</p><p style="margin:0;">${link(settingsUrl, "Email settings")}</p>`,
			text: `${text}\nEmail settings: ${settingsUrl}`,
		};
	}
	const why = `You get this because ${optOutLabel} are on in your titan.tf email settings.`;
	const unsubscribe = ctx.unsubscribeUrl
		? {
				html: `${link(ctx.unsubscribeUrl, `Unsubscribe from ${optOutLabel}`)} &middot; `,
				text: `Unsubscribe from ${optOutLabel}: ${ctx.unsubscribeUrl}\n`,
			}
		: { html: "", text: "" };
	return {
		html: `<p style="margin:0 0 8px;">${esc(why)}</p><p style="margin:0;">${unsubscribe.html}${link(settingsUrl, "Email settings")}</p>`,
		text: `${why}\n${unsubscribe.text}Email settings: ${settingsUrl}`,
	};
}

/** The whole document (html + text) around a template's blocks. */
export function renderLayout(input: LayoutInput): {
	html: string;
	subject: string;
	text: string;
} {
	const { blocks, ctx, optOutLabel, preheader, title } = input;
	const greeting = paragraph(ctx.name ? `Hi ${ctx.name},` : "Hi,");
	const body = [greeting, ...blocks];
	const foot = footer(ctx, optOutLabel);
	const lang = esc(safeLocale(ctx.locale));
	const html = `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(input.subject)}</title>
<style>${DARK_CSS}</style>
</head>
<body style="margin:0;padding:0;background:${COLORS.page};" class="t-page">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLORS.page};" class="t-page">
<tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;font-family:${FONT};">
<tr><td style="padding:0 0 16px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:${COLORS.brand};border-radius:6px;padding:6px 10px;font-family:${FONT};font-size:18px;line-height:20px;font-weight:800;letter-spacing:3px;color:${COLORS.brandInk};">TITAN</td></tr></table>
</td></tr>
<tr><td style="background:${COLORS.card};border:1px solid ${COLORS.line};border-radius:12px;padding:32px 28px;" class="t-card">
<h1 style="margin:0 0 20px;font-size:24px;line-height:30px;font-weight:800;color:${COLORS.ink};">${esc(title)}</h1>
${body.map((b) => b.html).join("\n")}
</td></tr>
<tr><td style="padding:20px 8px 0;font-size:13px;line-height:19px;color:${COLORS.muted};" class="t-foot">
${foot.html}
<p style="margin:8px 0 0;">TITAN &middot; titan.tf</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`;
	const text = [
		title,
		"",
		...body.map((b) => b.text).filter((t) => t !== ""),
		"",
		"--",
		foot.text,
		"TITAN - titan.tf",
		"",
	].join("\n");
	return { html, subject: subjectLine(input.subject), text };
}
