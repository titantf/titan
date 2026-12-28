import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./map-cfg-loader";

// The two demos with our items on bots (#3639): game/tests/demo-items. A run finds what is wrong in the recording. It
// does not find that the numbers are no longer those of our plugins, or that the test plugin could reach a live server.

const SCRIPTING = "game/tf/addons/sourcemod/scripting";
const SLOTS_RE = /g_sSlots\[\]\[\] = \{([^}]+)\}/u;
const ORDER_RE = /^ORDER = \[([^\]]+)\]/mu;
const ENTITIES_RE = /^ENTITIES = \{([^}]+)\}/mu;
const POINTS_RE = /g_sPoints\[PARTICLES\]\[\] = \{([^}]+)\}/u;
const LOST_RE = /g_sLostAttachments\[[^\]]*\]\[\] = \{([^}]+)\}/u;
const ENTRY_RE = /"(\w+)": (\d+)/gu;
const QUOTED_RE = /"(\w+)"/gu;

const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const words = (text: string, re: RegExp) =>
	[...(text.match(re)?.[1] ?? "").matchAll(QUOTED_RE)].map((m) => m[1]);
const define = (text: string, name: string) =>
	Number(text.match(new RegExp(`#define ${name}\\s+([\\d.]+)`, "u"))?.[1]);

const plugin = read("game/tests/demo-items/demo-items.sp");
const items = read("game/tests/demo-items/items.inc");
const checker = read("game/tests/demo-items/demo-items.py");

describe("demos with our items on bots (#3639)", () => {
	test("the plugin and the check have the same slots, there and back", () => {
		const slots = words(plugin, SLOTS_RE);
		expect(slots).toHaveLength(12);
		expect(slots).toEqual([...slots].reverse());
		expect(slots.slice(0, 6)).toEqual([
			"none",
			"titles",
			"trails",
			"pets",
			"glow",
			"all",
		]);
		expect(words(checker, ORDER_RE)).toEqual(slots);
	});

	test("the check expects what the plugin puts on one player", () => {
		const expected = Object.fromEntries(
			[...(checker.match(ENTITIES_RE)?.[1] ?? "").matchAll(ENTRY_RE)].map(
				(m) => [m[1], Number(m[2])]
			)
		);
		const at = (name: string) => define(plugin, name);
		expect(expected).toEqual({
			none: 0,
			titles: at("AT_TRAILS"),
			trails: at("AT_PET") - at("AT_TRAILS"),
			pets: at("AT_GLOW") - at("AT_PET"),
			glow: at("ITEMS") - at("AT_GLOW"),
			all: at("ITEMS"),
		});
	});

	test("the counts and update times are those of the real plugins", () => {
		const letters = `${SCRIPTING}/include/titan/common/shimmer-letters.inc`;
		for (const [mine, path, name] of [
			["LETTERS", letters, "TITAN_LETTERS_MAX"],
			["TITLE_STEP", `${SCRIPTING}/titan-hud/overhead.sp`, "OVERHEAD_TICK"],
			["GLOW_STEP", `${SCRIPTING}/titan-cosmetics/glow.sp`, "GLOW_STEP"],
			["MOVE_TICKS", "game/server/plugins/pets_tf2/move.sp", "MOVE_TICKS"],
			["PET_PROPS", `${SCRIPTING}/include/titan/minihats.inc`, "MINIHAT_LIMIT"],
		] as const) {
			expect(define(plugin, mine)).toBeGreaterThan(0);
			expect(define(plugin, mine)).toBe(define(read(path), name));
		}
		const points = words(read(`${SCRIPTING}/titan-plus/lost.sp`), LOST_RE);
		expect(points.length).toBeGreaterThan(0);
		expect(words(items, POINTS_RE)).toEqual(points);
	});

	test("the test plugin is on no list of plugins to install", () => {
		expect(read("game/plugins.txt")).not.toContain("demo-items");
	});

	test("the old recordings keep their 16 snapshots a second", () => {
		expect(read("game/tests/demo-cost.sh")).toContain("\nITEMS= RATE=16\n");
		expect(read("game/tests/demo-items/demo-items.sh")).toContain(" RATE=66 ");
	});
});
