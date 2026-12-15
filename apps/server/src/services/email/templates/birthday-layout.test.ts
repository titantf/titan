/// <reference types="bun" />
// The birthday email's two layout promises (Designer 2, 13 Dec 2026):
// 1. The stat tiles always form a full grid: whatever data is missing, no
//    hole and no empty cell (1, 2, 3 or 4 tiles all reflow).
// 2. The hat sits on the avatar's head in every mail client: the server
//    draws hat and avatar into ONE picture (hat-avatar-render.ts), so the
//    email shows a single image and nothing a client could pull apart.
import { describe, expect, test } from "bun:test";
import { HAT_AVATAR_SIZE } from "../hat-avatar";
import { HAT_ON_AVATAR } from "../hat-avatar-render";
import type { BirthdayStats } from "./birthday";
import { STAT_GRID, type StatRow, statRows, stats } from "./blocks";
import { renderEmail } from "./index";
import { SAMPLE_CONTEXT, SAMPLE_DATA } from "./samples";

/** A hat picture link the email would carry next to the avatar. */
const LOOSE_HAT_ART = /\/email\/hat-\d{4}\.png/;

const renderBirthday = (patch: Record<string, unknown>) =>
	renderEmail(
		"birthday",
		{ ...SAMPLE_DATA.birthday, ...patch },
		SAMPLE_CONTEXT
	);

/** The stat grid of an email, its whole outer table ("" when it has none). */
function gridHtml(html: string): string {
	const at = html.indexOf('<table role="presentation" class="t-grid"');
	if (at === -1) {
		return "";
	}
	const tag = /<\/?table\b/g;
	tag.lastIndex = at;
	let depth = 0;
	for (let m = tag.exec(html); m; m = tag.exec(html)) {
		depth += m[0] === "<table" ? 1 : -1;
		if (depth === 0) {
			return html.slice(at, m.index + "</table>".length);
		}
	}
	return html.slice(at);
}

/** A cell with nothing in it: the hole the grid must never have. */
const EMPTY_CELL = /<td[^>]*>\s*<\/td>/;

/** The stat grid of an email: the tiles' labels, row by row. */
function gridRows(html: string): string[][] {
	return gridHtml(html)
		.split('<table role="presentation" width="100%"')
		.slice(1)
		.map((row) =>
			[
				...row.matchAll(
					/class="t-surface t-statcell"[\s\S]*?uppercase;[^>]*>([^<]+)</g
				),
			].map((m) => m[1] ?? "")
		);
}

const tiles = (n: number): StatRow[] =>
	Array.from({ length: n }, (_, i) => ({ label: `T${i}`, value: String(i) }));

