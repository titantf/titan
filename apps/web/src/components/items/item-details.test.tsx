/// <reference types="bun" />
// One details block in three places (#1651): the stats in TF2's blue and red,
// and what can be done with the copy.
import { describe, expect, test } from "bun:test";
import type {
	ItemDetails,
	ItemWeapon,
	WeaponFrom,
} from "@hype/contracts/item-details";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { ItemDetailsBlock, WeaponStats } from "./item-details";
import { ITEM_LEVEL_HINT } from "./item-level-line";
import { takenFrom, weaponFromShort } from "./weapon-from";

/** A stat's line, with the tone for a screen reader (#1884) before its text. */
const GOOD_LINE =
	/data-tone="good"><span(?:(?!data-tone).)*>\+50% damage bonus</;
const BAD_LINE =
	/data-tone="bad"><span(?:(?!data-tone).)*>20% slower firing speed</;

const TAGS = /<[^>]+>/g;

const WEAPON: ItemWeapon = {
	classType: 6,
	defindex: 15,
	fits: "Heavy primary",
	held: [{ text: "Max health 5,000 (450 against players)", tone: "good" }],
	slot: 0,
	source: "giant",
	stats: [
		{ text: "+50% damage bonus", tone: "good" },
		{ text: "20% slower firing speed", tone: "bad" },
	],
	tier: "exotic",
};

const DETAILS: ItemDetails = {
	collection: "Weapons",
	hold: null,
	level: 12,
	paint: null,
	season: null,
	titleSize: null,
	unusual: null,
	uses: [
		{ allowed: false, kind: "trade", note: "Equipped: unequip it first." },
		{ allowed: false, kind: "gift", note: "Equipped: unequip it first." },
		{ allowed: true, kind: "market", note: null },
	],
	weapon: WEAPON,
	wear: { left: 212, max: 400, name: "Field-Tested", percent: 53 },
};

for (const place of ["page", "popover", "window"] as const) {
	describe(`item details on the ${place}`, () => {
		test("shows every stat with its tone and where the weapon is from", () => {
			const html = renderToStaticMarkup(
				<WeaponStats place={place} weapon={DETAILS.weapon} />
			);
			expect(html).toMatch(GOOD_LINE);
			expect(html).toMatch(BAD_LINE);
			expect(html).toContain("Heavy primary. From a giant robot.");
		});

		test("shows what an Exotic gives while held, and nothing for Base", () => {
			const html = renderToStaticMarkup(
				<WeaponStats place={place} weapon={DETAILS.weapon} />
			);
			expect(html).toContain("While held (Exotic)");
			expect(html).toContain("Max health 5,000 (450 against players)");
			const base = renderToStaticMarkup(
				<WeaponStats
					place={place}
					weapon={{ ...WEAPON, held: [], tier: "base" }}
				/>
			);
			expect(base).not.toContain("While held");
		});

		test("says what can be done with the copy", () => {
			const html = renderToStaticMarkup(
				<ItemDetailsBlock details={DETAILS} place={place} />
			);
			expect(html.split('data-allowed="false"')).toHaveLength(3);
			expect(html).toContain("Field-Tested, 212 of 400");
			expect(html).not.toContain("data-hold");
		});

		test("shows how far an item that levels while worn is (#300)", () => {
			const shown = (fields: Partial<ItemDetails>) =>
				renderToStaticMarkup(
					<ItemDetailsBlock details={{ ...DETAILS, ...fields }} place={place} />
				);
			const half = shown({ levelXp: 1725 });
			expect(half).toContain("1,725 of 3,450 XP to level 13");
			expect(half).toContain('aria-label="Level progress"');
			expect(half).toContain("width:50%");
			expect(half.includes(ITEM_LEVEL_HINT)).toBe(place !== "popover");
			const most = shown({ level: 100, levelXp: 0 });
			expect(most).toContain("Highest level reached");
			expect(most).not.toContain("Level progress");
			expect(shown({ levelXp: null })).not.toContain("Level progress");
		});

		test("says how its owner got it, linked, where there is room", () => {
			const html = renderToStaticMarkup(
				<ItemDetailsBlock
					details={{
						...DETAILS,
						earned: { kind: "contract", name: "Rocket Man" },
					}}
					place={place}
				/>
			);
			const told = html.includes("Finished the contract Rocket Man");
			expect(told).toBe(place !== "popover");
			expect(html.includes('href="/contracts?q=Rocket%20Man"')).toBe(told);
		});

		test("says once that the copy is on hold, why and until when", () => {
			const text =
				"On hold until 24 Dec 2026, 18:00 UTC: items of a new account cannot be sold, traded or given for 3 days.";
			const html = renderToStaticMarkup(
				<ItemDetailsBlock
					details={{
						...DETAILS,
						hold: {
							reason: "account",
							text,
							until: "2026-12-24T18:00:00.000Z",
						},
						uses: [{ allowed: false, kind: "trade", note: text }],
					}}
					place={place}
				/>
			);
			expect(html).toContain('data-hold="account"');
			expect(html.split(text)).toHaveLength(2);
		});
	});
}

