// Email blocks: each returns { html, text } so the text part never drifts from
// the HTML. No borders or rule lines: soft panels and padding give the rhythm.
import { COLORS, DISPLAY_FONT, esc, linkUrl, TEXT_FONT } from "./tokens";

export interface Block {
	readonly html: string;
	readonly text: string;
}

const BODY_STYLE = `margin:0 0 16px;font-family:${TEXT_FONT};font-size:16px;line-height:26px;color:${COLORS.body};`;

export const paragraph = (text: string): Block => ({
	html: `<p class="t-body" style="${BODY_STYLE}">${esc(text)}</p>`,
	text,
});

/**
 * A paragraph with one bold run (the item, the amount, the date):
 * `rich("Your {b} sold.", item)`. Only the first `{b}` is filled.
 */
export function rich(template: string, bold: string): Block {
	const at = template.indexOf("{b}");
	const before = at === -1 ? template : template.slice(0, at);
	const after = at === -1 ? "" : template.slice(at + 3);
	const strong = at === -1 ? "" : bold;
	return {
		html: `<p class="t-body" style="${BODY_STYLE}">${esc(before)}${strong ? `<strong class="t-ink" style="color:${COLORS.ink};font-weight:700;">${esc(strong)}</strong>` : ""}${esc(after)}</p>`,
		text: `${before}${strong}${after}`,
	};
}

export const note = (text: string): Block => ({
	html: `<p class="t-muted" style="margin:0 0 16px;font-family:${TEXT_FONT};font-size:14px;line-height:21px;color:${COLORS.muted};">${esc(text)}</p>`,
	text,
});

/** A small wide uppercase section label ("Where you place"). */
export const label = (text: string): Block => ({
	html: `<p class="t-muted" style="margin:28px 0 10px;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:13px;line-height:16px;font-weight:800;letter-spacing:1.5px;text-transform:uppercase;color:${COLORS.muted};">${esc(text)}</p>`,
	text: `\n${text.toUpperCase()}`,
});

/** Older name for `label`. */
export const heading = label;

/**
 * The one spacing and radius of the shell: every panel, tile grid and
 * coloured card has radius 14 and 20 px under it, so all 12 emails share one
 * rhythm.
 */
export const PANEL_RADIUS = 14;
export const BLOCK_GAP = 20;

/**
 * A soft panel: surface fill, radius 14, padding 8x24 (rows add their own).
 * With `fill` it is a coloured card instead (the yellow years badge and rank
 * hero): that colour in light and dark mode alike, so it has no `t-surface`.
 */
export const panelOpen = (
	pad = "8px 24px",
	margin = `0 0 ${BLOCK_GAP}px`,
	fill: string | null = null
) =>
	`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:${margin};"><tr><td${fill ? "" : ' class="t-surface"'} bgcolor="${fill ?? COLORS.surface}" style="background:${fill ?? COLORS.surface};border-radius:${PANEL_RADIUS}px;padding:${pad};">`;
export const PANEL_CLOSE = "</td></tr></table>";

/** A big code (verification) on a soft panel, wide and spaced. */
export const codeBlock = (code: string): Block => ({
	html: `${panelOpen("22px 12px")}<p class="t-ink" style="margin:0;text-align:center;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:40px;line-height:44px;font-weight:800;letter-spacing:10px;color:${COLORS.ink};">${esc(code)}</p>${PANEL_CLOSE}`,
	text: `    ${code}`,
});

export interface StatRow {
	readonly hint?: string | null;
	/** A 24 px icon in front of a big number (stat grid only). */
	readonly icon?: string | null;
	readonly label: string;
	readonly value: string;
}

const hintText = (row: StatRow) => (row.hint ? ` (${row.hint})` : "");

/** Label / value rows on a soft panel (receipts, recaps). Labels never wrap. */
export function statTable(rows: readonly StatRow[]): Block {
	if (rows.length === 0) {
		return { html: "", text: "" };
	}
	const cells = rows
		.map(
			(row) =>
				`<tr><td class="t-muted" valign="top" style="padding:12px 12px 12px 0;white-space:nowrap;font-family:${TEXT_FONT};font-size:14px;line-height:21px;color:${COLORS.muted};">${esc(row.label)}</td><td class="t-ink" valign="top" align="right" style="padding:12px 0;font-family:${TEXT_FONT};font-size:15px;line-height:20px;font-weight:700;color:${COLORS.ink};text-align:right;">${esc(row.value)}${row.hint ? `<br><span class="t-muted" style="font-size:13px;font-weight:500;color:${COLORS.muted};">${esc(row.hint)}</span>` : ""}</td></tr>`
		)
		.join("");
	return {
		html: `${panelOpen()}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${cells}</table>${PANEL_CLOSE}`,
		text: rows
			.map((row) => `- ${row.label}: ${row.value}${hintText(row)}`)
			.join("\n"),
	};
}

/** Names on a soft panel (gift items, badges). */
export function list(items: readonly string[]): Block {
	if (items.length === 0) {
		return { html: "", text: "" };
	}
	const lines = items
		.map(
			(item) =>
				`<p class="t-ink" style="margin:0;padding:9px 0;font-family:${TEXT_FONT};font-size:15px;line-height:20px;font-weight:700;color:${COLORS.ink};">${esc(item)}</p>`
		)
		.join("");
	return {
		html: `${panelOpen("10px 24px")}${lines}${PANEL_CLOSE}`,
		text: items.map((item) => `- ${item}`).join("\n"),
	};
}

