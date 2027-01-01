// Shared email layout (Designer 2, 12 Dec 2026, round 2): a white page (black
// in dark mode) with a 600 px column, the real titan lockup, an optional hero
// picture, a kicker pill, a big wide title, the blocks, a sign-off and a
// footer that says why the mail came. No
// tracking pixels or click tracking: every link is a plain https link to the
// site. Every value that reaches the HTML goes through `esc`.
import { type Block, paragraph } from "./blocks";
import { QUALITY_DARK_CSS } from "./media";
import {
	COLORS,
	DARK,
	DISPLAY_FONT,
	esc,
	FONT_BASE,
	LOCKUP,
	linkUrl,
	TEXT_FONT,
	TONES,
	type Tone,
} from "./tokens";

export {
	type Block,
	button,
	codeBlock,
	heading,
	label,
	list,
	note,
	paragraph,
	rich,
	type StatRow,
	stats,
	statTable,
} from "./blocks";
export {
	bigNumber,
	birthdayGift,
	fromLine,
	hero,
	type ItemRow,
	items,
	productRow,
	quote,
	rankHero,
} from "./media";
export { COLORS, emailArt, esc, linkUrl, type Tone } from "./tokens";

/** What the pipeline (core) passes to every template. */
export interface EmailContext {
	readonly locale: string;
	readonly name: string;
	/** One-click unsubscribe link for the mail's category; null for required mail. */
	readonly unsubscribeUrl: string | null;
}

/** Where players change what we send (the Settings email section). */
export const EMAIL_SETTINGS_PATH = "/settings";

const LINE_BREAKS = /[\r\n\t]+/g;
const SPACES = / {2,}/g;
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

/** "December 26, 2026 at 14:30 (UTC)", for a moment that matters to the minute. */
export function formatDateTime(iso: string | Date, locale: string): string {
	const date = iso instanceof Date ? iso : new Date(iso);
	const day = formatDate(date, locale);
	return day ? `${day} at ${date.toISOString().slice(11, 16)} (UTC)` : "";
}

/* -------------------------------------------------------------------------- */
/* Document                                                                   */
/* -------------------------------------------------------------------------- */

/** Who signs: player mail, ban and appeal mail, ticket replies. */
export type SignOff = "servers" | "staff" | "support";

const SIGN_OFF: Record<SignOff, { line: string; who: string }> = {
	servers: { line: "See you on the servers,", who: "Titan" },
	staff: { line: "", who: "Titan staff" },
	support: { line: "", who: "Titan support" },
};

export interface LayoutInput {
	/** The account is deleted: the footer has no settings link. */
	readonly accountGone?: boolean;
	readonly blocks: readonly Block[];
	readonly ctx: EmailContext;
	/** A picture under the lockup (`hero` block), 24 px above the kicker. */
	readonly hero?: Block | null;
	/** The pill above the title. */
	readonly kicker: { readonly label: string; readonly tone: Tone };
	/** Hidden inbox preview line. */
	readonly preheader: string;
	/**
	 * Why this kind of mail came, after "You get this because" ("recap emails
	 * are on"). Null = required mail (no unsubscribe link).
	 */
	readonly reason: string | null;
	/** Required mail: how we have the address, when it is not confirmed yet. */
	readonly sentTo?: string;
	/** Defaults to player mail ("Hey name," and "See you on the servers"). */
	readonly signOff?: SignOff;
	readonly subject: string;
	readonly title: string;
}