describe("a weapon with random stats (#1838)", () => {
	const ROLLED: ItemWeapon = {
		...WEAPON,
		held: [],
		rolls: [
			{
				quality: 0.6,
				range: "+5% to +20%",
				special: false,
				text: "+14% damage bonus",
				tone: "good",
			},
			{
				quality: 1,
				range: null,
				special: true,
				text: "Reveals cloaked spies",
				tone: "good",
			},
		],
		source: "find",
		stats: [
			{ text: "+14% damage bonus", tone: "good" },
			{ text: "Reveals cloaked spies", tone: "good" },
			{ text: "No random critical hits", tone: "bad" },
		],
	};

	for (const place of ["page", "popover", "window"] as const) {
		test(`says on the ${place} how good each roll is, and each stat once`, () => {
			const html = renderToStaticMarkup(
				<WeaponStats place={place} weapon={ROLLED} />
			);
			expect(html).toContain("60% roll, +5% to +20%");
			expect(html).toContain(">Special<");
			expect(html.split("+14% damage bonus")).toHaveLength(2);
			expect(html).toContain("No random critical hits");
			expect(html).toContain("Found while playing.");
		});
	}
});

describe("where a kept weapon dropped (#1652)", () => {
	const FROM: WeaponFrom = {
		carrier: "Giant Soldier",
		map: {
			name: "mvm_coaltown",
			picture: "https://media.titan.tf/maps/coaltown.webp",
			title: "Coal Town",
		},
		mission: { id: "mvm_coaltown", name: "Crash Course" },
		server: "MvM #1",
		wave: 4,
	};
	const NO_PAGE: WeaponFrom = {
		carrier: null,
		map: { name: null, picture: null, title: "Old Mill" },
		mission: { id: null, name: "Night Shift" },
		server: null,
		wave: null,
	};
	const draw = (place: "page" | "popover" | "window", from: WeaponFrom) =>
		renderToStaticMarkup(
			<QueryClientProvider client={createQueryClient({ me: null })}>
				<WeaponStats place={place} weapon={{ ...WEAPON, from }} />
			</QueryClientProvider>
		);
	const textOf = (html: string) => html.replaceAll(TAGS, "");

	for (const place of ["page", "popover", "window"] as const) {
		test(`says it on the ${place}, with links and the map's picture`, () => {
			const html = draw(place, FROM);
			expect(textOf(html)).toContain(
				"Taken from a Giant Soldier on Coal Town, mission Crash Course, wave 4, on MvM #1."
			);
			expect(html).toContain('href="/maps/mvm_coaltown"');
			expect(html).toContain('href="/missions/mvm_coaltown"');
			expect(html).toContain("data-map-picture");
			expect(html).not.toContain("From a giant robot");
		});

		test(`links to no page that is not there on the ${place}`, () => {
			const html = draw(place, NO_PAGE);
			expect(textOf(html)).toContain(
				"Taken from a giant robot on Old Mill, mission Night Shift."
			);
			expect(html).not.toContain("<a ");
			expect(html).not.toContain("data-map-picture");
		});
	}

	test("names who had it", () => {
		expect(takenFrom("robot", "Engineer")).toBe("Taken from an Engineer");
		expect(takenFrom("robot", null)).toBe("Taken from a robot");
		expect(takenFrom("legend", "Major Crits")).toBe("Taken from Major Crits");
		expect(takenFrom("legend", null)).toBe("Taken from a Legend");
		expect(takenFrom("find", null)).toBe("Found while playing");
	});

	test("is short in a small card", () => {
		expect(weaponFromShort("giant", FROM)).toBe(
			"Giant Soldier on Coal Town, wave 4"
		);
		expect(weaponFromShort("giant", NO_PAGE)).toBe("Giant robot on Old Mill");
		expect(weaponFromShort("find", NO_PAGE)).toBe("Found on Old Mill");
	});
});

test("gives each reason once, and none in the small hover card", () => {
	const times = (place: "popover" | "window") =>
		renderToStaticMarkup(
			<ItemDetailsBlock details={DETAILS} place={place} />
		).split("unequip it first").length - 1;
	expect(times("window")).toBe(1);
	expect(times("popover")).toBe(0);
});

test("shows nothing without details", () => {
	expect(
		renderToStaticMarkup(
			<>
				<WeaponStats place="page" weapon={null} />
				<ItemDetailsBlock details={null} place="page" />
			</>
		)
	).toBe("");
});
