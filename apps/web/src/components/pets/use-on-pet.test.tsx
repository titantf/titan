/// <reference types="bun" />
// A pet food and a pet title used from their own window (#2060): the pet that
// is out comes first, what is used up is named, and a player without a pet is
// told so.
import { describe, expect, test } from "bun:test";
import type { InventoryRow } from "@hype/contracts/inventory";
import type {
	OwnPet,
	PetFoodStock,
	PetsResponse,
	PetTitleStock,
} from "@hype/contracts/pets/api";
import type { PetCopyView } from "@hype/contracts/pets/copy-view";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { PETS_KEY } from "./pet-api";
import { PetCare } from "./pet-care";
import { missingPets, petChoices, pickedLine, withRest } from "./pet-choice";
import { type PetUse, UseOnPetCard } from "./use-on-pet";

const pet = (over: Partial<OwnPet>): OwnPet => ({
	born: "2026-12-01T00:00:00.000Z",
	colour: "",
	earnedTitles: [],
	effect: "",
	equipped: false,
	favourite: false,
	favouriteFood: "sandvich",
	food: 40,
	gender: "female",
	generation: 1,
	grownAt: null,
	hunger: "hungry",
	id: "rex",
	inLoadout: false,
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

const REX = pet({ equipped: true });
const BOB = pet({ id: "bob", level: 9, name: "Bob" });

const FISHCAKE: PetFoodStock = {
	count: 3,
	fill: 35,
	item: { ...REX.item, name: "Fishcake", type: "Pet Food" },
	key: "fishcake",
	name: "Fishcake",
};
const TITLE: PetTitleStock = {
	colour: "4BDEFF",
	id: "title",
	item: { ...REX.item, name: "Tiny Terror", type: "Pet Title" },
	onPet: null,
	text: "Tiny Terror",
	unusual: null,
};

const FEED: PetUse = { food: "fishcake" };
const PUT_ON: PetUse = { titleId: TITLE.id };

const answer = (over: Partial<PetsResponse> = {}): PetsResponse => ({
	eggs: [],
	foods: [FISHCAKE],
	look: null,
	page: 1,
	pages: 1,
	pets: [BOB, REX],
	titles: [TITLE],
	total: 2,
	worn: REX,
	...over,
});

const card = (use: PetUse, over?: Partial<PetsResponse>) =>
	renderWithSwitches(
		<UseOnPetCard onDone={() => undefined} pets={answer(over)} use={use} />,
		allSwitches(true)
	);

/** A shared `Button` that is off keeps focus, so it is never natively disabled. */
const OFF = 'aria-disabled="true"';

describe("the pet that is offered", () => {
	test("is the one that is out, with a way to pick another", () => {
		for (const use of [FEED, PUT_ON]) {
			const html = card(use);
			expect(html).toContain("Out now. Level 4, 40% full");
			expect(html).toContain("Pick another pet");
		}
	});

	test("comes first in the picker, once", () => {
		expect(petChoices(answer()).map(({ id }) => id)).toEqual(["rex", "bob"]);
		// The worn pet may be on another page of the list.
		expect(petChoices(answer({ pets: [BOB] })).map(({ id }) => id)).toEqual([
			"rex",
			"bob",
		]);
	});

	test("is asked for when none is out", () => {
		const html = card(FEED, { worn: null });
		expect(html).toContain("You have no pet out.");
		expect(html).toContain("Pick a pet");
		expect(html).not.toContain("Feed Fishcake");
	});

	test("needs no picker when it is the only one", () => {
		expect(card(FEED, { pets: [REX], total: 1 })).not.toContain("Pick another");
	});

	test("is missing for a player without a pet, who reads how to get one", () => {
		const html = card(FEED, { pets: [], total: 0, worn: null });
		expect(html).toContain("You have no pet at home.");
		// Theirs may only be away.
		expect(html).toContain("back from an expedition or a stadium");
		expect(html).toContain('href="/shop?q=Pet+Egg"');
		expect(html).not.toContain("<button");
	});
});

describe("a player with more pets than one page", () => {
	const CARL = pet({ id: "carl", name: "Carl" });

	test("picks from all pages, each pet once", () => {
		const first = answer({ pages: 3, total: 3 });
		const every = withRest(first, [
			answer({ page: 2, pets: [REX, CARL] }),
			answer({ page: 3, pets: [] }),
		]);
		expect(every.pets.map(({ id }) => id)).toEqual(["bob", "rex", "carl"]);
		expect(every.worn).toEqual(REX);
		expect(withRest(first, []).pets).toEqual(first.pets);
	});

	test("opens a pet of a later page with all it has (#5939)", () => {
		const full = pet({
			food: 100,
			id: "carl",
			title: { colour: "FFFFFF", earned: "level-10", text: "Best Friend" },
		} as Partial<OwnPet>);
		const open = (rest?: PetsResponse[]) => {
			const client = new QueryClient();
			client.setQueryData(PETS_KEY, answer({ pages: 2, total: 3 }));
			if (rest) {
				client.setQueryData([...PETS_KEY, "rest", 2], rest);
			}
			return renderWithSwitches(
				<QueryClientProvider client={client}>
					<PetCare
						item={{ ...full.item, id: full.id } as InventoryRow}
						pet={full as unknown as PetCopyView}
						stays={false}
					/>
				</QueryClientProvider>,
				allSwitches(true)
			);
		};
		const html = open([answer({ page: 2, pets: [full] })]);
		expect(html).toContain("Your pet is full.");
		expect(html).toContain("Best Friend");
		// While the later page is read, no food can be given by mistake.
		expect(open()).not.toContain("Feed Fishcake");
	});

	test("says when the later page of a pet could not be read", async () => {
		// Without it the first render starts over and hides the error.
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false, retryOnMount: false } },
		});
		client.setQueryData(PETS_KEY, answer({ pages: 2, total: 3 }));
		await client.prefetchQuery({
			queryFn: () => Promise.reject(new Error("offline")),
			queryKey: [...PETS_KEY, "rest", 2],
		});
		const care = (own: OwnPet) =>
			renderWithSwitches(
				<QueryClientProvider client={client}>
					<PetCare
						item={{ ...own.item, id: own.id } as InventoryRow}
						pet={own as unknown as PetCopyView}
						stays={false}
					/>
				</QueryClientProvider>,
				allSwitches(true)
			);
		const html = care(CARL);
		expect(html).toContain("load this pet");
		expect(html).toContain("Retry");
		expect(html).not.toContain("Feed Fishcake");
		// A pet of the first page does not need the others.
		expect(care(BOB)).toContain("Feed Fishcake");
	});

	test("reads which pets the list lacks", () => {
		expect(missingPets({ loading: false, pages: 1, read: 1 })).toBeNull();
		expect(missingPets({ loading: false, pages: 3, read: 3 })).toBeNull();
		expect(missingPets({ loading: true, pages: 3, read: 1 })).toContain(
			"loading"
		);
		expect(missingPets({ loading: false, pages: 12, read: 10 })).toBe(
			"Only your 1,000 highest level pets are in this list."
		);
		expect(
			missingPets({ failed: true, loading: false, pages: 3, read: 1 })
		).toBe(
			"Only your 100 highest level pets are in this list. The others could not be loaded."
		);
		expect(pickedLine(2, 3, null)).toBe("2 of 3 picked");
		expect(pickedLine(0, 3, "More.")).toBe("0 of 3 picked. More.");
	});
});

