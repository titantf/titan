// Cards and panels have no outline (`bun run check:hygiene`): a card shows by
// its fill (bg-card, or bg-tint inside another card), like the shared Card in
// packages/ui. A ring stays where it says something: focus, selected, quality.
// Controls (chips, inputs, menus, empty slots) and printed pages are listed.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..", "..");
const SOURCES = [
	"apps/web/src",
	"apps/desktop/src",
	"packages/site/src",
	"packages/ui/src",
];

/** Not cards: each one was looked at. */
const NOT_CARDS = new Set([
	"apps/web/src/components/birthday/birthday-gift-note.tsx",
	"apps/web/src/components/commerce/recipient-picker.tsx",
	"apps/web/src/components/events/event-tags-input.tsx",
	"apps/web/src/components/flair/look-tiles.tsx",
	"apps/web/src/components/inventory/equip-target.tsx",
	"apps/web/src/components/inventory/loadout-slot-tile.tsx",
	"apps/web/src/components/market/live-trade/preview-controls.tsx",
	"apps/web/src/components/servers/admin/rcon/suggestion-list.tsx",
	"apps/web/src/components/support/invoice-document.tsx",
	"packages/site/src/components/core/mention-picker/use-mention-picker.tsx",
	"packages/ui/src/components/chart.tsx",
]);

const TSX_RE = /(?<!\.test)\.tsx$/;
const STRING_RE = /"([^"\n]*)"|`([^`]*)`/g;
const SPACE_RE = /\s+/;
const ROUNDED_RE = /^rounded-(lg|xl|2xl|3xl|\[1\dpx\])$/;
const GREY_RING_RE = /^ring-(border|foreground\/10)(\/\d+)?$/;

function sources(dir: string): string[] {
	if (!existsSync(dir)) {
		return [];
	}
	return readdirSync(dir, { encoding: "utf8", recursive: true })
		.filter((name) => TSX_RE.test(name))
		.map((name) => join(dir, name));
}

/** True for the classes of a card or panel that has a line around it. */
function isOutlinedCard(classes: string): boolean {
	const list = classes.split(SPACE_RE);
	if (!list.some((name) => ROUNDED_RE.test(name))) {
		return false;
	}
	// A chip or a field is a control, and controls keep their line.
	if (
		list.includes("inline-flex") ||
		list.includes("border-input") ||
		list.includes("border-transparent")
	) {
		return false;
	}
	return (
		list.includes("border") ||
		(list.includes("border-2") && list.includes("border-dashed")) ||
		(list.includes("bg-card") && list.some((name) => GREY_RING_RE.test(name)))
	);
}

test("the check tells an outlined card from a control", () => {
	expect(isOutlinedCard("rounded-xl border bg-card p-4")).toBe(true);
	expect(isOutlinedCard("rounded-xl bg-card p-4 ring-1 ring-border")).toBe(
		true
	);
	expect(isOutlinedCard("rounded-xl bg-card p-4 ring-1 ring-primary")).toBe(
		false
	);
	expect(isOutlinedCard("inline-flex h-8 rounded-lg border px-2")).toBe(false);
	expect(isOutlinedCard("divide-y rounded-lg bg-tint")).toBe(false);
});

/** `file:line` of each outlined card in one source file. */
function outlinedIn(path: string): string[] {
	const file = relative(ROOT, path).replaceAll("\\", "/");
	if (NOT_CARDS.has(file)) {
		return [];
	}
	const text = readFileSync(path, "utf8");
	const found: string[] = [];
	for (const match of text.matchAll(STRING_RE)) {
		if (isOutlinedCard(match[1] ?? match[2] ?? "")) {
			const line = text.slice(0, match.index).split("\n").length;
			found.push(`${file}:${line}`);
		}
	}
	return found;
}

test("no card or panel has an outline", () => {
	const files = SOURCES.flatMap((dir) => sources(join(ROOT, dir)));
	expect(files.length).toBeGreaterThan(100);
	expect(files.flatMap(outlinedIn)).toEqual([]);
});