/**
 * The big number of a stat cell. With an icon, a two-cell table keeps the
 * icon and the number on one line in every client (no flex in email). On
 * phones `t-stat` makes every stat number a little smaller so an icon and
 * its number fit a half width cell.
 */
function statValue(cell: StatRow): string {
	const style = `font-family:${DISPLAY_FONT};font-stretch:125%;font-size:32px;line-height:36px;font-weight:800;color:${COLORS.ink};`;
	if (!cell.icon) {
		return `<p class="t-ink t-num t-stat" style="margin:0;${style}">${esc(cell.value)}</p>`;
	}
	return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;"><tr><td valign="middle" style="padding:0 8px 0 0;line-height:0;font-size:0;"><img src="${esc(cell.icon)}" width="24" height="24" alt="" style="display:block;width:24px;height:24px;border:0;"></td><td valign="middle" class="t-ink t-num t-stat" style="white-space:nowrap;${style}">${esc(cell.value)}</td></tr></table>`;
}

/*
 * The stat grid (recaps, season results, birthdays). Tiles go two to a row
 * and reflow so the grid never has a hole, whatever data is missing: with an
 * odd count the FIRST tile spans the full width and the rest pair up under
 * it (1 = one wide tile, 2 = a pair, 3 = wide + pair, 4 = two pairs, ...).
 * Every row is its own table, so a wide row never fights a pair over column
 * widths. A pair is 48% + 4% gutter + 48%: the widths add up to 100%, so no
 * client squeezes the gutter away (50% + 10px + 50% did, and the tiles
 * touched). Rows are split by a 20 px spacer row, about the gutter's 21 px.
 * On phones (`t-pair` in the layout CSS) a pair stacks: each tile takes the
 * full width and the gutter turns into a 14 px row, the same as the spacer
 * rows there. A client without media queries keeps the pairs. Tables only:
 * no flex, grid, gap or empty cells.
 */
export const STAT_GRID = {
	gutter: "4%",
	phoneRow: 14,
	row: 20,
	tile: "48%",
	wide: "100%",
} as const;

/** The tiles of each row: an odd first tile alone (full width), then pairs. */
export function statRows<T>(cells: readonly T[]): T[][] {
	const rows: T[][] = [];
	const lead = cells.length % 2;
	if (lead === 1) {
		rows.push(cells.slice(0, 1));
	}
	for (let i = lead; i < cells.length; i += 2) {
		rows.push(cells.slice(i, i + 2));
	}
	return rows;
}

const ROW_TABLE = `role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;"`;
const GUTTER_CELL = `<td class="t-gut" width="${STAT_GRID.gutter}" style="width:${STAT_GRID.gutter};font-size:0;line-height:0;">&nbsp;</td>`;
const GAP_ROW = `<tr><td class="t-gaprow" height="${STAT_GRID.row}" style="height:${STAT_GRID.row}px;font-size:0;line-height:0;">&nbsp;</td></tr>`;

function statCell(cell: StatRow, width: string): string {
	return `<td class="t-surface t-statcell" width="${width}" valign="top" bgcolor="${COLORS.surface}" style="width:${width};background:${COLORS.surface};border-radius:${PANEL_RADIUS}px;padding:16px 18px;"><p class="t-muted" style="margin:0 0 6px;font-family:${DISPLAY_FONT};font-stretch:125%;font-size:11px;line-height:14px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;color:${COLORS.muted};">${esc(cell.label)}</p>${statValue(cell)}${cell.hint ? `<p class="t-muted" style="margin:4px 0 0;font-family:${TEXT_FONT};font-size:13px;line-height:18px;color:${COLORS.muted};">${esc(cell.hint)}</p>` : ""}</td>`;
}

function statRow(row: readonly StatRow[]): string {
	const [first, second] = row;
	let tiles = "";
	if (first && second) {
		tiles = `${statCell(first, STAT_GRID.tile)}${GUTTER_CELL}${statCell(second, STAT_GRID.tile)}`;
	} else if (first) {
		tiles = statCell(first, STAT_GRID.wide);
	}
	const pair = second ? ` class="t-pair"` : "";
	return `<tr><td class="t-gridrow" style="padding:0;"><table ${ROW_TABLE}${pair}><tr>${tiles}</tr></table></td></tr>`;
}

/** Big numbers two to a row, reflowed with no holes (STAT_GRID). */
export function stats(cells: readonly StatRow[]): Block {
	if (cells.length === 0) {
		return { html: "", text: "" };
	}
	const rows = statRows(cells).map(statRow);
	return {
		html: `<table role="presentation" class="t-grid" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;margin:0 0 ${BLOCK_GAP}px;border-collapse:collapse;">${rows.join(GAP_ROW)}</table>`,
		text: cells
			.map((cell) => `- ${cell.label}: ${cell.value}${hintText(cell)}`)
			.join("\n"),
	};
}

/** The one button of an email: Titan blue with ink text, full width on phones. */
export function button(text: string, target: string): Block {
	const url = linkUrl(target);
	return {
		html: `<table role="presentation" cellpadding="0" cellspacing="0" border="0" class="t-btnwrap" style="margin:12px 0 24px;"><tr><td class="t-btn" align="center" bgcolor="${COLORS.blue}" style="background:${COLORS.blue};border-radius:12px;"><a href="${esc(url)}" style="display:inline-block;padding:15px 26px;font-family:${TEXT_FONT};font-size:16px;line-height:20px;font-weight:800;color:${COLORS.ink};text-decoration:none;border-radius:12px;">${esc(text)}</a></td></tr></table>`,
		text: `${text}: ${url}`,
	};
}