describe("a food", () => {
	test("says what it uses up and what it fills", () => {
		const html = card(FEED);
		expect(html).toContain("Uses 1 Fishcake, you have 3. It fills 35%.");
		expect(html).toContain('aria-label="Feed Fishcake to Rex"');
		expect(html).not.toContain(OFF);
	});

	test("fills more when it is the favourite", () => {
		const worn = pet({ favouriteFood: "fishcake" });
		expect(card(FEED, { worn })).toContain("It fills 52.5%, its favourite.");
	});

	test("is kept when the pet is full", () => {
		const html = card(FEED, { worn: pet({ food: 100 }) });
		expect(html).toContain("Your pet is full.");
		expect(html).toContain(OFF);
	});

	test("that is gone has no button", () => {
		const html = card(FEED, { foods: [] });
		expect(html).toContain("You have none of this food left.");
		expect(html).not.toContain("Feed Fishcake");
	});
});

describe("a pet title", () => {
	test("goes on the pet", () => {
		const html = card(PUT_ON);
		expect(html).toContain('aria-label="Put this title on Rex"');
		expect(html).toContain("Put on");
	});

	test("says that it leaves another pet", () => {
		expect(card(PUT_ON, { titles: [{ ...TITLE, onPet: "bob" }] })).toContain(
			"This title is on another pet and moves here."
		);
	});

	test("says which title it replaces", () => {
		const title = {
			colour: "FFFFFF",
			earned: null,
			id: "old",
			text: "Loud Lunchbox",
			unusual: null,
		};
		expect(card(PUT_ON, { worn: pet({ title }) })).toContain("Loud Lunchbox");
	});

	test("that is on this pet has no button", () => {
		const title = {
			colour: TITLE.colour,
			earned: null,
			id: TITLE.id,
			text: TITLE.text,
			unusual: null,
		};
		const html = card(PUT_ON, { worn: pet({ title }) });
		expect(html).toContain("This title is on this pet.");
		expect(html).not.toContain("Put this title on");
	});
});
