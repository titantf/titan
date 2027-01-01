// Picture blocks (Designer 2, round 2, 12 Dec 2026: Shared/design/
// titan-emails-1212.md): the hero slot, item rows, the birthday gift, the
// sender line, the trade partner line, the receipt product row, big numbers,
// the season rank hero and the ticket reply quote. Images are PNG/JPG/GIF only (mailImageUrl); when a
// picture is missing the block keeps its words and drops the picture, never a
// placeholder.
import { normalizeQuality, QUALITY_RGB } from "@hype/contracts/items";

import { HAT_AVATAR_SIZE } from "../hat-avatar";
import { BLOCK_GAP, type Block, note, PANEL_CLOSE, panelOpen } from "./blocks";
import {
	COLORS,
	DARK,
	DISPLAY_FONT,
	esc,
	linkUrl,
	mailImageUrl,
	slug,
	TEAM,
	TEXT_FONT,
} from "./tokens";

const EMPTY: Block = { html: "", text: "" };
const TABLE = `role="presentation" cellpadding="0" cellspacing="0" border="0"`;

/**
 * How a picture's alt text looks while the inbox blocks pictures. It goes on
 * the img tag: the cell around it may have no text size at all.
 */
const altStyle = (size: number, line: number) =>
	`font-family:${TEXT_FONT};font-size:${size}px;line-height:${line}px;color:${COLORS.muted};`;

/* Hero ---------------------------------------------------------------------- */

export interface HeroInput {
	readonly alt: string;
	/** Shown height at 600 wide (capped at 300). */
	readonly height: number;
	readonly src: string | null | undefined;
	readonly width?: 600;
}

/** The column inside the frame's 40 px sides. */
const COLUMN = 520;

/**
 * The picture under the lockup (birthday, news with an image). Outlook on
 * Windows reads only the width attribute, and 600 would push the frame wider,
 * so it gets its own tag at the width every other client shows.
 */
export function hero(input: HeroInput): Block {
	const src = mailImageUrl(input.src);
	const alt = input.alt.trim();
	if (!(src && alt)) {
		return EMPTY;
	}
	const height = Math.max(1, Math.min(300, Math.round(input.height)));
	const img = (width: number, tall: number, size: string) =>
		`<img src="${esc(src)}" width="${width}" height="${tall}" alt="${esc(alt)}" class="t-muted" style="display:block;${size}border:0;outline:none;text-decoration:none;${altStyle(16, 24)}">`;
	const outlook = img(COLUMN, Math.round((height * COLUMN) / 600), "");
	const picture = img(600, height, "width:100%;max-width:600px;height:auto;");
	return {
		html: `<table ${TABLE} width="100%" style="margin:28px 0 0;"><tr><td><!--[if mso]>${outlook}<![endif]--><!--[if !mso]><!-->${picture}<!--<![endif]--></td></tr></table>`,
		text: "",
	};
}

/* Item rows ----------------------------------------------------------------- */

/** TF2 quality colours (game files), used only inside the tile mix. */
const TF2_QUALITY: Record<string, string> = {
	collector: "#aa0000",
	"collector-s": "#aa0000",
	genuine: "#4d7455",
	haunted: "#38f3ab",
	normal: "#b2b2b2",
	strange: "#cf6a32",
	unique: "#ffd700",
	unusual: "#8650ac",
	vintage: "#476291",
};

const RGB_PARTS = /\d+/g;
const hexOf = (rgb: string) =>
	`#${(rgb.match(RGB_PARTS) ?? [])
		.slice(0, 3)
		.map((n) => Number(n).toString(16).padStart(2, "0"))
		.join("")}`;

/** The quality colour for a TF2 quality or a Titan rarity, or null. */
function qualityColour(quality: string | null | undefined): string | null {
	const key = slug(quality ?? "");
	if (!key) {
		return null;
	}
	const tf2 = TF2_QUALITY[key];
	if (tf2) {
		return tf2;
	}
	const titan = normalizeQuality(quality);
	return titan ? hexOf(QUALITY_RGB[titan]) : null;
}