/** Phone sizes and dark mode for clients that honour them (Apple Mail, iOS). */
const CSS = `@font-face{font-family:'Hanken Grotesk';src:url('${FONT_BASE}/HankenGrotesk-Variable.woff2') format('woff2');font-weight:100 900;font-style:normal;}
@font-face{font-family:'Mona Sans';src:url('${FONT_BASE}/MonaSans-Variable.woff2') format('woff2');font-weight:200 900;font-stretch:75% 125%;font-style:normal;}
.t-dark-only{display:none;}
@media (min-width:600px){.t-stat{font-size:32px !important;line-height:36px !important;}.t-stat-l{font-size:26px !important;line-height:30px !important;}}
@media (max-width:480px){.t-wrap{padding:28px 20px 40px !important;}.t-title{font-size:24px !important;line-height:28px !important;}.t-btnwrap{width:100% !important;}.t-btn a{display:block !important;}.t-stat{font-size:26px !important;line-height:30px !important;}.t-statcell{padding:14px 24px !important;}.t-gaprow{height:14px !important;}.t-pair,.t-pair>tbody,.t-pair>tbody>tr,.t-pair>tbody>tr>.t-statcell{display:block !important;width:100% !important;box-sizing:border-box !important;}.t-pair>tbody>tr>.t-gut{display:block !important;width:100% !important;height:14px !important;}}
@media (prefers-color-scheme:dark){body,.t-page{background:${DARK.page} !important;}.t-ink{color:${DARK.ink} !important;}.t-body{color:${DARK.body} !important;}.t-muted{color:${DARK.muted} !important;}.t-surface{background:${DARK.surface} !important;}.t-foot a{color:${DARK.muted} !important;}.t-light-only{display:none !important;}.t-dark-only{display:inline-block !important;}${QUALITY_DARK_CSS}}
[data-ogsc] .t-light-only{display:none !important;}
[data-ogsc] .t-dark-only{display:inline-block !important;}`;

/**
 * Outlook on Windows draws mail with Word: it does not know max-width, takes
 * Times New Roman when the first font of a list is a web font, and scales by
 * the screen's DPI. So for it alone: Arial, 96 pixels to the inch, and a fixed
 * 600 px table around the column (MSO_OPEN, MSO_CLOSE). The `data-ogsc` rules
 * above are for Outlook.com and its phone app, which darken a mail themselves
 * and would show the white plate of the ink logo.
 */
const MSO_HEAD = `<!--[if mso]>
<xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml>
<style>body,table,td,p,a,h1,span,strong{font-family:Arial,sans-serif !important;}</style>
<![endif]-->`;
const MSO_OPEN = `<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->`;
const MSO_CLOSE = "<!--[if mso]></td></tr></table><![endif]-->";

/** Zero-width padding so the inbox preview stops after the preheader. */
const PREHEADER_PAD = "&#8199;&#65279;&#847;".repeat(3);

interface Footer {
	readonly html: string;
	readonly text: string[];
}

/** Footer reasons by kind of mail (round 2: each kind says its own). */
export const REASONS = {
	account: "account activity emails are on",
	birthday: "you saved your birthday on titan.tf and recap emails are on",
	digest: "you turned the daily digest on",
	news: "you turned news emails on",
	recap: "recap emails are on",
} as const;

const CONFIRMED_ADDRESS = "sent to the address you confirmed on titan.tf";

