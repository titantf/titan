/// <reference types="bun" />
// Breeding (#2017): why a pet can't breed, what a litter can be, the egg that
// waits, and the family a pet's page shows.
import { describe, expect, test } from "bun:test";
import type { OwnPet, PetFoodStock } from "@hype/contracts/pets/api";
import type {
	BredEgg,
	FamilyPet,
	PetBreedingOddsResponse,
} from "@hype/contracts/pets/breeding-api";
import type { ReactNode } from "react";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { FamilyTreeView } from "../family-tree";
import { PetPortrait } from "../pet-portrait";
import { BredEggCard } from "./bred-egg-card";
import { BreedingOdds, BreedingTerms } from "./breeding-odds";
import { blockedBy, ownReason, whyNot } from "./breeding-words";
import { mealFor } from "./meal-for";
import { PairSum } from "./pair-sum";
import { ParentSlot } from "./parent-slot";
import { YoungPlace } from "./young-place";

const NOW = "2026-12-26T12:00:00.000Z";
const LATER = "2026-12-30T12:00:00.000Z";

const pet = (over: Partial<OwnPet> = {}): OwnPet => ({
	born: "2026-12-01T00:00:00.000Z",
	colour: "",
	earnedTitles: [],
	effect: "",
	equipped: false,
	favourite: false,
	favouriteFood: "sandvich",
	food: 100,
	gender: "female",
	generation: 1,
	grownAt: null,
	hunger: "fed",
	id: "rex",
	item: {
		description: "",
		function: "",
		image: "",
		itemId: "6b17c15cc0fdef37b62cd290",
		legacyId: null,
		limited: false,
		name: "Seal",
		price: 0,
		quality: "Rare",
		sale: 0,
		type: "Pet",
	},
	level: 4,
	litters: 0,
	mood: "playful",
	name: "Rex",
	nextLevelXp: null,
	parents: [],
	perks: [],
	inLoadout: false,
	perksNow: [],
	rarity: "Rare",
	restsUntil: null,
	serial: 12_045,
	size: 100,
	skin: 0,
	species: 1,
	speciesName: "Seal",
	stats: { attack: 60, defence: 48, health: 52 },
	title: null,
	unusual: null,
	xp: 0,
	...over,
});

const relative = (over: Partial<FamilyPet> = {}): FamilyPet => ({
	colour: "",
	effect: "",
	gender: "female",
	generation: 1,
	name: "",
	rarity: "Rare",
	serial: 7,
	size: 100,
	skin: 0,
	species: 1,
	speciesName: "Seal",
	unusual: null,
	...over,
});

const food = (key: string, fill: number): PetFoodStock =>
	({
		count: 1,
		fill,
		key,
		name: `${key[0]?.toUpperCase()}${key.slice(1)}`,
	}) as PetFoodStock;

const ODDS: PetBreedingOddsResponse = {
	hours: 72,
	mutationPct: 2,
	price: 35_000,
	rarities: [
		{ chancePct: 60, rarity: "Common" },
		{ chancePct: 40, rarity: "Rare" },
	],
	restDays: [4, null],
	species: [
		{ chancePct: 70, id: 1, name: "Seal" },
		{ chancePct: 30, id: 2, name: "Duck" },
	],
	unusualPct: 5,
};

const html = (node: ReactNode) => renderWithSwitches(node, allSwitches(true));

test("a pet is drawn in its own skin (#6996)", () => {
	const portrait = (skin: number) =>
		html(<PetPortrait item={pet().item} pet={relative({ skin })} />);
	expect(portrait(0)).toContain("seal.webp");
	expect(portrait(2)).toContain("seal-2.webp");
});

/** A shared `Button` that is off keeps focus, so it is never natively disabled. */
const OFF = 'aria-disabled="true"';

describe("why a pet can't breed", () => {
	test("is nothing for a fed adult that does not rest", () => {
		expect(ownReason(pet(), new Date(NOW))).toBeNull();
	});

	test("names the day it can again", () => {
		const baby = pet({ grownAt: LATER });
		expect(ownReason(baby, new Date(NOW))).toBe("BABY");
		expect(whyNot("BABY", baby)).toBe("A baby until 30 December");
		const tired = pet({ litters: 1, restsUntil: LATER });
		expect(ownReason(tired, new Date(NOW))).toBe("RESTING");
		expect(whyNot("RESTING", tired)).toBe("Rests until 30 December");
	});

	test("lets a hungry pet be picked, to feed it", () => {
		const hungry = pet({ food: 40 });
		expect(ownReason(hungry, new Date(NOW))).toBe("NOT_FED");
		expect(blockedBy("NOT_FED", hungry)).toBeNull();
		expect(blockedBy("LITTER_LIMIT", hungry)).toBe("Had all of its 5 litters");
		expect(blockedBy(null, hungry)).toBeNull();
	});

	test("stands under the pet, with its food when it is hungry", () => {
		const slot = (reason: "NOT_FED" | null, foods = [food("sandvich", 40)]) =>
			html(
				<ParentSlot
					foods={foods}
					loading={false}
					onPick={() => undefined}
					own={pet({ food: 40 })}
					place="first"
					reason={reason}
				/>
			);
		expect(slot("NOT_FED")).toContain("Hungry, feed it first");
		expect(slot("NOT_FED")).toContain("Feed Sandvich");
		expect(slot("NOT_FED", [])).toContain("Get pet food");
		expect(slot(null)).not.toContain("feed it first");
		expect(slot(null)).not.toContain("Feed Sandvich");
		for (const part of ["Rex", "Female", "Level 4", "Rare"]) {
			expect(slot(null)).toContain(part);
		}
	});

	test("has the bars of its stats, against the other pet's (#6861)", () => {
		const slot = (other: OwnPet | null) =>
			html(
				<ParentSlot
					foods={[]}
					loading={false}
					onPick={undefined}
					other={other}
					own={pet()}
					place="first"
					reason={null}
				/>
			);
		const stats = { attack: 50, defence: 48, health: 60 };
		expect(slot(null)).toContain("Attack 60 of ");
		expect(slot(null)).not.toContain("the other pet");
		const both = slot(pet({ id: "max", stats }));
		expect(both).toContain(", 10 more than the other pet");
		expect(both).toContain(", the same as the other pet");
		expect(both).toContain(", 8 less than the other pet");
	});
});