/** `colour` mixed `amount` into `base` (both #rrggbb). */
export function mix(colour: string, base: string, amount = 0.2): string {
	const channel = (hex: string, i: number) =>
		Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
	return `#${[0, 1, 2]
		.map((i) =>
			Math.round(channel(colour, i) * amount + channel(base, i) * (1 - amount))
				.toString(16)
				.padStart(2, "0")
		)
		.join("")}`;
}

const tileClass = (quality: string) => `t-q-${slug(quality)}`;

/** Dark mode tile colours for every quality we know (layout CSS). */
export const QUALITY_DARK_CSS = [
	...Object.entries(TF2_QUALITY),
	...Object.entries(QUALITY_RGB).map(([q, rgb]) => [q, hexOf(rgb)] as const),
]
	.map(
		([q, colour]) =>
			`.${tileClass(q)}{background:${mix(colour, DARK.surface)} !important;}`
	)
	.join("");

export interface ItemRow {
	/** What this copy has, after the quality ("Level 42 Title"). */
	readonly detail?: string | null;
	/** The item's own page (a site path, "/item/1234"): the name links there. */
	readonly href?: string | null;
	readonly imageUrl?: string | null;
	/** Right-hand value in the display font (a price, a count). */
	readonly meta?: string | null;
	readonly name: string;
	/** Shown under the name ("Unusual", "Mythic") and tints the tile. */
	readonly quality?: string | null;
}

function tile(row: ItemRow): string {
	const src = mailImageUrl(row.imageUrl);
	if (!src) {
		return "";
	}
	const colour = qualityColour(row.quality);
	const fill = colour ? mix(colour, COLORS.surface) : COLORS.page;
	const cls = colour && row.quality ? tileClass(row.quality) : "t-page";
	return `<td width="56" valign="middle" style="width:56px;padding:0 16px 0 0;"><table ${TABLE} width="56"><tr><td class="${cls}" width="56" height="56" align="center" valign="middle" bgcolor="${fill}" style="width:56px;height:56px;background:${fill};border-radius:12px;"><img src="${esc(src)}" width="48" height="48" alt="" style="display:block;width:48px;height:48px;border:0;margin:0 auto;"></td></tr></table></td>`;
}

/** A site path as a full link, or null (only "/..." paths, never "//host"). */
const sitePath = (href: string | null | undefined) =>
	href?.startsWith("/") && !href.startsWith("//") ? linkUrl(href) : null;

/** "Legendary, Level 42 Title, Unusual Effect: Dancing Lights". */
const itemFacts = (row: ItemRow): string =>
	[row.quality?.trim(), row.detail?.trim()].filter(Boolean).join(", ");

function itemRow(row: ItemRow, first: boolean): string {
	const facts = itemFacts(row);
	const meta = row.meta?.trim() ?? "";
	const href = sitePath(row.href);
	const name = href
		? `<a class="t-ink" href="${esc(href)}" style="color:${COLORS.ink};text-decoration:none;">${esc(row.name)}</a>`
		: esc(row.name);
	return `<table ${TABLE} width="100%" style="margin:${first ? 0 : 12}px 0 0;"><tr>${tile(row)}<td valign="middle"><p class="t-ink" style="margin:0;font-family:${TEXT_FONT};font-size:15px;line-height:20px;font-weight:700;color:${COLORS.ink};">${name}</p>${facts ? `<p class="t-muted" style="margin:2px 0 0;font-family:${TEXT_FONT};font-size:13px;line-height:18px;color:${COLORS.muted};">${esc(facts)}</p>` : ""}</td>${meta ? `<td class="t-ink" valign="middle" align="right" style="padding:0 0 0 12px;white-space:nowrap;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:16px;line-height:20px;font-weight:800;color:${COLORS.ink};text-align:right;">${esc(meta)}</td>` : ""}</tr></table>`;
}

const rowText = (row: ItemRow) => {
	const facts = itemFacts(row);
	const href = sitePath(row.href);
	return `- ${row.name}${facts ? ` (${facts})` : ""}${row.meta ? `: ${row.meta}` : ""}${href ? `\n  ${href}` : ""}`;
};

/** Item rows shown before "And n more." */
export const ITEMS_SHOWN = 6;