function footer({
	accountGone,
	ctx,
	reason,
	sentTo = CONFIRMED_ADDRESS,
}: LayoutInput): Footer {
	const settingsUrl = linkUrl(EMAIL_SETTINGS_PATH);
	const siteUrl = linkUrl("/");
	const why = reason
		? `You get this because ${reason}.`
		: `This is a required account email, ${sentTo}.`;
	const unsubscribe = reason ? ctx.unsubscribeUrl : null;
	const link = (url: string, text: string) =>
		`<a href="${esc(url)}" style="color:${COLORS.muted};text-decoration:underline;">${esc(text)}</a>`;
	const links = [
		unsubscribe ? link(unsubscribe, "Unsubscribe") : null,
		accountGone ? null : link(settingsUrl, "Email settings"),
		link(siteUrl, "titan.tf"),
	].filter((l): l is string => l !== null);
	return {
		html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:48px 0 0;"><tr><td class="t-foot t-muted" style="font-family:${TEXT_FONT};font-size:12px;line-height:19px;color:${COLORS.muted};">
<p style="margin:0 0 6px;">${esc(why)}</p>
<p style="margin:0;">${links.join(" &nbsp;&middot;&nbsp; ")}</p>
</td></tr></table>`,
		text: [
			why,
			...(unsubscribe ? [`Unsubscribe: ${unsubscribe}`] : []),
			...(accountGone ? [] : [`Email settings: ${settingsUrl}`]),
			"titan.tf",
		],
	};
}

function header(
	kicker: LayoutInput["kicker"],
	title: string,
	picture: Block | null
): string {
	const tone = TONES[kicker.tone];
	const pictureHtml = picture?.html ?? "";
	// The alt text is styled too: many inboxes block pictures at first, and
	// without this it was a default blue link in a serif font.
	const logo = (cls: string, src: string, extra: string, ink: string) =>
		`<img class="${cls}" src="${esc(src)}" width="116" height="41" alt="titan.tf" style="${extra}width:116px;height:41px;border:0;margin:0 0 0 -5px;font-family:${DISPLAY_FONT};font-size:20px;line-height:41px;font-weight:800;color:${ink};">`;
	return `<a href="${esc(linkUrl("/"))}" style="text-decoration:none;">${logo("t-light-only", LOCKUP.light, "display:inline-block;", COLORS.ink)}${logo("t-dark-only", LOCKUP.dark, "display:none;mso-hide:all;", DARK.ink)}</a>${pictureHtml}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:${pictureHtml ? 24 : 36}px 0 14px;"><tr><td bgcolor="${tone.bg}" style="background:${tone.bg};border-radius:999px;padding:5px 12px 4px;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:12px;line-height:16px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;color:${tone.fg};">${esc(kicker.label)}</td></tr></table>
<h1 class="t-ink t-title" style="margin:0 0 28px;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:30px;line-height:34px;font-weight:800;letter-spacing:0.2px;text-transform:uppercase;color:${COLORS.ink};">${esc(title)}</h1>`;
}

/** The whole document (html + text) around a template's blocks. */
export function renderLayout(input: LayoutInput): {
	html: string;
	subject: string;
	text: string;
} {
	const { blocks, ctx, preheader, title } = input;
	const signOff = input.signOff ?? "servers";
	const hi = signOff === "servers" ? "Hey" : "Hi";
	const greeting = paragraph(ctx.name ? `${hi} ${ctx.name},` : `${hi},`);
	const sign = SIGN_OFF[signOff];
	const foot = footer(input);
	const subject = subjectLine(input.subject);
	const html = `<!DOCTYPE html>
<html lang="${esc(safeLocale(ctx.locale))}" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(subject)}</title>
<style>${CSS}</style>
${MSO_HEAD}
</head>
<body class="t-page" bgcolor="${COLORS.page}" style="margin:0;padding:0;background:${COLORS.page};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}${PREHEADER_PAD}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="t-page" bgcolor="${COLORS.page}" style="background:${COLORS.page};">
<tr><td align="center">
${MSO_OPEN}
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="t-page" bgcolor="${COLORS.page}" style="width:100%;max-width:600px;background:${COLORS.page};">
<tr><td class="t-wrap" style="padding:40px 40px 48px;word-break:break-word;">
${header(input.kicker, title, input.hero?.html ? input.hero : null)}
${greeting.html}
${blocks.map((b) => b.html).join("\n")}
<p class="t-body" style="margin:28px 0 0;font-family:${TEXT_FONT};font-size:16px;line-height:26px;color:${COLORS.body};">${sign.line ? `${esc(sign.line)}<br>` : ""}<strong class="t-ink" style="color:${COLORS.ink};">${esc(sign.who)}</strong></p>
${foot.html}
</td></tr>
</table>
${MSO_CLOSE}
</td></tr>
</table>
</body>
</html>
`;
	const text = [
		title.toUpperCase(),
		"",
		greeting.text,
		"",
		...blocks
			.map((b) => b.text)
			.filter((t) => t !== "")
			.flatMap((t) => [t, ""]),
		...(sign.line ? [sign.line] : []),
		sign.who,
		"",
		"--",
		...foot.text,
		"",
	].join("\n");
	return { html, subject, text };
}