describe("the meal for a hungry pet", () => {
	const hungry = { favouriteFood: "banana", food: 40 } as const;
	const small = food("sandvich", 15);
	const big = food("steak", 60);

	test("is the smallest that is enough", () => {
		expect(mealFor([big, small], hungry)?.key).toBe("sandvich");
	});

	test("is the biggest there is when none is enough", () => {
		expect(mealFor([small, big], { ...hungry, food: -40 })?.key).toBe("steak");
	});

	test("is nothing without food", () => {
		expect(mealFor([], hungry)).toBeNull();
		expect(mealFor([{ ...big, count: 0 }], hungry)).toBeNull();
	});
});

describe("pet + partner = ?", () => {
	const empty = (place: "first" | "partner") => (
		<ParentSlot
			foods={[]}
			loading={false}
			onPick={() => undefined}
			own={null}
			place={place}
			reason={null}
		/>
	);

	test("has both places and the egg from the start, read in words", () => {
		const text = html(
			<PairSum
				first={empty("first")}
				partner={empty("partner")}
				young={<YoungPlace species={undefined} />}
			/>
		);
		const order = [
			"Pick a pet",
			"plus",
			"Pick a partner",
			"equals",
			"Their young",
		].map((part) => text.indexOf(`>${part}<`));
		expect(order).not.toContain(-1);
		expect(order).toEqual(order.toSorted((a, b) => a - b));
	});

	test("shows every species the young can be with its chance", () => {
		const text = html(<YoungPlace species={ODDS.species} />);
		for (const part of ["Seal", "Duck", "70%", "30%"]) {
			expect(text).toContain(part);
		}
	});
});

test("the odds of a litter name every chance and all the player agrees to", () => {
	const text = html(
		<>
			<BreedingOdds odds={ODDS} />
			<BreedingTerms names={["Rex", "Bob"]} odds={ODDS} />
		</>
	);
	for (const part of ["60%", "40%", "5%", "2%", "$350.00", "After 3 days"]) {
		expect(text).toContain(part);
	}
	expect(text).toContain("Rex 4 days, Bob has its last litter");
});

describe("the egg of two pets", () => {
	const egg: BredEgg = {
		id: "egg",
		paidAt: NOW,
		parents: [
			relative({ name: "Rex", serial: 7 }),
			relative({ gender: "male", serial: 8, speciesName: "Duck" }),
		],
		price: 35_000,
		readyAt: LATER,
	};
	const card = (readyAt: string) =>
		html(
			<BredEggCard
				egg={{ ...egg, readyAt }}
				now={NOW}
				onHatched={() => undefined}
			/>
		);

	test("shows its parents and waits", () => {
		const text = card(LATER);
		expect(text).toContain("Your pets have an egg");
		expect(text).toContain('href="/item/7"');
		expect(text).toContain('href="/item/8"');
		expect(text).toContain(OFF);
	});

	test("can be hatched when its time is over", () => {
		const text = card(NOW);
		expect(text).toContain("Your egg is ready");
		expect(text).not.toContain(OFF);
	});
});

describe("the family tree", () => {
	test("is not there for a pet without a family", () => {
		expect(html(<FamilyTreeView parents={[]} young={[]} />)).toBe("");
	});

	test("shows parents with their parents, and the young", () => {
		const text = html(
			<FamilyTreeView
				parents={[
					{
						parents: [relative({ serial: 1 }), relative({ serial: 2 })],
						pet: relative({ name: "Rex", serial: 3 }),
					},
					{ parents: [], pet: relative({ serial: 4 }) },
				]}
				young={[relative({ serial: 5 })]}
			/>
		);
		for (const serial of [1, 2, 3, 4, 5]) {
			expect(text).toContain(`href="/item/${serial}"`);
		}
		expect(text.match(/Its parents/g)).toHaveLength(1);
		expect(text).toContain("Young");
	});
});