/** Items on one soft panel: up to 6 rows, then "And n more." as a note. */
export function items(rows: readonly ItemRow[]): Block[] {
	if (rows.length === 0) {
		return [];
	}
	const shown = rows.slice(0, ITEMS_SHOWN);
	const more = rows.length - shown.length;
	return [
		{
			html: `${panelOpen("20px 24px")}${shown.map((r, i) => itemRow(r, i === 0)).join("")}${PANEL_CLOSE}`,
			text: shown.map(rowText).join("\n"),
		},
		...(more > 0 ? [note(`And ${more} more.`)] : []),
	];
}

/* Birthday gift --------------------------------------------------------------- */

export interface GiftInput {
	readonly hatAlt: string;
	readonly hatName: string;
	/** The heading (set in caps, so never the brand name). */
	readonly lead?: string;
	/** What follows the hat's name. */
	readonly line?: string;
	/** The hat already drawn on the avatar, one PNG (hatAvatarUrl). */
	readonly pictureUrl: string;
}

/**
 * The hat sitting on the player's avatar, and what it is (birthday-gift.tsx).
 * The server draws the hat onto the avatar (hat-avatar-render.ts), so the
 * email shows ONE picture: no stacking or positioning a client can break.
 */
export function birthdayGift(input: GiftInput): Block {
	const picture = mailImageUrl(input.pictureUrl);
	const { height, width } = HAT_AVATAR_SIZE;
	const left = picture
		? `<td width="${width}" valign="middle" style="width:${width}px;padding:0 18px 0 0;font-size:0;line-height:0;"><img src="${esc(picture)}" width="${width}" height="${height}" alt="${esc(input.hatAlt)}" class="t-muted" style="display:block;width:${width}px;height:${height}px;border:0;${altStyle(13, 18)}"></td>`
		: "";
	const lead = input.lead ?? "A hat for your birthday";
	const line = input.line ?? "is yours to keep. There's a new one every year.";
	return {
		html: `${panelOpen("20px 24px")}<table ${TABLE} width="100%"><tr>${left}<td valign="middle"><p class="t-ink" style="margin:0 0 8px;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:18px;line-height:22px;font-weight:800;text-transform:uppercase;color:${COLORS.ink};">${esc(lead)}</p><p class="t-body" style="margin:0;font-family:${TEXT_FONT};font-size:15px;line-height:23px;color:${COLORS.body};"><strong class="t-ink" style="color:${COLORS.ink};font-weight:700;">${esc(input.hatName)}</strong> ${esc(line)}</p></td></tr></table>${PANEL_CLOSE}`,
		text: `${lead.toUpperCase()}\n${input.hatName} ${line}`,
	};
}

/* Sender line ----------------------------------------------------------------- */

/** "From name" with the sender's round 40 px avatar (gift). */
export function fromLine(name: string, avatarUrl: string | null): Block {
	const avatar = mailImageUrl(avatarUrl);
	const pic = avatar
		? `<td width="40" valign="middle" style="width:40px;padding:0 12px 0 0;"><img src="${esc(avatar)}" width="40" height="40" alt="" style="display:block;width:40px;height:40px;border:0;border-radius:20px;"></td>`
		: "";
	return {
		html: `<table ${TABLE} style="margin:0 0 16px;"><tr>${pic}<td valign="middle" class="t-body" style="font-family:${TEXT_FONT};font-size:16px;line-height:26px;color:${COLORS.body};">From <strong class="t-ink" style="color:${COLORS.ink};font-weight:700;">${esc(name)}</strong></td></tr></table>`,
		text: `From ${name}`,
	};
}

/* Trade partner --------------------------------------------------------------- */

export interface PartyInput {
	readonly avatarUrl: string | null;
	/** Their profile (a site path): the name links there. */
	readonly href: string | null;
	/** "With" or "From". */
	readonly lead: string;
	readonly name: string;
	/** A muted line under the name ("Trade #A1B2C3"). */
	readonly sub: string | null;
}