describe("stat tiles reflow with no holes", () => {
	test("odd counts lead with one wide tile, the rest pair up", () => {
		expect(statRows([])).toEqual([]);
		expect(statRows([1])).toEqual([[1]]);
		expect(statRows([1, 2])).toEqual([[1, 2]]);
		expect(statRows([1, 2, 3])).toEqual([[1], [2, 3]]);
		expect(statRows([1, 2, 3, 4])).toEqual([
			[1, 2],
			[3, 4],
		]);
		expect(statRows([1, 2, 3, 4, 5])).toEqual([[1], [2, 3], [4, 5]]);
	});

	for (const n of [1, 2, 3, 4, 5, 6]) {
		test(`${n} tile${n === 1 ? "" : "s"}: every cell is a tile, rows full`, () => {
			const { html } = stats(tiles(n));
			expect(html.match(/class="t-surface t-statcell"/g)).toHaveLength(n);
			// No empty cell, no 50% + px gutter that clients squeeze away.
			expect(html).not.toMatch(EMPTY_CELL);
			expect(html).not.toContain('width="50%"');
			const rows = gridRows(html);
			expect(rows.flat()).toEqual(tiles(n).map((t) => t.label));
			for (const row of rows) {
				expect(row.length === 1 || row.length === 2).toBe(true);
			}
			expect(rows.filter((r) => r.length === 1).length).toBe(n % 2);
			if (n % 2 === 1) {
				expect(rows[0]).toHaveLength(1);
			}
			const wide = html.match(/t-statcell" width="100%"/g) ?? [];
			const half = html.match(/t-statcell" width="48%"/g) ?? [];
			expect(wide.length).toBe(n % 2);
			expect(half.length).toBe(n - (n % 2));
			expect(html.match(/class="t-gut" width="4%"/g)?.length ?? 0).toBe(
				Math.floor(n / 2)
			);
			expect(html.match(/class="t-gaprow"/g)?.length ?? 0).toBe(
				rows.length - 1
			);
		});
	}

	test("a pair adds up to 100%: 48% + 4% + 48%", () => {
		expect(
			[STAT_GRID.tile, STAT_GRID.gutter, STAT_GRID.tile]
				.map((w) => Number.parseFloat(w))
				.reduce((a, b) => a + b, 0)
		).toBe(100);
		expect(STAT_GRID.wide).toBe("100%");
	});

	// Every combination of the four birthday numbers being there or not.
	const KEYS = ["hours", "level", "kills", "roundsWon"] as const;
	const LABELS = {
		hours: "Hours played",
		kills: "Kills",
		level: "Level",
		roundsWon: "Rounds won",
	} as const;
	const FULL = SAMPLE_DATA.birthday.stats as BirthdayStats;
	for (let mask = 0; mask < 16; mask += 1) {
		const present = KEYS.filter((_, i) => Math.floor(mask / 2 ** i) % 2 === 1);
		for (const topMap of [FULL.topMap, null]) {
			test(`birthday with ${present.join(", ") || "no numbers"}${topMap ? " and a top map" : ""}`, () => {
				const s: Record<string, unknown> = { ...FULL, topMap };
				for (const key of KEYS) {
					if (!present.includes(key)) {
						s[key] = key === "kills" ? 0 : null;
					}
				}
				const { html, text } = renderBirthday({ stats: s });
				const rows = gridRows(html);
				expect(rows.flat()).toEqual(present.map((k) => LABELS[k]));
				expect(rows.map((r) => r.length)).toEqual(
					statRows(present).map((r) => r.length)
				);
				expect(gridHtml(html)).not.toMatch(EMPTY_CELL);
				expect(gridHtml(html) === "").toBe(present.length === 0);
				// No numbers at all: no section, not an empty label.
				const section = present.length > 0 || topMap !== null;
				expect(html.includes("Your years in numbers")).toBe(section);
				expect(text.length).toBeGreaterThan(0);
			});
		}
	}

	test("recaps and season results share the grid: no empty cells", () => {
		for (const kind of ["monthly-recap", "season-result"] as const) {
			const { html } = renderEmail(kind, SAMPLE_DATA[kind], SAMPLE_CONTEXT);
			const rows = gridRows(html);
			expect(gridHtml(html)).not.toMatch(EMPTY_CELL);
			expect(rows.flat().length).toBeGreaterThan(0);
			expect(rows.map((r) => r.length)).toEqual(
				statRows(rows.flat()).map((r) => r.length)
			);
		}
	});
});

/* The hat ------------------------------------------------------------------ */

describe("the hat sits on the avatar's head, as one picture", () => {
	const CUSTOM =
		"https://avatars.steamstatic.com/7c1e5c3c2b4b8a0f2e6d9a1b3c5d7e9f0a2b4c6d_full.jpg";
	const pictures = (html: string) =>
		html.match(/<img[^>]*\/api\/core\/email\/hat\/[^>]*>/g) ?? [];

	for (const [name, avatarUrl, file] of [
		[
			"a custom Steam avatar",
			CUSTOM,
			"7c1e5c3c2b4b8a0f2e6d9a1b3c5d7e9f0a2b4c6d",
		],
		["no avatar", null, "default"],
	] as const) {
		test(`${name}: one server-drawn picture, nothing stacked`, () => {
			const { html } = renderBirthday({ avatarUrl });
			const imgs = pictures(html);
			expect(imgs).toHaveLength(1);
			const img = imgs[0] ?? "";
			expect(img).toContain(`/api/core/email/hat/2026/${file}.png`);
			const { height, width } = HAT_AVATAR_SIZE;
			expect(img).toContain(`width="${width}" height="${height}"`);
			expect(img).toContain("display:block;");
			// The hat art and the avatar never travel as separate pictures.
			expect(html).not.toMatch(LOOSE_HAT_ART);
			if (avatarUrl) {
				expect(html).not.toContain(avatarUrl);
			}
		});
	}

	test("the hat sits on the head, a little right of centre, leaning right", () => {
		const p = HAT_ON_AVATAR;
		// The avatar fills the width and sits on the bottom edge.
		expect(p.avatar).toBe(p.width);
		expect(p.avatarTop + p.avatar).toBe(p.height);
		// The brim is the point the hat leans around: its middle.
		expect(p.hatLeft + p.hatWidth / 2).toBe(p.brimX);
		expect(p.hatTop + p.hatHeight).toBe(p.brimY);
		// A little right of centre, never off the head.
		expect(p.brimX).toBeGreaterThan(p.width * 0.5);
		expect(p.brimX).toBeLessThan(p.width * 0.65);
		// The brim comes down over the top of the head: lower than the avatar's
		// top edge (not floating above it), above its middle (not over the face).
		expect(p.brimY).toBeGreaterThan(p.avatarTop + p.avatar * 0.15);
		expect(p.brimY).toBeLessThan(p.avatarTop + p.avatar * 0.4);
		// Slightly tilted, as TF2 hats sit.
		expect(p.hatTilt).toBeGreaterThanOrEqual(8);
		expect(p.hatTilt).toBeLessThanOrEqual(16);
		// The tip of the hat (top middle of the art) stays inside the picture.
		const turn = (p.hatTilt * Math.PI) / 180;
		const tipX = p.brimX + p.hatHeight * Math.sin(turn);
		const tipY = p.brimY - p.hatHeight * Math.cos(turn);
		expect(tipY).toBeGreaterThanOrEqual(0);
		expect(tipX).toBeLessThan(p.width);
	});
});
