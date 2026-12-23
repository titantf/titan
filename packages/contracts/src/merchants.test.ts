import { describe, expect, test } from "bun:test";

import {
	checkMerchants,
	fillLine,
	gameLineLength,
	MERCHANT_DATA,
	MERCHANT_EVENT_INFO,
	MERCHANT_EVENTS,
	MERCHANT_GAME_EVENTS,
	MERCHANT_GAME_LINE_MAX,
	MERCHANT_IDS,
	MERCHANTS,
	merchantById,
	pickOne,
	placeholdersOf,
} from "./merchants";

const broken = () => structuredClone(MERCHANT_DATA) as { merchants: unknown[] };

describe("the merchant files", () => {
	test("is valid", () => {
		expect(checkMerchants(MERCHANT_DATA)).toEqual([]);
	});

	test("lists each merchant once, on its own page", () => {
		expect(MERCHANTS.map((merchant) => merchant.id).sort()).toEqual(
			[...MERCHANT_IDS].sort()
		);
		expect(merchantById("quartermaster")).toMatchObject({
			class: "engineer",
			page: "supply",
		});
		expect(merchantById("broker")).toMatchObject({
			class: "spy",
			page: "market",
		});
		expect(merchantById("handler")).toMatchObject({
			class: "sniper",
			page: "contracts",
		});
		expect(merchantById("vaultkeeper")).toMatchObject({
			class: "heavy",
			page: "bank",
		});
	});

	test("has lines for every event, using only its placeholders", () => {
		for (const id of MERCHANT_IDS) {
			const events = MERCHANT_EVENT_INFO[id];
			const { onScreen } = merchantById(id).lines;
			expect(Object.keys(onScreen).sort()).toEqual(Object.keys(events).sort());
			for (const [event, info] of Object.entries(events)) {
				const used = new Set(
					(onScreen[event] ?? []).flatMap((line) => placeholdersOf(line))
				);
				for (const key of used) {
					expect(info.placeholders).toContain(key);
				}
			}
		}
	});

	test("tags site events for the site and game events for the game", () => {
		for (const id of MERCHANT_IDS) {
			for (const event of Object.keys(MERCHANT_EVENTS[id])) {
				expect(MERCHANT_EVENT_INFO[id][event]?.surfaces).toEqual(["site"]);
			}
			for (const event of Object.keys(MERCHANT_GAME_EVENTS)) {
				expect(MERCHANT_EVENT_INFO[id][event]?.surfaces).toEqual(["game"]);
			}
		}
	});

	test("gives each merchant a weapon that he holds", () => {
		for (const merchant of MERCHANTS) {
			const { items, weapon } = merchant.look;
			expect(weapon).toBeNumber();
			expect(items.includes(weapon ?? -1)).toBe(true);
		}
	});

	test("gives each merchant a class of his own", () => {
		const classes = MERCHANTS.map((merchant) => merchant.class);
		expect(new Set(classes).size).toBe(classes.length);
	});

	test("has no repeated lines", () => {
		for (const merchant of MERCHANTS) {
			const { greeting, interaction, onScreen, secret } = merchant.lines;
			const all = [
				...greeting,
				...secret,
				...Object.values(interaction).flat(),
				...Object.values(onScreen).flat(),
			];
			expect(new Set(all).size).toBe(all.length);
		}
	});
});

describe("checkMerchants", () => {
	test("flags an unknown placeholder and a missing event", () => {
		const file = broken();
		const first = file.merchants[0] as {
			lines: { onScreen: Record<string, string[]> };
		};
		first.lines.onScreen.dailyDrop = ["Today it is {thing}."];
		first.lines.onScreen.empty = [];
		const problems = checkMerchants(file);
		expect(problems).toContain(
			"quartermaster.lines.onScreen.dailyDrop[0]: unknown placeholder {thing}"
		);
		expect(problems).toContain(
			"quartermaster.lines.onScreen.empty: needs at least one line"
		);
	});

	test("flags a missing or doubled merchant", () => {
		const file = broken();
		file.merchants[2] = file.merchants[1];
		const problems = checkMerchants(file);
		expect(problems).toContain("broker: listed 2 times");
		expect(problems).toContain("handler: listed 0 times");
	});

	test("flags a placeholder in a greeting", () => {
		const file = broken();
		const first = file.merchants[0] as { lines: { greeting: string[] } };
		first.lines.greeting = ["Howdy, {name}."];
		expect(checkMerchants(file)).toContain(
			"quartermaster.lines.greeting[0]: unknown placeholder {name}"
		);
	});
});

describe("game lines", () => {
	test("count each placeholder at its longest value", () => {
		expect(gameLineLength("Hi {player}, wave {wave}.")).toBe(
			"Hi , wave .".length + 32 + 3
		);
	});

	test("flags a game line that is too long once filled", () => {
		const file = broken();
		const first = file.merchants[0] as {
			lines: { onScreen: Record<string, string[]> };
		};
		first.lines.onScreen.playerNear = [
			`{player} ${"a".repeat(MERCHANT_GAME_LINE_MAX - 32)}`,
		];
		expect(checkMerchants(file)).toContain(
			`quartermaster.lines.onScreen.playerNear[0]: over ${MERCHANT_GAME_LINE_MAX} chars in game once filled`
		);
	});

	test("flags markup, newlines and emoji", () => {
		const file = broken();
		const first = file.merchants[0] as { lines: { secret: string[] } };
		first.lines.secret = ["Two\nlines", "A <b>tag</b>", "A wrench \u{1F527}"];
		const problems = checkMerchants(file);
		for (const index of [0, 1, 2]) {
			expect(problems).toContain(
				`quartermaster.lines.secret[${index}]: not plain text`
			);
		}
	});

	test("flags a weapon he does not hold and a sound of another class", () => {
		const file = broken();
		const first = file.merchants[0] as {
			look: { weapon: number };
			sounds?: Record<string, string[]>;
		};
		first.look.weapon = 999_999;
		first.sounds = { greeting: ["Spy.Yes01"], nope: ["Engineer.Yes01"] };
		const problems = checkMerchants(file);
		expect(problems).toContain(
			"quartermaster.look.weapon: should be one of his items"
		);
		expect(problems).toContain(
			"quartermaster.sounds.greeting[0]: not the Engineer's voice"
		);
		expect(problems).toContain("quartermaster.sounds.nope: unknown line");
	});
});

describe("fillLine", () => {
	test("fills known placeholders and keeps unknown ones", () => {
		expect(
			fillLine("{item} for {price}, {who}?", {
				item: "Mann Co. Supply Crate Key",
				price: "$2.49 credits",
			})
		).toBe("Mann Co. Supply Crate Key for $2.49 credits, {who}?");
	});
});

describe("pickOne", () => {
	test("picks by the random source", () => {
		expect(pickOne(["a", "b", "c"], () => 0)).toBe("a");
		expect(pickOne(["a", "b", "c"], () => 0.99)).toBe("c");
		expect(() => pickOne([])).toThrow();
	});
});