/** The other player of a trade: 48 px avatar, linked name, a muted line. */
export function partyLine(input: PartyInput): Block {
	const avatar = mailImageUrl(input.avatarUrl);
	const href = sitePath(input.href);
	const pic = avatar
		? `<td width="48" valign="middle" style="width:48px;padding:0 14px 0 0;"><img src="${esc(avatar)}" width="48" height="48" alt="" style="display:block;width:48px;height:48px;border:0;border-radius:24px;"></td>`
		: "";
	const name = href
		? `<a class="t-ink" href="${esc(href)}" style="color:${COLORS.ink};font-weight:700;text-decoration:none;">${esc(input.name)}</a>`
		: `<strong class="t-ink" style="color:${COLORS.ink};font-weight:700;">${esc(input.name)}</strong>`;
	const sub = input.sub?.trim() ?? "";
	return {
		html: `<table ${TABLE} style="margin:0 0 20px;"><tr>${pic}<td valign="middle"><p class="t-body" style="margin:0;font-family:${TEXT_FONT};font-size:16px;line-height:22px;color:${COLORS.body};">${esc(input.lead)} ${name}</p>${sub ? `<p class="t-muted" style="margin:2px 0 0;font-family:${TEXT_FONT};font-size:13px;line-height:18px;color:${COLORS.muted};">${esc(sub)}</p>` : ""}</td></tr></table>`,
		text: [
			`${input.lead} ${input.name}${href ? ` (${href})` : ""}`,
			...(sub ? [sub] : []),
		].join("\n"),
	};
}

/* Receipt product row ------------------------------------------------------- */

/** The card art (96 px), the product name and the amount (receipt). */
export function productRow(input: {
	readonly amount: string;
	readonly artUrl: string | null;
	readonly name: string;
}): Block {
	const art = mailImageUrl(input.artUrl);
	const pic = art
		? `<td width="96" valign="middle" style="width:96px;padding:0 18px 0 0;"><img src="${esc(art)}" width="96" height="60" alt="" style="display:block;width:96px;height:60px;border:0;"></td>`
		: "";
	return {
		html: `${panelOpen("20px 24px")}<table ${TABLE} width="100%"><tr>${pic}<td valign="middle"><p class="t-ink" style="margin:0 0 4px;font-family:${TEXT_FONT};font-size:15px;line-height:20px;font-weight:700;color:${COLORS.ink};">${esc(input.name)}</p><p class="t-ink t-num" style="margin:0;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:32px;line-height:36px;font-weight:800;color:${COLORS.ink};">${esc(input.amount)}</p></td></tr></table>${PANEL_CLOSE}`,
		text: `${input.name}: ${input.amount}`,
	};
}

/* Big number ------------------------------------------------------------------ */

/** A small label over one big display number (the sale price). */
export const bigNumber = (caption: string, value: string): Block => ({
	html: `<p class="t-muted" style="margin:4px 0 2px;font-family:${TEXT_FONT};font-size:14px;line-height:21px;color:${COLORS.muted};">${esc(caption)}</p><p class="t-ink t-num" style="margin:0 0 ${BLOCK_GAP}px;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:32px;line-height:36px;font-weight:800;color:${COLORS.ink};">${esc(value)}</p>`,
	text: `${caption}: ${value}`,
});

/* Season rank hero ------------------------------------------------------------ */

/** "#rank" big on a yellow panel, "of n players" under it (season result). */
export const rankHero = (rank: string, of: string): Block => ({
	html: `${panelOpen("24px", undefined, TEAM.yellow)}<p style="margin:0;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:64px;line-height:64px;font-weight:800;color:${COLORS.ink};">${esc(rank)}</p><p style="margin:8px 0 0;font-family:${TEXT_FONT};font-size:16px;line-height:24px;font-weight:700;color:${COLORS.ink};">${esc(of)}</p>${PANEL_CLOSE}`,
	text: `${rank} ${of}`,
});

/* Quote ----------------------------------------------------------------------- */

const LINE_BREAK = /\r?\n/;

/** The start of a staff reply on a soft panel, signed (ticket reply). */
export function quote(body: string, who: string): Block {
	const lines = body.split(LINE_BREAK).map((l) => esc(l.trimEnd()));
	return {
		html: `${panelOpen("20px 24px")}<p class="t-body" style="margin:0 0 10px;font-family:${TEXT_FONT};font-size:14px;line-height:21px;color:${COLORS.body};">${lines.join("<br>")}</p><p class="t-muted" style="margin:0;font-family:${TEXT_FONT};font-size:14px;line-height:21px;color:${COLORS.muted};">${esc(who)}</p>${PANEL_CLOSE}`,
		text: `"${body}"\n- ${who}`,
	};
}
